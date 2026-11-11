/**
 * RRHH: habilitaciones para campo (SCTR / EMO) y tareo semanal.
 *
 *   Semana de tareo: lunes a domingo.
 *   Domingos y feriados: todas las horas trabajadas van a la columna "Dom./feriado".
 *   Importe estimado = tarifa horaria × (HN + 1,25 × H25 + 1,35 × H35 + 2 × HDF)
 *
 * Isomórfico (sin base de datos): lo usan la página de tareo, el Excel y las pruebas.
 */

const MS_DAY = 86_400_000;
const utc = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`);
const isoOf = (dt: Date) => dt.toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => isoOf(new Date(utc(iso).getTime() + n * MS_DAY));
const r2 = (n: number) => Math.round(n * 100) / 100;

export const OVERTIME_25 = 1.25;
export const OVERTIME_35 = 1.35;
export const REST_DAY_FACTOR = 2;

/** Domingo (descanso semanal) o feriado del calendario. */
export function isRestDay(dateIso: string, holidays: ReadonlySet<string>): boolean {
  return utc(dateIso).getUTCDay() === 0 || holidays.has(dateIso.slice(0, 10));
}

export function attendanceHours(dateIso: string, h: { normal: number; ot25: number; ot35: number }, holidays: ReadonlySet<string>) {
  if (isRestDay(dateIso, holidays)) return { normalHours: 0, overtime25Hours: 0, overtime35Hours: 0, holidayHours: r2(h.normal + h.ot25 + h.ot35) };
  return { normalHours: r2(h.normal), overtime25Hours: r2(h.ot25), overtime35Hours: r2(h.ot35), holidayHours: 0 };
}

/** Semana de tareo (lunes a domingo) que contiene la fecha. */
export function tareoWeek(dateIso: string) {
  const dow = (utc(dateIso).getUTCDay() + 6) % 7; // lunes = 0
  const start = addDays(dateIso, -dow);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return { start, end: days[6]!, days };
}

// --- Habilitaciones ---------------------------------------------------------------

export type HabilitationState = "VIGENTE" | "POR_VENCER" | "VENCIDO" | "SIN_DATO";

/** Estado de un documento con vencimiento a una fecha (por vencer: dentro de `warnDays`). */
export function habilitation(expiry: string | null | undefined, onDate: string, warnDays = 15): HabilitationState {
  if (!expiry) return "SIN_DATO";
  if (expiry < onDate) return "VENCIDO";
  if (expiry <= addDays(onDate, warnDays)) return "POR_VENCER";
  return "VIGENTE";
}

export interface FitnessInput {
  sctrExpiry: string | null;
  emoExpiry: string | null;
  emoResult: "APTO" | "APTO_CON_RESTRICCIONES" | "NO_APTO" | null;
  isActive?: boolean;
}

/**
 * ¿Puede ir a campo en `onDate`? Bloquea: SCTR vencido o pendiente de documento,
 * EMO vencido o pendiente de documento, EMO "No apto" o colaborador cesado. Advierte: por vencer
 * dentro de `warnDays` o EMO con restricciones.
 */
export function fieldFitness(e: FitnessInput, onDate: string, warnDays = 15) {
  const blocks: string[] = [];
  const warnings: string[] = [];
  if (e.isActive === false) blocks.push("Colaborador cesado");
  const sctr = habilitation(e.sctrExpiry, onDate, warnDays);
  const emo = habilitation(e.emoExpiry, onDate, warnDays);
  if (sctr === "SIN_DATO") blocks.push("SCTR: pendiente de documento");
  if (sctr === "VENCIDO") blocks.push(`SCTR vencido el ${e.sctrExpiry}`);
  if (sctr === "POR_VENCER") warnings.push(`SCTR vence el ${e.sctrExpiry}`);
  if (emo === "SIN_DATO") blocks.push("EMO: pendiente de documento");
  if (emo === "VENCIDO") blocks.push(`EMO vencido el ${e.emoExpiry}`);
  if (emo === "POR_VENCER") warnings.push(`EMO vence el ${e.emoExpiry}`);
  if (e.emoResult === "NO_APTO") blocks.push("EMO: no apto");
  if (e.emoResult === "APTO_CON_RESTRICCIONES") warnings.push("EMO: apto con restricciones");
  return { ok: blocks.length === 0, sctr, emo, blocks, warnings };
}

// --- Tareo semanal ---------------------------------------------------------------------

export interface AttendanceInput {
  employeeId: string;
  date: string;
  status: string;
  normalHours: number;
  overtime25Hours: number;
  overtime35Hours: number;
  holidayHours: number;
  workOrder?: string | null;
}

export interface TareoEmployee {
  id: string;
  dni: string;
  name: string;
  jobTitle: string;
  regime: string;
  hourlyRate: number;
}

export interface TareoRow extends TareoEmployee {
  /** Horas por día (lun → dom) y la marca del día ("" trabajado, F falta, DM, V, P) */
  days: { date: string; hours: number; mark: string }[];
  workOrders: string[];
  normal: number;
  ot25: number;
  ot35: number;
  holiday: number;
  total: number;
  daysWorked: number;
  amount: number;
}

const MARK: Record<string, string> = { FALTA: "F", DESCANSO_MEDICO: "DM", VACACIONES: "V", PERMISO: "P" };

export function consolidateTareo(weekStart: string, employees: TareoEmployee[], records: AttendanceInput[]): TareoRow[] {
  const week = tareoWeek(weekStart);
  const inWeek = records.filter((r) => r.date >= week.start && r.date <= week.end);
  const byEmp = new Map<string, AttendanceInput[]>();
  for (const r of inWeek) byEmp.set(r.employeeId, [...(byEmp.get(r.employeeId) ?? []), r]);

  return employees
    .filter((e) => byEmp.has(e.id))
    .map((e) => {
      const recs = byEmp.get(e.id)!;
      const days = week.days.map((date) => {
        const rs = recs.filter((r) => r.date === date);
        const hours = r2(rs.reduce((s, r) => s + r.normalHours + r.overtime25Hours + r.overtime35Hours + r.holidayHours, 0));
        const absent = rs.find((r) => r.status !== "PRESENTE");
        return { date, hours, mark: hours > 0 ? "" : absent ? (MARK[absent.status] ?? absent.status) : "" };
      });
      const sum = (k: "normalHours" | "overtime25Hours" | "overtime35Hours" | "holidayHours") => r2(recs.reduce((s, r) => s + r[k], 0));
      const normal = sum("normalHours");
      const ot25 = sum("overtime25Hours");
      const ot35 = sum("overtime35Hours");
      const holiday = sum("holidayHours");
      return {
        ...e,
        days,
        workOrders: [...new Set(recs.flatMap((r) => (r.workOrder ? [r.workOrder] : [])))].sort(),
        normal,
        ot25,
        ot35,
        holiday,
        total: r2(normal + ot25 + ot35 + holiday),
        daysWorked: days.filter((d) => d.hours > 0).length,
        amount: r2(e.hourlyRate * (normal + OVERTIME_25 * ot25 + OVERTIME_35 * ot35 + REST_DAY_FACTOR * holiday)),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}
