/**
 * Importación del inventario institucional: análisis de filas, duplicados,
 * validación y plan de lo que se va a registrar. Isomórfico: la vista previa
 * lo recalcula en el navegador al cambiar de almacén o de categoría, y la
 * confirmación lo vuelve a calcular en el servidor (dentro de la transacción,
 * con datos frescos) antes de escribir nada.
 */
import { z } from "zod";
import { d, roundTo, toNum } from "@/lib/engine/decimal";
import { available, COST_DP, QTY_DP } from "./valuation";
import {
  cleanSerial,
  cleanText,
  equipmentKey,
  IMPORT_CATEGORIES,
  mapUnit,
  materialKey,
  MAX_NAME,
  MAX_SHORT,
  parseCellNumber,
  resolveUnitCode,
  suggestCategory,
  type ImportCategory,
  type ImportField,
  type UnitMapping,
} from "./import-rules";

// -----------------------------------------------------------------------------
//  Tipos
// -----------------------------------------------------------------------------

/** Fila tal como sale del Excel (textos de celda; los números se derivan siempre aquí). */
export interface ImportRow {
  /** `${hoja}!${fila}` */
  id: string;
  sheet: string;
  /** N° de fila en Excel */
  row: number;
  location: string | null;
  description: string | null;
  brand: string | null;
  model: string | null;
  serial: string | null;
  unit: string | null;
  stock: string | null;
  cost: string | null;
  notes: string | null;
  delivery: string | null;
  /** Categoría elegida en la revisión (sin elegir = la sugerida) */
  category?: ImportCategory | null;
}

export interface RowRef {
  id: string;
  sheet: string;
  row: number;
}

/** Ítem del archivo (las filas repetidas se agrupan en una sola línea). */
export interface ImportLine {
  /** id de la primera fila */
  key: string;
  refs: RowRef[];
  description: string | null;
  brand: string | null;
  model: string | null;
  serial: string | null;
  serialUnreadable: boolean;
  location: string | null;
  /** Observaciones (+ entrega / ubicación) */
  notes: string | null;
  unit: UnitMapping;
  /** Cantidad en la unidad del ERP (filas repetidas: suma); null = vacía */
  quantity: number | null;
  /** Costo unitario en la unidad del ERP; null = sin costo */
  unitCost: number | null;
  /** Rótulo de pasillo / estante, no un ítem */
  caption: boolean;
  suggested: ImportCategory;
  chosen: ImportCategory | null;
  materialKey: string;
  equipmentKey: string;
  errors: string[];
  warnings: string[];
}

export interface CatalogMaterial {
  id: string;
  code: string;
  name: string;
  unit: string;
  baseCost: number;
  isActive: boolean;
  brand: string | null;
  model: string | null;
}

export interface CatalogEquipment {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  brand: string | null;
  model: string | null;
  serial: string | null;
  location: string | null;
  units: number;
}

export interface StockSnapshot {
  warehouseId: string;
  resourceId: string;
  quantity: number;
  avgCost: number;
  /** Reservado pendiente para OT (reservas ACTIVAS) */
  reserved: number;
  /** Movimientos de kardex del recurso en el almacén */
  movements: number;
}

/** Datos del ERP con que se arma el plan. */
export interface PlanContext {
  /** Códigos de UnitOfMeasure existentes */
  units: string[];
  materials: CatalogMaterial[];
  equipment: CatalogEquipment[];
  stock: StockSnapshot[];
}

export type ImportMovementType = "SALDO_INICIAL" | "AJUSTE_POSITIVO" | "AJUSTE_NEGATIVO";

export interface PlannedMovement {
  type: ImportMovementType;
  quantity: number;
  /** Costo de ingreso (en el ajuste negativo es el promedio vigente, informativo) */
  unitCost: number;
  costSource: "ARCHIVO" | "LISTA" | "PROMEDIO" | "CERO";
  before: number;
  after: number;
}

