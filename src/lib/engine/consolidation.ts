/**
 * "Explosión de Insumos": consolida todos los recursos de las partidas activas
 * (equivalente al SUMIF de las hojas Req. HH / Req. Mat / Req. Equ / Req. Sub).
 *
 *   Requerimiento(recurso) = Σ_partidas  Metrado × Cantidad APU(recurso)
 *
 * Luego cruza con stock y pedidos en tránsito para obtener lo que hay que
 * comprar / alquilar / contratar, valorizado con la lista de precios vigente.
 */
import { d, DEFAULT_ROUNDING, roundTo, safeDiv, sumD, toNum, ZERO, type Decimal, type Numeric, type RoundingPolicy } from "./decimal";
import { computeWbs } from "./budget";
import { emptyCategoryAmounts, RESOURCE_CATEGORIES, type CategoryAmounts, type ResourceCategory, type WbsNodeInput } from "./types";

export interface RequirementSource {
  wbsItemId: string;
  code: string;
  quantity: number;
}

export interface RequirementLine {
  resourceId: string;
  category: ResourceCategory;
  /** Línea porcentual (p. ej. herramientas % MO): cantidad expresada en moneda */
  isPercentage: boolean;
  totalQuantity: number;
  unitPrice: number;
  totalCost: number;
  sources: RequirementSource[];
}

type PriceList = Map<string, Numeric> | Record<string, Numeric>;

export interface ExplosionOptions {
  quoteDailyHours: Numeric;
  policy?: RoundingPolicy;
  /** Precios de lista vigentes por resourceId; si falta se usa el promedio ponderado del APU */
  priceList?: PriceList;
  /** Restringe la explosión a estas partidas (p. ej. solo las liberadas en la OT) */
  onlyWbsIds?: Set<string>;
}

function lookupPrice(list: PriceList | undefined, id: string): Numeric | undefined {
  if (!list) return undefined;
  return list instanceof Map ? list.get(id) : list[id];
}

export function explodeResources(nodes: WbsNodeInput[], opts: ExplosionOptions) {
  const policy = opts.policy ?? DEFAULT_ROUNDING;
  const wbs = computeWbs(nodes, opts.quoteDailyHours, policy);

  interface Acc { category: ResourceCategory; isPercentage: boolean; qty: Decimal; cost: Decimal; sources: RequirementSource[] }
  const acc = new Map<string, Acc>();

  for (const row of wbs.rows) {
    if (!row.apu || row.quantity <= 0) continue;
    if (opts.onlyWbsIds && !opts.onlyWbsIds.has(row.id)) continue;
    const metrado = d(row.quantity);

    for (const line of row.apu.lines) {
      const isPct = line.quantityMode === "PORCENTAJE";
      // Porcentual: el "insumo" es un monto → cantidad = metrado × parcial, precio 1
      const qty = isPct ? metrado.mul(d(line.partial)) : metrado.mul(d(line.quantity));
      const cost = isPct ? qty : qty.mul(d(line.unitPrice));
      if (qty.isZero()) continue;

      const entry = acc.get(line.resourceId) ?? {
        category: line.category,
        isPercentage: isPct,
        qty: ZERO,
        cost: ZERO,
        sources: [],
      };
      entry.qty = entry.qty.plus(qty);
      entry.cost = entry.cost.plus(cost);
      entry.sources.push({ wbsItemId: row.id, code: row.code, quantity: toNum(roundTo(qty, policy.quantity)) });
      acc.set(line.resourceId, entry);
    }
  }

  const lines: RequirementLine[] = [...acc.entries()].map(([resourceId, a]) => {
    const listPrice = a.isPercentage ? undefined : lookupPrice(opts.priceList, resourceId);
    const totalQuantity = roundTo(a.qty, policy.quantity);
    const unitPrice = listPrice != null ? d(listPrice) : a.isPercentage ? d(1) : safeDiv(a.cost, a.qty);
    const totalCost = listPrice != null ? totalQuantity.mul(unitPrice) : a.cost;
    return {
      resourceId,
      category: a.category,
      isPercentage: a.isPercentage,
      totalQuantity: toNum(totalQuantity),
      unitPrice: toNum(roundTo(unitPrice, policy.unitPrice)),
      totalCost: toNum(roundTo(totalCost, policy.total)),
      sources: a.sources,
    };
  });

  lines.sort(
    (x, y) =>
      RESOURCE_CATEGORIES.indexOf(x.category) - RESOURCE_CATEGORIES.indexOf(y.category) || y.totalCost - x.totalCost,
  );

  const byCategory = emptyCategoryAmounts();
  for (const c of RESOURCE_CATEGORIES) {
    byCategory[c] = toNum(sumD(lines.filter((l) => l.category === c).map((l) => d(l.totalCost))));
  }

  return { lines, byCategory, laborHours: wbs.laborHours, warnings: wbs.warnings };
}

