/**
 * Cotización rápida (formulario «Nueva cotización»): lógica pura compartida por
 * el formulario (cliente) y el servicio (servidor).
 *
 * Los ítems se capturan como una lista ordenada; el código WBS y la jerarquía se
 * derivan del orden y del tipo de cada fila (autonumerado, formato 01.00.00):
 *
 *   Título      01.00.00   agrupa las filas siguientes
 *   Subtítulo   01.01.00   dentro del último título
 *   Partida     01.01.01   dentro del último subtítulo (o 01.02.00 bajo el título,
 *                          o 03.00.00 si aún no hay títulos)
 *
 * Cada partida lleva metrado y precio unitario directo (sin APU). El servidor
 * vuelve a numerar con esta misma función: nunca confía en códigos del cliente.
 */
import { d, toNum } from "@/lib/engine/decimal";
import type { WbsItemType } from "@/lib/engine/types";

export type DraftKind = "TITULO" | "SUBTITULO" | "PARTIDA";

export interface DraftRow {
  id: string;
  kind: DraftKind;
  description: string;
  unit: string | null;
  quantity: number;
  unitPrice: number;
}

export interface NumberedRow extends DraftRow {
  code: string;
  parentId: string | null;
  level: number;
  itemType: WbsItemType;
}

/** Máximo por segmento del código (dos dígitos). */
const MAX_SEGMENT = 99;
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Numera las filas y arma la jerarquía. Un subtítulo sin título previo se trata
 * como título; las partidas cuelgan del último grupo abierto.
 */
export function numberDraftRows(rows: readonly DraftRow[]): { rows: NumberedRow[]; error: string | null } {
  let t = 0; // títulos (1.er segmento)
  let s = 0; // subtítulos y partidas bajo el título (2.º segmento)
  let p = 0; // partidas bajo el subtítulo (3.er segmento)
  let title: string | null = null;
  let subtitle: string | null = null;
  let error: string | null = null;
  const out: NumberedRow[] = [];

  for (const row of rows) {
    let segs: [number, number, number];
    let parentId: string | null;
    let level: number;
    const kind: DraftKind = row.kind === "SUBTITULO" && !title ? "TITULO" : row.kind;

    if (kind === "TITULO") {
      t += 1;
      s = 0;
      p = 0;
      title = row.id;
      subtitle = null;
      segs = [t, 0, 0];
      parentId = null;
      level = 0;
    } else if (kind === "SUBTITULO") {
      s += 1;
      p = 0;
      subtitle = row.id;
      segs = [t, s, 0];
      parentId = title;
      level = 1;
    } else if (subtitle) {
      p += 1;
      segs = [t, s, p];
      parentId = subtitle;
      level = 2;
    } else if (title) {
      s += 1;
      segs = [t, s, 0];
      parentId = title;
      level = 1;
    } else {
      t += 1;
      segs = [t, 0, 0];
      parentId = null;
      level = 0;
    }

    if (!error && segs.some((x) => x > MAX_SEGMENT)) error = `Máximo ${MAX_SEGMENT} ítems por nivel (ítem ${segs.join(".")}).`;
    out.push({
      ...row,
      kind,
      code: segs.map(pad).join("."),
      parentId,
      level,
      itemType: kind === "PARTIDA" ? "PARTIDA" : "TITULO",
    });
  }
  return { rows: out, error };
}

/**
 * Nodos WBS para el motor y para guardar: partidas con precio directo, sin APU.
 * Con el cálculo APU.xlsx el precio directo es un costo en soles: si la oferta es en
 * dólares, el P.U. escrito en US$ se multiplica por el tipo de cambio (`toCost`).
 */
export function draftToWbs(rows: readonly NumberedRow[], toCost = 1) {
  const cost = (price: number) => (toCost === 1 ? price : toNum(d(price).mul(d(toCost))));
  return rows.map((r, i) => {
    const partida = r.itemType === "PARTIDA";
    return {
      id: r.id,
      parentId: r.parentId,
      code: r.code,
      itemType: r.itemType,
      description: r.description.trim(),
      unit: partida ? r.unit : null,
      quantity: partida ? r.quantity : 0,
      sortOrder: i + 1,
      apu: null,
      directUnitPrice: partida ? cost(r.unitPrice) : null,
    };
  });
}

/** Márgenes de la cotización rápida: el precio unitario ya es el de venta (sin GG, utilidad ni descuento). */
export function quickMarkup(applyIgv: boolean, igvRate: number) {
  return { ggMode: "PORCENTAJE" as const, ggPercent: 0, utilityPct: 0, discountPct: 0, igvRate, applyIgv };
}

export const DEFAULT_IGV_RATE = 0.18;

/** Prefijo del código correlativo: SAT-26-PE- */
export function quoteCodePrefix(year: number) {
  return `SAT-${String(year).slice(-2)}-PE-`;
}

/** Siguiente correlativo libre (SAT-26-PE-0003) a partir de los códigos existentes del año. */
export function suggestQuoteCode(existingCodes: readonly string[], year: number): string {
  const prefix = quoteCodePrefix(year);
  const max = existingCodes.reduce((m, c) => {
    if (!c.startsWith(prefix)) return m;
    const n = Number(c.slice(prefix.length));
    return Number.isInteger(n) && n > m ? n : m;
  }, 0);
  return `${prefix}${String(max + 1).padStart(4, "0")}`;
}

/** Fecha de fin para un plazo en días calendario (el día de inicio cuenta): 2026-11-16 + 10 → 2026-11-25. */
export function endDateFor(startIso: string, calendarDays: number): string {
  const d = new Date(`${startIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Math.max(1, calendarDays) - 1);
  return d.toISOString().slice(0, 10);
}

/** Hoy en Lima (AAAA-MM-DD), para la fecha de emisión por defecto. */
export function todayInLima(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
