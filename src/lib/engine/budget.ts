/**
 * Presupuesto: árbol WBS, Gastos Generales, prorrateo de supervisión y
 * hoja resumen (Costo Directo → GG → Utilidad → Descuento → IGV → Total).
 *
 *   Parcial partida  = Metrado × Costo Unitario APU (o × precio unitario directo)
 *   Título           = Σ parciales de sus hijos
 *   CD               = Σ partidas (+ supervisión si se prorratea)
 *   GG               = Σ GG desagregados (fijos + variables)  |  CD × % GG
 *   Utilidad         = CD × % utilidad
 *   Valor de venta   = (CD + GG + U) × (1 − % descuento)
 *   IGV              = Valor de venta × 18 %
 *   Total            = Valor de venta + IGV
 */
import {
  allocateProportionally,
  d,
  DEFAULT_ROUNDING,
  roundTo,
  safeDiv,
  sumD,
  toNum,
  ZERO,
  type Decimal,
  type Numeric,
  type RoundingPolicy,
} from "./decimal";
import { computeApu } from "./apu";
import {
  emptyCategoryAmounts,
  RESOURCE_CATEGORIES,
  type BudgetSummary,
  type CategoryAmounts,
  type MarkupInput,
  type OverheadItemInput,
  type OverheadResult,
  type SupervisionAllocation,
  type WbsNodeInput,
  type WbsNodeResult,
} from "./types";

// --- Utilidades de códigos WBS -------------------------------------------------

/** Compara códigos "01.02.10" segmento a segmento (numérico cuando aplica). */
export function compareWbsCodes(a: string, b: string): number {
  const pa = a.split(".");
  const pb = b.split(".");
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? "";
    const y = pb[i] ?? "";
    const nx = Number(x);
    const ny = Number(y);
    const cmp = !Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : x.localeCompare(y);
    if (cmp !== 0) return cmp;
  }
  return 0;
}

/**
 * Código del siguiente hijo con formato fijo de 3 niveles (01.00.00):
 *   nextChildCode(null, ["01.00.00"])            → "02.00.00"
 *   nextChildCode("01.00.00", ["01.01.00"])      → "01.02.00"
 *   nextChildCode("01.02.00", [])                → "01.02.01"
 * Para niveles más profundos agrega un segmento: "01.02.03" → "01.02.03.01".
 * Respeta la numeración que ya trae la cotización (p. ej. importada de APU.xlsx sin ceros de relleno):
 *   nextChildCode(null, ["01", "06"])            → "07"
 *   nextChildCode("02", [])                      → "02.01"
 */
export function nextChildCode(parentCode: string | null, siblingCodes: string[], levels = 3): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const parentSegs = parentCode ? parentCode.split(".") : [];
  // Profundidad efectiva del padre = segmentos hasta el último distinto de "00"
  let depth = parentSegs.length;
  while (depth > 0 && /^0+$/.test(parentSegs[depth - 1]!)) depth--;
  const childIndex = depth; // posición del segmento que se incrementa

  const used = siblingCodes.map((c) => Number(c.split(".")[childIndex] ?? 0)).filter((n) => !Number.isNaN(n));
  const next = (used.length ? Math.max(...used) : 0) + 1;

  const segs = parentSegs.slice(0, depth);
  segs.push(pad(next));
  // Formato de los hermanos; sin hermanos, el del padre (sin "00" de relleno → hijo sin relleno); si no, `levels`
  const unpaddedParent = parentSegs.length > 0 && parentSegs.length === depth && parentSegs.length < levels;
  const width = siblingCodes.length ? Math.max(...siblingCodes.map((c) => c.split(".").length)) : unpaddedParent ? segs.length : levels;
  const total = Math.max(width, segs.length);
  while (segs.length < total) segs.push("00");
  return segs.join(".");
}

// --- Árbol WBS -------------------------------------------------------------------

export interface WbsComputation {
  rows: WbsNodeResult[];
  directCostBase: number;
  byCategory: CategoryAmounts;
  laborHours: number;
  warnings: string[];
}

