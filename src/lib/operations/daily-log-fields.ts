/**
 * Reglas puras del Informe diario de campo (parte diario, formato SAT-CPP-IF-1026-003).
 * Sin dependencias: las usan el formulario (navegador), los servicios, las
 * consultas y las pruebas.
 */

// --- Estados y edición --------------------------------------------------------------

/** Estados en los que el parte todavía se puede modificar (nunca APROBADO). */
export const EDITABLE_DAILY_LOG_STATUSES = ["BORRADOR", "OBSERVADO", "ENVIADO"] as const;

export const isDailyLogEditableStatus = (status: string) => (EDITABLE_DAILY_LOG_STATUSES as readonly string[]).includes(status);

/**
 * ¿Puede este usuario modificar el parte? Quien lo registró, el supervisor o el
 * residente asignados a la OT, o un administrador. (La OT abierta, el permiso
 * daily_log UPDATE y el alcance del supervisor de campo se verifican aparte.)
 */
export function canEditDailyLog(
  user: { id: string; roles: readonly string[] },
  log: { status: string; reportedById: string },
  wo: { supervisorId: string | null; residentId: string | null },
): boolean {
  if (!isDailyLogEditableStatus(log.status)) return false;
  return user.roles.includes("ADMIN") || log.reportedById === user.id || wo.supervisorId === user.id || wo.residentId === user.id;
}

// --- Checklist rápido ---------------------------------------------------------------

export const DAILY_LOG_CHECKS = ["equipmentRunning", "lotoExecuted", "toolsComplete", "sparesAvailable"] as const;
export type DailyLogCheck = (typeof DAILY_LOG_CHECKS)[number];

/** Sí / No / sin responder (null) */
export const yesNo = (v: boolean | null | undefined) => (v == null ? "—" : v ? "Sí" : "No");

// --- Actividades ----------------------------------------------------------------------

/** Quita la numeración que el usuario haya escrito a mano ("1.", "2)", "- ", "• "). */
const stripBullet = (s: string) => s.replace(/^\s*(?:\d{1,3}\s*[.)\-–]\s*|[-–•*·]\s+)/, "").trim();

/** Limpia la lista: sin numeración manual, sin vacíos. */
export function normalizeActivities(items: readonly string[]): string[] {
  return items.map(stripBullet).filter((s) => s.length > 0);
}

/** Partes antiguos (sin `activities`): una actividad por línea del resumen. */
export function activitiesFromSummary(summary: string | null | undefined): string[] {
  return normalizeActivities((summary ?? "").split(/\r?\n/));
}

/** Resumen de texto (compatibilidad con reportes que leen `summary`): "1. …\n2. …" */
export function activitiesToSummary(items: readonly string[]): string | null {
  return items.length ? items.map((a, i) => `${i + 1}. ${a}`).join("\n") : null;
}

/** Lee el JSON guardado: string[] o null si no hay o tiene otra forma. */
export function readActivities(json: unknown): string[] | null {
  if (!Array.isArray(json)) return null;
  const list = json.filter((x): x is string => typeof x === "string").map((s) => s.trim()).filter(Boolean);
  return list.length ? list : null;
}

// --- Mediciones / pruebas ---------------------------------------------------------------

export interface DailyLogMeasurement {
  /** Ítem o parámetro: "Capacitancia C1", "Corriente fase R", "Lazo FT-101 (25 %)" */
  item: string;
  unit: string;
  /** Valor medido tal como se escribió ("12,5", "OK") */
  value: string;
  /** Valor de referencia / esperado (opcional) */
  reference: string | null;
  /** Error % = (medido − referencia) / referencia × 100, si ambos son numéricos */
  error: number | null;
}

/** Unidades sugeridas en el formulario (se puede escribir cualquier otra). */
export const MEASUREMENT_UNITS = ["µF", "A", "mA", "V", "kV", "°C", "%", "Ω", "MΩ", "Hz", "kW", "kVA", "rpm", "bar", "psi", "mm/s"] as const;

/**
 * Número de una medición: acepta "12.5", "12,5", "-3", "1.234,5" o "1,234.5".
 * Con una sola coma y sin punto, la coma es decimal ("1,234" = 1,234).
 * null si no es un número ("OK", "Conforme", "").
 */
