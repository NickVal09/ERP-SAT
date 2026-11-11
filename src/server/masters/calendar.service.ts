import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { networkDays } from "@/lib/engine/calendar";
import { peruNationalHolidays } from "@/lib/masters/holidays-pe";
import type { CalendarInput, HolidayInput } from "@/lib/validation/calendar";
import type { MasterResult } from "./resources.service";

/**
 * Calendario laboral (máscara de no laborables + feriados). Lo usan los
 * borradores para contar los días hábiles del plazo; las cotizaciones enviadas
 * a aprobación o aprobadas tienen su calendario congelado (frozenCalendar), así
 * que editar aquí nunca altera lo firmado.
 */
type Tx = Prisma.TransactionClient;
type CalendarState = { mask: string; holidays: string[] };

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const day = (d: Date) => d.toISOString().slice(0, 10);
const dayFormat = new Intl.DateTimeFormat("es-PE", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const formatDay = (iso: string) => dayFormat.format(utc(iso));

async function calendarState(tx: Tx, calendarId: string): Promise<CalendarState | null> {
  const cal = await tx.workCalendar.findUnique({ where: { id: calendarId }, include: { holidays: { select: { date: true } } } });
  return cal ? { mask: cal.weekendMask, holidays: cal.holidays.map((h) => day(h.date)) } : null;
}

/** Borradores que siguen este calendario y cuyos días hábiles cambian. */
async function draftImpact(tx: Tx, calendarId: string, before: CalendarState, after: CalendarState) {
  const quotes = await tx.projectQuote.findMany({
    where: { calendarId, isLocked: false, startDate: { not: null }, endDate: { not: null } },
    select: { code: true, revision: true, startDate: true, endDate: true, frozenCalendar: true },
    orderBy: [{ code: "asc" }, { revisionNumber: "asc" }],
  });
  return quotes
    .filter((q) => q.frozenCalendar == null)
    .filter((q) => networkDays(q.startDate!, q.endDate!, before.mask, before.holidays) !== networkDays(q.startDate!, q.endDate!, after.mask, after.holidays))
    .map((q) => `${q.code} Rev ${q.revision}`);
}

function impactNote(affected: string[]) {
  if (!affected.length) return "";
  const list = affected.length <= 3 ? affected.join(", ") : `${affected.slice(0, 3).join(", ")} y ${affected.length - 3} más`;
  return ` Cambian los días hábiles de ${affected.length === 1 ? "la cotización en borrador" : "las cotizaciones en borrador"} ${list}; su total se actualiza al guardar el presupuesto.`;
}

/** Ejecuta un cambio y devuelve qué borradores cambian de días hábiles. */
async function withImpact(tx: Tx, calendarId: string, change: () => Promise<void>) {
  const before = await calendarState(tx, calendarId);
  await change();
  const after = await calendarState(tx, calendarId);
  return before && after ? draftImpact(tx, calendarId, before, after) : [];
}

const audit = (tx: Tx, user: CurrentUser, action: "CREATE" | "UPDATE" | "DELETE", entity: string, entityId: string, before?: object, after?: object) =>
  tx.auditLog.create({
    data: {
      userId: user.id,
      action,
      entity,
      entityId,
      before: before as Prisma.InputJsonValue | undefined,
      after: after as Prisma.InputJsonValue | undefined,
    },
  });

// --- Calendarios ----------------------------------------------------------------------

export async function saveCalendar(user: CurrentUser, input: CalendarInput): Promise<MasterResult> {
  return prisma.$transaction(async (tx) => {
    const before = input.id ? await tx.workCalendar.findUnique({ where: { id: input.id } }) : null;
    if (input.id && !before) return { ok: false as const, error: "El calendario ya no existe." };
    // Sin distinguir mayúsculas ni tildes (no depende de la intercalación de la BD)
    const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
    const clash = (await tx.workCalendar.findMany({ select: { id: true, name: true } })).find((c) => c.id !== before?.id && fold(c.name) === fold(input.name));
    if (clash) return { ok: false as const, error: `Ya existe un calendario llamado «${clash.name}».` };
    if (before?.isDefault && !input.isDefault) {
      return { ok: false as const, error: "Este es el calendario predeterminado: marque otro como predeterminado en su lugar." };
    }

    if (input.isDefault) await tx.workCalendar.updateMany({ where: { isDefault: true, ...(before ? { NOT: { id: before.id } } : {}) }, data: { isDefault: false } });
    const data = { name: input.name, weekendMask: input.weekendMask, isDefault: input.isDefault };
    if (!before) {
      const created = await tx.workCalendar.create({ data });
      await audit(tx, user, "CREATE", "WorkCalendar", created.id, undefined, data);
      return { ok: true as const, id: created.id, message: `Calendario «${created.name}» creado. Cargue sus feriados.` };
    }
    const affected = await withImpact(tx, before.id, async () => {
      await tx.workCalendar.update({ where: { id: before.id }, data });
    });
    await audit(tx, user, "UPDATE", "WorkCalendar", before.id, { name: before.name, weekendMask: before.weekendMask, isDefault: before.isDefault }, data);
    return { ok: true as const, id: before.id, message: `Calendario «${input.name}» guardado.${impactNote(affected)}` };
  });
}

export async function deleteCalendar(user: CurrentUser, calendarId: string): Promise<MasterResult> {
  return prisma.$transaction(async (tx) => {
    const cal = await tx.workCalendar.findUnique({ where: { id: calendarId }, include: { _count: { select: { quotes: true, holidays: true } } } });
    if (!cal) return { ok: false as const, error: "El calendario ya no existe." };
    if (cal.isDefault) return { ok: false as const, error: "No se puede eliminar el calendario predeterminado." };
    if (cal._count.quotes > 0) {
      return { ok: false as const, error: `No se puede eliminar: lo usan ${cal._count.quotes === 1 ? "1 cotización" : `${cal._count.quotes} cotizaciones`}.` };
    }
    await tx.workCalendar.delete({ where: { id: cal.id } });
    await audit(tx, user, "DELETE", "WorkCalendar", cal.id, { name: cal.name, weekendMask: cal.weekendMask, holidays: cal._count.holidays });
    return { ok: true as const, message: `Calendario «${cal.name}» eliminado.` };
  });
}

// --- Feriados -------------------------------------------------------------------------

export async function saveHoliday(user: CurrentUser, input: HolidayInput): Promise<MasterResult> {
  return prisma.$transaction(async (tx) => {
    const cal = await tx.workCalendar.findUnique({ where: { id: input.calendarId } });
    if (!cal) return { ok: false as const, error: "El calendario ya no existe." };
    const before = input.id ? await tx.holiday.findUnique({ where: { id: input.id } }) : null;
    if (input.id && (!before || before.calendarId !== cal.id)) return { ok: false as const, error: "El feriado ya no existe." };
    const same = await tx.holiday.findUnique({ where: { calendarId_date: { calendarId: cal.id, date: utc(input.date) } } });
    if (same && same.id !== before?.id) return { ok: false as const, error: `Ya hay un feriado el ${formatDay(input.date)}: ${same.name}.` };

    const data = { date: utc(input.date), name: input.name, isNational: input.isNational };
    let id = before?.id ?? "";
    const affected = await withImpact(tx, cal.id, async () => {
      id = before ? (await tx.holiday.update({ where: { id: before.id }, data })).id : (await tx.holiday.create({ data: { ...data, calendarId: cal.id } })).id;
    });
    await audit(
      tx,
      user,
      before ? "UPDATE" : "CREATE",
      "Holiday",
      id,
      before ? { date: day(before.date), name: before.name, isNational: before.isNational } : undefined,
      { calendar: cal.name, date: input.date, name: input.name, isNational: input.isNational },
    );
    const weekday = (utc(input.date).getUTCDay() + 6) % 7;
    const offDay = cal.weekendMask[weekday] === "1" ? " Cae en día no laborable, así que no cambia los días hábiles." : "";
    return { ok: true as const, id, message: `Feriado del ${formatDay(input.date)} ${before ? "guardado" : "agregado"}.${offDay}${impactNote(affected)}` };
  });
}

export async function deleteHoliday(user: CurrentUser, holidayId: string): Promise<MasterResult> {
  return prisma.$transaction(async (tx) => {
    const h = await tx.holiday.findUnique({ where: { id: holidayId }, include: { calendar: { select: { name: true } } } });
    if (!h) return { ok: false as const, error: "El feriado ya no existe." };
    const affected = await withImpact(tx, h.calendarId, async () => {
      await tx.holiday.delete({ where: { id: h.id } });
    });
    await audit(tx, user, "DELETE", "Holiday", h.id, { calendar: h.calendar.name, date: day(h.date), name: h.name, isNational: h.isNational });
    return { ok: true as const, message: `Feriado del ${formatDay(day(h.date))} eliminado.${impactNote(affected)}` };
  });
}

/** Agrega los feriados nacionales del año que falten (no toca los que ya existen). */
export async function loadNationalHolidays(user: CurrentUser, calendarId: string, year: number): Promise<MasterResult> {
  const list = peruNationalHolidays(year);
  return prisma.$transaction(async (tx) => {
    const cal = await tx.workCalendar.findUnique({ where: { id: calendarId } });
    if (!cal) return { ok: false as const, error: "El calendario ya no existe." };
    const existing = await tx.holiday.findMany({
      where: { calendarId, date: { gte: utc(`${year}-01-01`), lte: utc(`${year}-12-31`) } },
      select: { date: true },
    });
    const taken = new Set(existing.map((h) => day(h.date)));
    const missing = list.filter((h) => !taken.has(h.date));
    if (!missing.length) return { ok: true as const, changed: 0, message: `Los ${list.length} feriados nacionales ${year} ya estaban cargados.` };
    const affected = await withImpact(tx, calendarId, async () => {
      await tx.holiday.createMany({ data: missing.map((h) => ({ calendarId, date: utc(h.date), name: h.name, isNational: true })), skipDuplicates: true });
    });
    await audit(tx, user, "UPDATE", "WorkCalendar", calendarId, undefined, { calendar: cal.name, nationalHolidays: year, added: missing.map((h) => h.date) });
    const skipped = list.length - missing.length;
    return {
      ok: true as const,
      changed: missing.length,
      message: `${missing.length === 1 ? "1 feriado nacional" : `${missing.length} feriados nacionales`} ${year} agregados${
        skipped ? ` (${skipped} ya estaban)` : ""
      }.${impactNote(affected)}`,
    };
  });
}
