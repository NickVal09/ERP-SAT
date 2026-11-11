import "server-only";
import { prisma } from "@/server/db";
import { hasPermission, type CurrentUser } from "@/server/auth/rbac";
import { peruNationalHolidays } from "@/lib/masters/holidays-pe";

const day = (d: Date) => d.toISOString().slice(0, 10);

export type CalendarPageData = Awaited<ReturnType<typeof loadCalendarPage>>;

/** Calendarios, feriados del año elegido y cotizaciones que usan el calendario. */
export async function loadCalendarPage(user: CurrentUser, calendarId: string | null, year: number) {
  const calendars = await prisma.workCalendar.findMany({
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    include: { _count: { select: { holidays: true, quotes: true } } },
  });
  const selected = calendars.find((c) => c.id === calendarId) ?? calendars.find((c) => c.isDefault) ?? calendars[0] ?? null;

  const [allDates, holidays, quotes] = selected
    ? await Promise.all([
        prisma.holiday.findMany({ where: { calendarId: selected.id }, select: { date: true } }),
        prisma.holiday.findMany({
          where: { calendarId: selected.id, date: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31)) } },
          orderBy: { date: "asc" },
        }),
        prisma.projectQuote.findMany({
          where: { calendarId: selected.id },
          orderBy: [{ code: "desc" }, { revisionNumber: "desc" }],
          select: { id: true, code: true, revision: true, status: true, isLocked: true, startDate: true, endDate: true, frozenCalendar: true },
          take: 100,
        }),
      ])
    : [[], [], []];

  const taken = new Set(holidays.map((h) => day(h.date)));
  const national = peruNationalHolidays(year);

  return {
    calendars: calendars.map((c) => ({
      id: c.id,
      name: c.name,
      weekendMask: c.weekendMask,
      isDefault: c.isDefault,
      holidays: c._count.holidays,
      quotes: c._count.quotes,
    })),
    selectedId: selected?.id ?? null,
    year,
    /** Años con feriados cargados (para navegar) */
    years: [...new Set(allDates.map((h) => h.date.getUTCFullYear()))].sort((a, b) => a - b),
    holidays: holidays.map((h) => ({ id: h.id, date: day(h.date), name: h.name, isNational: h.isNational })),
    nationalMissing: national.filter((h) => !taken.has(h.date)).length,
    nationalTotal: national.length,
    quotes: quotes.map((q) => ({
      id: q.id,
      code: q.code,
      revision: q.revision,
      status: q.status,
      isLocked: q.isLocked,
      frozen: q.frozenCalendar != null,
      startDate: q.startDate ? day(q.startDate) : null,
      endDate: q.endDate ? day(q.endDate) : null,
    })),
    canEdit: hasPermission(user, "settings", "UPDATE"),
  };
}