export type LineStatus = "NUEVO" | "EXISTE" | "SUMADO" | "OMITIR";

export interface PlannedLine extends ImportLine {
  category: ImportCategory;
  status: LineStatus;
  match: { id: string; code: string; name: string } | null;
  /** Unidad con que queda el recurso (equipos: hm) */
  unitCode: string;
  unitIsNew: boolean;
  /** Material: cantidad del grupo (líneas sumadas incluidas) */
  groupQuantity: number | null;
  movement: PlannedMovement | null;
  /** Material sumado a otra línea con la misma descripción, marca y modelo */
  mergedInto: string | null;
  /** Equipo: unidades de la ficha */
  equipmentUnits: number | null;
  /** Equipo existente: la importación cambia su ubicación o sus unidades */
  equipmentUpdate: { location: string | null; units: number } | null;
}

export interface ImportSummary {
  /** Filas leídas del Excel */
  rows: number;
  /** Ítems (filas repetidas agrupadas) */
  lines: number;
  materials: number;
  equipment: number;
  omitted: number;
  newItems: number;
  existing: number;
  movements: number;
  /** Líneas a importar con error (bloquean la confirmación) */
  errors: number;
  warnings: number;
  /** Filas repetidas que se sumaron a otra */
  duplicates: number;
  /** Movimientos de ingreso valorizados en 0 */
  zeroCost: number;
  unitsToCreate: { code: string; name: string }[];
}

export interface ImportPlan {
  lines: PlannedLine[];
  summary: ImportSummary;
}

/** Hoja leída del Excel. */
export interface ImportSheetInfo {
  name: string;
  /** Fila de encabezados (null = la hoja no tiene el formato) */
  headerRow: number | null;
  /** Campo → texto del encabezado en el archivo */
  columns: Partial<Record<ImportField, string>>;
  /** Encabezados que no se usan (IMÁGENES, STOCK SISTEMA ALMACEN…) */
  ignored: string[];
  rows: number;
  /** Avisos de la hoja: sin encabezado, sin columna de stock… */
  notes: string[];
}

/** Resultado de la vista previa (nada se escribió todavía). */
export interface ImportPreview {
  fileName: string;
  sha256: string;
  size: number;
  sheets: ImportSheetInfo[];
  hiddenSheets: string[];
  rows: ImportRow[];
  context: PlanContext;
  warehouses: { id: string; code: string; name: string; type: "CENTRAL" | "OBRA" }[];
  /** Importaciones anteriores del mismo archivo (misma huella SHA-256) */
  previous: { number: string; createdAt: string; warehouse: string; user: string | null }[];
}

// -----------------------------------------------------------------------------
//  Utilidades
// -----------------------------------------------------------------------------

const qtyFmt = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 6 });
const q = (n: number) => qtyFmt.format(n);
const rq = (n: number) => toNum(roundTo(d(n), QTY_DP));
const rc = (n: number) => toNum(roundTo(d(n), COST_DP));
const EPS = 1e-9;

export const rowLabel = (r: { sheet: string; row: number }) => `${r.sheet} · fila ${r.row}`;
const uniqueJoin = (values: (string | null)[], sep: string) => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) if (v && !seen.has(v.toUpperCase())) (seen.add(v.toUpperCase()), out.push(v));
  return out.length ? out.join(sep) : null;
};

// -----------------------------------------------------------------------------
//  Análisis de filas (sin base de datos)
// -----------------------------------------------------------------------------

interface RowInfo {
  row: ImportRow;
  description: string | null;
  brand: string | null;
  model: string | null;
  serial: string | null;
  serialUnreadable: boolean;
  unit: UnitMapping;
  quantity: number | null;
  unitCost: number | null;
  caption: boolean;
  notes: string | null;
  errors: string[];
  warnings: string[];
}