export function parseMeasureNumber(raw: string | null | undefined): number | null {
  const s = (raw ?? "").replace(/\s/g, "");
  if (!/^[-+]?(?:\d[\d.,]*)$/.test(s)) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let normalized = s;
  if (lastComma > -1 && lastDot > -1) normalized = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (lastComma > -1) {
    if (s.indexOf(",") !== lastComma) return null; // "1,2,3"
    normalized = s.replace(",", ".");
  } else if (s.indexOf(".") !== lastDot) return null; // "1.2.3"
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

/** Error % = (medido − referencia) / referencia × 100 con 2 decimales; null si falta un número o la referencia es 0. */
export function measurementError(value: string | null | undefined, reference: string | null | undefined): number | null {
  const v = parseMeasureNumber(value);
  const r = parseMeasureNumber(reference);
  if (v == null || r == null || r === 0) return null;
  const e = ((v - r) / r) * 100;
  return Math.round(e * 100) / 100 + 0; // + 0: evita -0
}

/** Normaliza una medición (recalcula el error; nunca se confía en el del cliente). */
export function normalizeMeasurement(m: { item: string; unit?: string | null; value: string; reference?: string | null }): DailyLogMeasurement {
  const reference = m.reference?.trim() || null;
  return { item: m.item.trim(), unit: (m.unit ?? "").trim(), value: m.value.trim(), reference, error: measurementError(m.value, reference) };
}

/** Lee el JSON guardado; ignora filas con otra forma (partes antiguos: null → []). */
export function readMeasurements(json: unknown): DailyLogMeasurement[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((x) => {
    if (!x || typeof x !== "object") return [];
    const r = x as Record<string, unknown>;
    if (typeof r.item !== "string" || r.value == null) return [];
    const value = typeof r.value === "number" ? String(r.value) : typeof r.value === "string" ? r.value : null;
    if (value == null) return [];
    const reference = typeof r.reference === "number" ? String(r.reference) : typeof r.reference === "string" ? r.reference : null;
    return [normalizeMeasurement({ item: r.item, unit: typeof r.unit === "string" ? r.unit : "", value, reference })];
  });
}

// --- Recursos de la OT ------------------------------------------------------------------

/** Periodo de una asignación a la cuadrilla (fechas ISO "AAAA-MM-DD"). */
export interface CrewPeriod {
  start: string;
  end: string | null;
  /** Día en que se liberó la asignación (zona Lima), si se liberó */
  releasedOn: string | null;
}

/** ¿El trabajador estaba en la cuadrilla de la OT en esa fecha? */
export function assignmentCovers(p: CrewPeriod, date: string): boolean {
  if (date < p.start) return false;
  if (p.end && date > p.end) return false;
  if (p.releasedOn && date > p.releasedOn) return false;
  return true;
}

const EPS = 1e-6;
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Saldo despachado a la OT que otros partes todavía no consumen (nunca negativo). */
export function materialRemaining(issued: number, consumedElsewhere: number): number {
  return Math.max(0, round6(issued - consumedElsewhere));
}

export interface MaterialOverdraw {
  resourceId: string;
  requested: number;
  remaining: number;
}

/**
 * Compara lo que consume el parte (sumando filas del mismo material) con el saldo
 * despachado sin consumir. Devuelve los materiales que se pasan (o que nunca se despacharon).
 */
export function materialOverdraws(
  lines: readonly { resourceId: string; quantity: number }[],
  balance: ReadonlyMap<string, { issued: number; consumedElsewhere: number }>,
): MaterialOverdraw[] {
  const requested = new Map<string, number>();
  for (const l of lines) if (l.quantity > 0) requested.set(l.resourceId, round6((requested.get(l.resourceId) ?? 0) + l.quantity));
  const out: MaterialOverdraw[] = [];
  for (const [resourceId, qty] of requested) {
    const b = balance.get(resourceId);
    const remaining = b ? materialRemaining(b.issued, b.consumedElsewhere) : 0;
    if (qty > remaining + EPS) out.push({ resourceId, requested: qty, remaining });
  }
  return out;
}
