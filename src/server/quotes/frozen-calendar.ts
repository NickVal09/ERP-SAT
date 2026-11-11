// Sin "server-only": no tiene secretos y así se prueba con vitest (la BD se inyecta).
import type { Prisma } from "@prisma/client";
import { DEFAULT_WEEKEND_MASK, toUtcDate } from "@/lib/engine/calendar";

/**
 * Calendario congelado en la cotización desde que se envía a aprobación.
 *
 * Las firmas y el snapshot de la revisión aprobada incluyen los días hábiles del
 * plazo. Si la cotización leyera siempre el calendario maestro, agregar un
 * feriado dentro de su plazo cambiaría lo firmado. Por eso al enviar a
 * aprobación se copia la máscara y los feriados del plazo; al volver a borrador
 * se descarta y la cotización vuelve a usar el calendario vigente.
 */
export interface FrozenCalendar {
  name: string | null;
  weekendMask: string;
  /** Solo los feriados dentro del plazo (los únicos que cuentan) */
  holidays: { date: string; name: string }[];
}

type Db = Pick<Prisma.TransactionClient, "workCalendar">;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = (d: Date) => d.toISOString().slice(0, 10);

export async function freezeCalendar(
  db: Db,
  q: { calendarId: string | null; startDate: Date | null; endDate: Date | null },
): Promise<FrozenCalendar> {
  const cal = q.calendarId ? await db.workCalendar.findUnique({ where: { id: q.calendarId }, include: { holidays: { orderBy: { date: "asc" } } } }) : null;
  if (!cal) return { name: null, weekendMask: DEFAULT_WEEKEND_MASK, holidays: [] };
  if (!q.startDate || !q.endDate) return { name: cal.name, weekendMask: cal.weekendMask, holidays: [] };
  const [from, to] = [day(q.startDate), day(q.endDate)].sort();
  return {
    name: cal.name,
    weekendMask: cal.weekendMask,
    holidays: cal.holidays.map((h) => ({ date: day(h.date), name: h.name })).filter((h) => h.date >= from! && h.date <= to!),
  };
}

/** Lee el JSON guardado; null si no hay o si no tiene la forma esperada. */
export function parseFrozenCalendar(value: Prisma.JsonValue | null | undefined): FrozenCalendar | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.weekendMask !== "string" || !/^[01]{7}$/.test(v.weekendMask) || !Array.isArray(v.holidays)) return null;
  const holidays: FrozenCalendar["holidays"] = [];
  for (const h of v.holidays) {
    if (!h || typeof h !== "object") return null;
    const { date, name } = h as Record<string, unknown>;
    if (typeof date !== "string" || !ISO_DAY.test(date)) return null;
    holidays.push({ date, name: typeof name === "string" ? name : "" });
  }
  return { name: typeof v.name === "string" ? v.name : null, weekendMask: v.weekendMask, holidays };
}

/** Feriados del calendario congelado como fechas UTC (misma forma que los del calendario vivo). */
export const frozenHolidayDates = (f: FrozenCalendar) => f.holidays.map((h) => toUtcDate(h.date));