function analyzeRow(row: ImportRow): RowInfo {
  const errors: string[] = [];
  const warnings: string[] = [];
  const description = cleanText(row.description);
  const brand = cleanText(row.brand);
  const model = cleanText(row.model);
  const { serial, unreadable } = cleanSerial(row.serial);
  const unit = mapUnit(row.unit);
  const stockRaw = parseCellNumber(row.stock);
  const costRaw = parseCellNumber(row.cost);

  if (!description) errors.push("Sin descripción.");
  else if (description.length > MAX_NAME) errors.push(`La descripción pasa de ${MAX_NAME} caracteres.`);
  for (const [label, v] of [["La marca", brand], ["El modelo", model], ["La serie", serial]] as const) {
    if (v && v.length > MAX_SHORT) errors.push(`${label} pasa de ${MAX_SHORT} caracteres.`);
  }

  let quantity: number | null = null;
  if (stockRaw != null && Number.isNaN(stockRaw)) errors.push(`Stock no numérico: «${cleanText(row.stock)}».`);
  else if (stockRaw != null && stockRaw < 0) errors.push(`Stock negativo (${q(stockRaw)}).`);
  else if (stockRaw != null) quantity = rq(stockRaw * unit.factor);

  let unitCost: number | null = null;
  if (costRaw != null && Number.isNaN(costRaw)) warnings.push(`Costo no numérico («${cleanText(row.cost)}»): se ignora.`);
  else if (costRaw != null && costRaw < 0) errors.push("Costo unitario negativo.");
  else if (costRaw != null && costRaw > 0) unitCost = rc(costRaw / unit.factor);

  if (unreadable) warnings.push(`Serie ilegible en el archivo («${cleanText(row.serial)}»): se registra sin serie.`);

  const caption = !!description && unit.blank && stockRaw == null && costRaw == null && !brand && !model && !serial && !unreadable;
  const delivery = cleanText(row.delivery);
  const notes = uniqueJoin([cleanText(row.notes), delivery ? `Entrega / ubicación: ${delivery}` : null], " · ");

  return { row, description, brand, model, serial, serialUnreadable: unreadable, unit, quantity, unitCost, caption, notes, errors, warnings };
}

/**
 * Filas del Excel → ítems. Las filas repetidas (misma descripción, marca,
 * modelo y serie, normalizadas) se agrupan en un solo ítem con las cantidades
 * sumadas; la línea conserva la categoría elegida para su primera fila.
 */