export function computeWbs(
  nodes: WbsNodeInput[],
  quoteDailyHours: Numeric,
  policy: RoundingPolicy = DEFAULT_ROUNDING,
): WbsComputation {
  const warnings: string[] = [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const children = new Map<string | null, WbsNodeInput[]>();

  for (const n of nodes) {
    let parent = n.parentId;
    if (parent !== null && !byId.has(parent)) {
      warnings.push(`Ítem ${n.code}: padre inexistente; se ubica en la raíz.`);
      parent = null;
    }
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent)!.push(n);
  }
  for (const list of children.values()) {
    list.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || compareWbsCodes(a.code, b.code));
  }

  const rows: WbsNodeResult[] = [];
  const visited = new Set<string>();

  interface Acc { total: Decimal; cat: Record<string, Decimal>; hh: Decimal }

  const visit = (node: WbsNodeInput, level: number): Acc => {
    visited.add(node.id);
    const kids = (children.get(node.id) ?? []).filter((k) => !visited.has(k.id));
    const row: WbsNodeResult = {
      id: node.id,
      parentId: node.parentId,
      code: node.code,
      description: node.description,
      itemType: node.itemType,
      level,
      quantity: 0,
      unitCost: 0,
      total: 0,
      byCategory: emptyCategoryAmounts(),
      laborHours: 0,
      proratedSupervision: 0,
      unitCostWithSupervision: 0,
      totalWithSupervision: 0,
      apu: null,
      childIds: kids.map((k) => k.id),
    };
    rows.push(row);

    let acc: Acc;
    if (node.itemType === "PARTIDA" && kids.length === 0) {
      const qty = d(node.quantity);
      const direct = node.directUnitPrice != null ? roundTo(d(node.directUnitPrice), policy.unitCost) : null;
      if (!node.apu && direct == null) warnings.push(`Partida ${node.code} sin APU (costo unitario 0).`);
      if (qty.isZero()) warnings.push(`Partida ${node.code} con metrado 0.`);
      // Precio directo: sin APU, no aporta a categorías ni horas-hombre
      const apu =
        direct == null && node.apu ? computeApu({ ...node.apu, dailyHours: node.apu.dailyHours ?? quoteDailyHours }, policy) : null;
      apu?.warnings.forEach((w) => warnings.push(`Partida ${node.code}: ${w}`));

      const unitCost = direct ?? d(apu?.unitCost ?? 0);
      const total = roundTo(qty.mul(unitCost), policy.total);
      const cat: Record<string, Decimal> = {};
      for (const c of RESOURCE_CATEGORIES) cat[c] = roundTo(qty.mul(d(apu?.byCategory[c] ?? 0)), policy.total);
      const hh = qty.mul(d(apu?.laborHoursPerUnit ?? 0));

      row.quantity = toNum(qty);
      row.unitCost = toNum(unitCost);
      row.apu = apu;
      acc = { total, cat, hh };
    } else {
      if (node.itemType === "PARTIDA") warnings.push(`Partida ${node.code} tiene sub-ítems: se trata como título.`);
      const parts = kids.map((k) => visit(k, level + 1));
      const cat: Record<string, Decimal> = {};
      for (const c of RESOURCE_CATEGORIES) cat[c] = sumD(parts.map((p) => p.cat[c]!));
      acc = { total: sumD(parts.map((p) => p.total)), cat, hh: sumD(parts.map((p) => p.hh)) };
    }

    row.total = toNum(acc.total);
    row.totalWithSupervision = row.total;
    row.unitCostWithSupervision = row.unitCost;
    row.laborHours = toNum(roundTo(acc.hh, 4));
    for (const c of RESOURCE_CATEGORIES) row.byCategory[c] = toNum(acc.cat[c]!);
    return acc;
  };

  const roots = (children.get(null) ?? []).map((r) => visit(r, 0));
  const unreached = nodes.filter((n) => !visited.has(n.id));
  if (unreached.length) warnings.push(`Referencia circular en WBS: ${unreached.map((n) => n.code).join(", ")}.`);

  const byCategory = emptyCategoryAmounts();
  for (const c of RESOURCE_CATEGORIES) byCategory[c] = toNum(sumD(roots.map((r) => r.cat[c]!)));

  return {
    rows,
    directCostBase: toNum(sumD(roots.map((r) => r.total))),
    byCategory,
    laborHours: toNum(roundTo(sumD(roots.map((r) => r.hh)), 4)),
    warnings,
  };
}

/**
 * Prorratea la supervisión entre las partidas en proporción a su parcial y
 * propaga los montos a los títulos. La suma de lo prorrateado es exacta.
 */
export function applySupervisionProration(rows: WbsNodeResult[], amount: Numeric, policy: RoundingPolicy = DEFAULT_ROUNDING) {
  const leaves = rows.filter((r) => r.childIds.length === 0 && r.itemType === "PARTIDA");
  const shares = allocateProportionally(d(amount), leaves.map((l) => d(l.total)), policy.total);
  const byId = new Map(rows.map((r) => [r.id, r]));

  leaves.forEach((leaf, i) => {
    const share = shares[i]!;
    leaf.proratedSupervision = toNum(share);
    leaf.totalWithSupervision = toNum(d(leaf.total).plus(share));
    leaf.unitCostWithSupervision =
      leaf.quantity > 0 ? toNum(roundTo(d(leaf.totalWithSupervision).div(d(leaf.quantity)), policy.unitCost)) : leaf.unitCost;
  });
  // Títulos: de abajo hacia arriba (rows está en preorden)
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]!;
    if (r.childIds.length === 0) continue;
    const kids = r.childIds.map((id) => byId.get(id)!);
    r.proratedSupervision = toNum(sumD(kids.map((k) => d(k.proratedSupervision))));
    r.totalWithSupervision = toNum(sumD(kids.map((k) => d(k.totalWithSupervision))));
  }
}