// --- Cruce con stock → plan de abastecimiento ----------------------------------

export type SupplyAction = "COMPRA" | "STOCK" | "CONTRATACION" | "ALQUILER" | "EQUIPO_PROPIO" | "SUBCONTRATO" | "PORCENTUAL";

/** Acciones que se gestionan con Solicitud de Pedido (SolPed) a Logística. */
export const REQUISITION_ACTIONS: readonly SupplyAction[] = ["COMPRA", "ALQUILER", "SUBCONTRATO"];

export interface StockPosition {
  available: Numeric;
  /** Stock físico total en almacenes activos (antes de reservas) */
  physical?: Numeric;
  /** OC emitidas pendientes de recepción (de otros pedidos) */
  onOrder?: Numeric;
  /** Ya pedido en SolPeds de este mismo proyecto (no anuladas) */
  requested?: Numeric;
}

export interface SupplyPlanLine extends RequirementLine {
  stockAvailable: number;
  onOrder: number;
  /** Cantidad a comprar / alquilar / contratar */
  toProcure: number;
  procurementCost: number;
  supplyAction: SupplyAction;
  /** Ya pedido en SolPeds del proyecto */
  requested: number;
  /** Falta pedir = max(0, toProcure − requested); 0 si no se gestiona por SolPed */
  pending: number;
  /** Precio de referencia de compra (costo sin marginar; si falta, el del APU) */
  costPrice: number;
  pendingCost: number;
}

export function planSupply(
  lines: RequirementLine[],
  stock: Map<string, StockPosition> | Record<string, StockPosition>,
  opts: { ownedEquipmentIds?: Set<string>; policy?: RoundingPolicy; costPrices?: PriceList } = {},
): { lines: SupplyPlanLine[]; procurementByCategory: CategoryAmounts; pendingByCategory: CategoryAmounts } {
  const policy = opts.policy ?? DEFAULT_ROUNDING;
  const get = (id: string) => (stock instanceof Map ? stock.get(id) : stock[id]);

  const plan = lines.map<SupplyPlanLine>((l) => {
    const pos = get(l.resourceId);
    const available = d(pos?.available);
    const onOrder = d(pos?.onOrder);
    const requested = d(pos?.requested);
    const req = d(l.totalQuantity);
    let toProcure = ZERO;
    let action: SupplyAction;

    if (l.isPercentage) {
      action = "PORCENTUAL";
    } else if (l.category === "MATERIAL") {
      const net = req.minus(available).minus(onOrder);
      toProcure = net.isPositive() ? net : ZERO;
      action = toProcure.isZero() ? "STOCK" : "COMPRA";
    } else if (l.category === "MANO_DE_OBRA") {
      toProcure = req; // horas-hombre a programar / contratar
      action = "CONTRATACION";
    } else if (l.category === "EQUIPO_HERRAMIENTA") {
      const owned = opts.ownedEquipmentIds?.has(l.resourceId) ?? false;
      toProcure = owned ? ZERO : req;
      action = owned ? "EQUIPO_PROPIO" : "ALQUILER";
    } else {
      toProcure = req;
      action = "SUBCONTRATO";
    }

    const viaRequisition = REQUISITION_ACTIONS.includes(action);
    const net = toProcure.minus(requested);
    const pending = viaRequisition && net.isPositive() ? roundTo(net, policy.quantity) : ZERO;
    const listCost = lookupPrice(opts.costPrices, l.resourceId);
    const costPrice = listCost != null && !l.isPercentage ? d(listCost) : d(l.unitPrice);

    return {
      ...l,
      stockAvailable: toNum(available),
      onOrder: toNum(onOrder),
      toProcure: toNum(roundTo(toProcure, policy.quantity)),
      procurementCost: toNum(roundTo(toProcure.mul(d(l.unitPrice)), policy.total)),
      supplyAction: action,
      requested: toNum(requested),
      pending: toNum(pending),
      costPrice: toNum(roundTo(costPrice, policy.unitPrice)),
      pendingCost: toNum(roundTo(pending.mul(costPrice), policy.total)),
    };
  });

  const procurementByCategory = emptyCategoryAmounts();
  const pendingByCategory = emptyCategoryAmounts();
  for (const c of RESOURCE_CATEGORIES) {
    const inCat = plan.filter((p) => p.category === c);
    procurementByCategory[c] = toNum(sumD(inCat.map((p) => d(p.procurementCost))));
    pendingByCategory[c] = toNum(sumD(inCat.map((p) => d(p.pendingCost))));
  }
  return { lines: plan, procurementByCategory, pendingByCategory };
}

/** Personal promedio requerido: HH / (días hábiles × jornada). */
export function averageHeadcount(laborHours: Numeric, workingDays: Numeric, dailyHours: Numeric): number {
  const capacity = d(workingDays).mul(d(dailyHours));
  return toNum(roundTo(safeDiv(d(laborHours), capacity), 2));
}