export function analyzeRows(rows: readonly ImportRow[]): ImportLine[] {
  const groups = new Map<string, RowInfo[]>();
  const order: RowInfo[][] = [];
  for (const row of rows) {
    const info = analyzeRow(row);
    // Sin descripción no hay identidad: nunca se agrupa
    const dupKey = info.description ? equipmentKey(info.description, info.brand, info.model, info.serial) : `#${row.id}`;
    const g = groups.get(dupKey);
    if (g) g.push(info);
    else {
      const created = [info];
      groups.set(dupKey, created);
      order.push(created);
    }
  }

  return order.map((g) => {
    const first = g[0]!;
    const errors = g.length === 1 ? [...first.errors] : g.flatMap((x) => x.errors.map((e) => `${rowLabel(x.row)}: ${e}`));
    const warnings = g.length === 1 ? [...first.warnings] : g.flatMap((x) => x.warnings.map((w) => `${rowLabel(x.row)}: ${w}`));

    const withQty = g.filter((x) => x.quantity != null);
    const quantity = withQty.length ? rq(withQty.reduce((s, x) => s + x.quantity!, 0)) : null;
    // Costo: promedio ponderado por cantidad de las filas que lo traen
    const costed = g.filter((x) => x.unitCost != null);
    const weight = costed.reduce((s, x) => s + (x.quantity ?? 0), 0);
    const unitCost = !costed.length ? null : weight > 0 ? rc(costed.reduce((s, x) => s + x.unitCost! * (x.quantity ?? 0), 0) / weight) : costed[0]!.unitCost;

    if (g.length > 1) {
      const others = g.slice(1).map((x) => rowLabel(x.row)).join(", ");
      warnings.unshift(`Fila repetida (${others}): se importa una sola vez con las cantidades sumadas${quantity != null ? ` (${q(quantity)})` : ""}.`);
      const units = [...new Set(g.map((x) => x.unit.code))];
      if (units.length > 1) errors.push(`Las filas repetidas tienen unidades distintas (${units.join(", ")}): corrija el archivo o marque Omitir.`);
    }

    const location = uniqueJoin(g.map((x) => cleanText(x.row.location)), " / ");
    const hasSerial = g.some((x) => x.serial != null || x.serialUnreadable);
    const caption = g.every((x) => x.caption);
    const chosen = first.row.category && IMPORT_CATEGORIES.includes(first.row.category) ? first.row.category : null;

    return {
      key: first.row.id,
      refs: g.map((x) => ({ id: x.row.id, sheet: x.row.sheet, row: x.row.row })),
      description: first.description,
      brand: first.brand,
      model: first.model,
      serial: first.serial,
      serialUnreadable: first.serialUnreadable,
      location,
      notes: uniqueJoin(g.map((x) => x.notes), " · "),
      unit: first.unit,
      quantity,
      unitCost,
      caption,
      suggested: suggestCategory({ hasSerial, unitRaw: first.unit.raw, caption }),
      chosen,
      materialKey: materialKey(first.description, first.brand, first.model),
      equipmentKey: equipmentKey(first.description, first.brand, first.model, first.serial),
      errors,
      warnings,
    };
  });
}

// -----------------------------------------------------------------------------
//  Plan contra el ERP
// -----------------------------------------------------------------------------

function indexBy<T>(items: readonly T[], key: (x: T) => string, prefer: (a: T, b: T) => number) {
  const map = new Map<string, T[]>();
  for (const x of items) {
    const k = key(x);
    const list = map.get(k);
    if (list) list.push(x);
    else map.set(k, [x]);
  }
  for (const list of map.values()) list.sort(prefer);
  return map;
}

const preferActive = <T extends { isActive: boolean; code: string }>(a: T, b: T) => Number(b.isActive) - Number(a.isActive) || a.code.localeCompare(b.code);

/** Categoría efectiva de una línea: la elegida en la revisión, o la sugerida. */
export function lineCategory(line: ImportLine, choices?: Readonly<Record<string, ImportCategory>>): ImportCategory {
  return choices?.[line.key] ?? line.chosen ?? line.suggested;
}

/**
 * Qué se registrará en el almacén `warehouseId`:
 *  - Material sin movimientos en el almacén → SALDO_INICIAL por lo contado.
 *  - Material con stock/kardex → el archivo es un conteo físico: ajuste (+/−) por la diferencia.
 *  - Equipo → ficha nueva (o se actualizan ubicación y unidades de la existente); sin kardex.
 * Los materiales del archivo con la misma descripción, marca y modelo se suman
 * en la primera línea (la serie no distingue materiales).
 */