// --- Gastos Generales ------------------------------------------------------------

export function computeOverhead(
  items: OverheadItemInput[],
  schedule: { workingDays: number; months: number; executionDays?: number | null },
  policy: RoundingPolicy = DEFAULT_ROUNDING,
): OverheadResult & { warnings: string[] } {
  const warnings: string[] = [];
  const lines = items.map((item) => {
    let duration: Decimal;
    if (item.duration != null) duration = d(item.duration);
    else if (item.basis === "DIAS_HABILES") duration = d(schedule.workingDays);
    else if (item.basis === "MESES") duration = d(schedule.months);
    // Plazo ofertado (días calendario); sin plazo cae a los días hábiles del cronograma
    else if (item.basis === "DIAS_PLAZO") duration = d(schedule.executionDays ?? schedule.workingDays);
    else duration = d(1);

    if (item.duration == null && item.basis !== "GLOBAL" && duration.isZero()) {
      warnings.push(`GG "${item.description}": sin cronograma, duración 0.`);
    }
    const partial = roundTo(
      d(item.quantity, 1).mul(d(item.participation, 1)).mul(duration).mul(d(item.unitCost)),
      policy.total,
    );
    return {
      id: item.id,
      description: item.description,
      nature: item.nature,
      duration: toNum(duration),
      partial,
      isSupervision: item.isSupervision ?? false,
    };
  });

  const sum = (pred: (l: (typeof lines)[number]) => boolean) => toNum(sumD(lines.filter(pred).map((l) => l.partial)));
  return {
    lines: lines.map((l) => ({ ...l, partial: toNum(l.partial) })),
    fixed: sum((l) => l.nature === "FIJO"),
    variable: sum((l) => l.nature === "VARIABLE"),
    supervision: sum((l) => l.isSupervision),
    supervisionFixed: sum((l) => l.isSupervision && l.nature === "FIJO"),
    total: sum(() => true),
    warnings,
  };
}

// --- Hoja resumen ----------------------------------------------------------------

export interface SummaryInput {
  byCategory: CategoryAmounts;
  directCostBase: Numeric;
  overhead: OverheadResult;
  markup: MarkupInput;
  supervisionAllocation?: SupervisionAllocation;
  policy?: RoundingPolicy;
}

export function computeBudgetSummary(input: SummaryInput): BudgetSummary {
  const policy = input.policy ?? DEFAULT_ROUNDING;
  const r = (x: Decimal) => roundTo(x, policy.total);
  const m = input.markup;

  const prorate = input.supervisionAllocation === "PRORRATEO_PARTIDAS" && m.ggMode === "DESAGREGADO";
  const supervision = prorate ? d(input.overhead.supervision) : ZERO;

  const directCostBase = d(input.directCostBase);
  const directCost = directCostBase.plus(supervision);

  let overhead: Decimal;
  let overheadFixed = ZERO;
  let overheadVariable = ZERO;
  if (m.ggMode === "PORCENTAJE") {
    overhead = r(directCost.mul(d(m.ggPercent)));
  } else {
    // La supervisión prorrateada sale de GG y se traslada al CD
    const supFixed = prorate ? d(input.overhead.supervisionFixed) : ZERO;
    overheadFixed = d(input.overhead.fixed).minus(supFixed);
    overheadVariable = d(input.overhead.variable).minus(supervision.minus(supFixed));
    overhead = overheadFixed.plus(overheadVariable);
  }

  const utility = r(directCost.mul(d(m.utilityPct)));
  const subtotalBeforeDiscount = directCost.plus(overhead).plus(utility);
  const discount = r(subtotalBeforeDiscount.mul(d(m.discountPct)));
  const subtotal = subtotalBeforeDiscount.minus(discount);
  const igvRate = m.applyIgv === false ? ZERO : d(m.igvRate, "0.18");
  const tax = r(subtotal.mul(igvRate));

  return {
    laborCost: input.byCategory.MANO_DE_OBRA,
    materialCost: input.byCategory.MATERIAL,
    equipmentCost: input.byCategory.EQUIPO_HERRAMIENTA,
    subcontractCost: input.byCategory.SUBCONTRATO,
    directCostBase: toNum(directCostBase),
    proratedSupervision: toNum(supervision),
    directCost: toNum(directCost),
    overhead: toNum(overhead),
    overheadFixed: toNum(overheadFixed),
    overheadVariable: toNum(overheadVariable),
    overheadPct: toNum(roundTo(safeDiv(overhead, directCost), 6)),
    utility: toNum(utility),
    utilityPct: toNum(d(m.utilityPct)),
    subtotalBeforeDiscount: toNum(subtotalBeforeDiscount),
    discount: toNum(discount),
    subtotal: toNum(subtotal),
    tax: toNum(tax),
    igvRate: toNum(igvRate),
    total: toNum(subtotal.plus(tax)),
  };
}