export function planImport(
  lines: readonly ImportLine[],
  warehouseId: string,
  ctx: PlanContext,
  choices?: Readonly<Record<string, ImportCategory>>,
): ImportPlan {
  const materials = indexBy(ctx.materials, (m) => materialKey(m.name, m.brand, m.model), preferActive);
  const equipment = indexBy(ctx.equipment, (e) => equipmentKey(e.name, e.brand, e.model, e.serial), preferActive);
  const stock = new Map(ctx.stock.filter((s) => s.warehouseId === warehouseId).map((s) => [s.resourceId, s] as const));
  const hmCode = resolveUnitCode({ code: "hm" }, ctx.units);

  const categories = lines.map((l) => lineCategory(l, choices));
  // Materiales del archivo que son el mismo recurso: el primero es el dueño del grupo
  const owner = new Map<string, number>();
  const members = new Map<number, number[]>();
  lines.forEach((l, i) => {
    if (categories[i] !== "MATERIAL" || !l.description) return;
    const o = owner.get(l.materialKey);
    if (o == null) {
      owner.set(l.materialKey, i);
      members.set(i, [i]);
    } else members.get(o)!.push(i);
  });

  const planned = lines.map((line, i): PlannedLine => {
    const category = categories[i]!;
    const base: PlannedLine = {
      ...line,
      errors: [...line.errors],
      warnings: [...line.warnings],
      category,
      status: "OMITIR",
      match: null,
      unitCode: line.unit.code,
      unitIsNew: false,
      groupQuantity: null,
      movement: null,
      mergedInto: null,
      equipmentUnits: null,
      equipmentUpdate: null,
    };
    if (category === "OMITIR") {
      if (line.caption) base.warnings.unshift("Rótulo de pasillo o estante (sin unidad ni stock): se sugiere Omitir.");
      return base;
    }
    if (!line.description) return { ...base, status: "NUEVO" };
    return category === "EQUIPO" ? planEquipment(base, equipment.get(line.equipmentKey)?.[0] ?? null, hmCode) : planMaterial(base, i);
  });

  function planMaterial(p: PlannedLine, i: number): PlannedLine {
    const ownerIdx = owner.get(p.materialKey)!;
    const ownerLine = lines[ownerIdx]!;
    if (p.caption) p.warnings.unshift("Parece un rótulo de pasillo o estante: revise si debe omitirse.");
    if (p.serial || p.serialUnreadable) p.warnings.push("Los materiales no llevan serie: la serie del archivo no se guarda.");

    const candidates = materials.get(p.materialKey) ?? [];
    const match = candidates[0] ?? null;
    if (candidates.length > 1) p.warnings.push(`Hay ${candidates.length} materiales iguales en el maestro (${candidates.map((c) => c.code).join(", ")}): se usa ${match!.code}.`);
    if (match && !match.isActive) p.warnings.push(`${match.code} está inactivo en el maestro.`);
    p.match = match ? { id: match.id, code: match.code, name: match.name } : null;

    // Unidad
    if (match) {
      p.unitCode = match.unit;
      if (p.unit.blank) p.warnings.push(`Sin unidad: se usa la del material existente (${match.unit}).`);
      else if (!resolveUnitCode(p.unit, [match.unit])) {
        p.errors.push(`${match.code} se controla en «${match.unit}» y el archivo dice «${p.unit.raw}»: corrija la unidad o marque Omitir.`);
      }
    } else {
      const existing = resolveUnitCode(p.unit, ctx.units);
      p.unitCode = existing ?? p.unit.code;
      p.unitIsNew = !existing;
      if (p.unit.blank) p.warnings.push("Sin unidad: se asume und.");
      else if (p.unit.unknown) p.warnings.push(`La unidad «${p.unit.raw}» no está en la tabla de conversión: se creará «${p.unit.code}».`);
    }
    if (p.unit.factor !== 1 && p.unit.note) p.warnings.push(`${p.unit.raw} → ${p.unitCode}: ${p.unit.note}.`);

    if (ownerIdx !== i) {
      p.status = "SUMADO";
      p.mergedInto = ownerLine.key;
      if (ownerLine.unit.code !== p.unit.code && !p.unit.blank) {
        p.errors.push(`Es el mismo material que ${rowLabel(ownerLine.refs[0]!)} pero con otra unidad (${p.unit.raw}).`);
      }
      p.warnings.unshift(`Mismo material que ${rowLabel(ownerLine.refs[0]!)}: su cantidad se suma allí.`);
      return p;
    }

    p.status = match ? "EXISTE" : "NUEVO";
    const group = members.get(i)!.map((j) => lines[j]!);
    const withQty = group.filter((l) => l.quantity != null);
    const qty = withQty.length ? rq(withQty.reduce((s, l) => s + l.quantity!, 0)) : null;
    p.groupQuantity = qty;
    if (group.length > 1) {
      p.location = group.map((l) => l.location).filter(Boolean).filter((v, k, a) => a.indexOf(v) === k).join(" / ") || null;
      p.unitCost = p.unitCost ?? group.find((l) => l.unitCost != null)?.unitCost ?? null;
    }

    const s = match ? stock.get(match.id) : undefined;
    const current = s?.quantity ?? 0;
    const hasHistory = !!s && (s.movements > 0 || s.quantity > EPS);

    if (qty == null) {
      p.warnings.push(match ? "Stock vacío: no se modifica el saldo." : "Stock vacío: se crea el ítem sin movimiento.");
      return p;
    }
    if (!hasHistory) {
      if (qty <= EPS) {
        p.warnings.push(match ? "Stock 0: no se registra movimiento." : "Stock 0: se crea el ítem sin movimiento.");
        return p;
      }
      const cost = p.unitCost != null ? { c: p.unitCost, src: "ARCHIVO" as const } : match && match.baseCost > 0 ? { c: rc(match.baseCost), src: "LISTA" as const } : { c: 0, src: "CERO" as const };
      if (cost.src === "CERO") p.warnings.push("Sin costo: el kardex valoriza este saldo inicial en 0.");
      p.movement = { type: "SALDO_INICIAL", quantity: qty, unitCost: cost.c, costSource: cost.src, before: 0, after: qty };
      return p;
    }

    const diff = rq(qty - current);
    if (Math.abs(diff) <= EPS) {
      p.warnings.push(`Conteo igual al saldo del almacén (${q(current)}): sin movimiento.`);
      return p;
    }
    if (diff > 0) {
      const cost =
        p.unitCost != null
          ? { c: p.unitCost, src: "ARCHIVO" as const }
          : s!.avgCost > 0
            ? { c: rc(s!.avgCost), src: "PROMEDIO" as const }
            : match!.baseCost > 0
              ? { c: rc(match!.baseCost), src: "LISTA" as const }
              : { c: 0, src: "CERO" as const };
      if (cost.src === "CERO") p.warnings.push("Sin costo: el ajuste se valoriza en 0.");
      p.movement = { type: "AJUSTE_POSITIVO", quantity: diff, unitCost: cost.c, costSource: cost.src, before: current, after: qty };
      return p;
    }
    const out = -diff;
    const free = available(current, s!.reserved);
    if (out > free + EPS) {
      p.errors.push(
        `El conteo (${q(qty)}) deja menos de lo reservado para OT: saldo ${q(current)}, reservado ${q(s!.reserved)}, ` +
          `se pueden bajar ${q(free)}. Libere reservas o marque Omitir.`,
      );
    }
    p.movement = { type: "AJUSTE_NEGATIVO", quantity: out, unitCost: rc(s!.avgCost), costSource: "PROMEDIO", before: current, after: qty };
    return p;
  }

  function planEquipment(p: PlannedLine, match: CatalogEquipment | null, hm: string | null): PlannedLine {
    p.unitCode = hm ?? "hm";
    p.unitIsNew = !hm;
    if (p.caption) p.warnings.unshift("Parece un rótulo de pasillo o estante: revise si debe omitirse.");
    const qty = p.quantity;
    let units = 1;
    if (qty == null) p.warnings.push("Stock vacío: la ficha se registra con 1 unidad (revise observaciones).");
    else if (qty <= EPS) p.warnings.push("Stock 0 (fuera del almacén): la ficha se registra con 1 unidad (revise observaciones).");
    else if (!Number.isInteger(qty)) p.errors.push(`Un equipo se cuenta en unidades enteras; el archivo dice ${q(qty)}.`);
    else units = qty;
    p.equipmentUnits = units;

    p.match = match ? { id: match.id, code: match.code, name: match.name } : null;
    p.status = match ? "EXISTE" : "NUEVO";
    if (match) {
      if (!match.isActive) p.warnings.push(`${match.code} está inactivo en el maestro.`);
      const location = p.location ?? match.location;
      if (location !== match.location || units !== match.units) p.equipmentUpdate = { location, units };
    }
    return p;
  }

  const active = planned.filter((l) => l.category !== "OMITIR");
  const unitsToCreate = new Map<string, string>();
  for (const l of active) {
    if (l.unitIsNew && (l.status === "NUEVO" || l.category === "EQUIPO")) unitsToCreate.set(l.unitCode, l.category === "EQUIPO" ? "Hora máquina" : l.unit.name);
  }
  const summary: ImportSummary = {
    rows: lines.reduce((s, l) => s + l.refs.length, 0),
    lines: lines.length,
    materials: active.filter((l) => l.category === "MATERIAL").length,
    equipment: active.filter((l) => l.category === "EQUIPO").length,
    omitted: planned.length - active.length,
    newItems: active.filter((l) => l.status === "NUEVO").length,
    existing: active.filter((l) => l.status === "EXISTE").length,
    movements: active.filter((l) => l.movement).length,
    errors: active.filter((l) => l.errors.length > 0).length,
    warnings: active.filter((l) => l.warnings.length > 0).length,
    duplicates: lines.reduce((s, l) => s + l.refs.length - 1, 0),
    zeroCost: active.filter((l) => l.movement && l.movement.type !== "AJUSTE_NEGATIVO" && l.movement.unitCost === 0).length,
    unitsToCreate: [...unitsToCreate].map(([code, name]) => ({ code, name })),
  };
  return { lines: planned, summary };
}

/** Filas con la categoría elegida para su línea (lo que viaja a la confirmación). */
export function rowsWithChoices(rows: readonly ImportRow[], lines: readonly ImportLine[], choices: Readonly<Record<string, ImportCategory>>): ImportRow[] {
  const byRow = new Map<string, ImportCategory>();
  for (const l of lines) {
    const c = lineCategory(l, choices);
    for (const r of l.refs) byRow.set(r.id, c);
  }
  return rows.map((r) => ({ ...r, category: byRow.get(r.id) ?? r.category ?? null }));
}

// -----------------------------------------------------------------------------
//  Contrato de la confirmación
// -----------------------------------------------------------------------------

const cell = (max: number) => z.string().max(max).nullable();

export const importRowSchema = z.object({
  id: z.string().min(1).max(300),
  sheet: z.string().min(1).max(100),
  row: z.number().int().positive().max(1_048_576),
  location: cell(300),
  description: cell(1000),
  brand: cell(300),
  model: cell(300),
  serial: cell(300),
  unit: cell(60),
  stock: cell(100),
  cost: cell(100),
  notes: cell(4000),
  delivery: cell(1000),
  category: z.enum(["MATERIAL", "EQUIPO", "OMITIR"]),
});

export const confirmImportSchema = z.object({
  warehouseId: z.string().min(1, "Elija el almacén.").max(60),
  fileName: z.string().trim().min(1).max(255),
  sha256: z.string().regex(/^[0-9a-f]{64}$/, "Huella del archivo inválida."),
  rows: z
    .array(importRowSchema)
    .min(1, "El archivo no tiene filas para importar.")
    .max(5000, "Importe como máximo 5000 filas por vez.")
    .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length, { message: "Hay filas repetidas en la solicitud." }),
  /** Lo que el usuario vio en la vista previa: si cambió, se pide previsualizar de nuevo */
  expected: z.object({ newItems: z.number().int().min(0), movements: z.number().int().min(0) }).nullable().optional(),
});

export type ConfirmImportInput = z.infer<typeof confirmImportSchema>;
