import { notFound } from "next/navigation";
import { CalendarWorkspace } from "@/components/masters/calendar-workspace";
import { MAX_HOLIDAY_YEAR, MIN_HOLIDAY_YEAR } from "@/lib/masters/holidays-pe";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadCalendarPage } from "@/server/masters/calendar.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Calendario laboral" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Año actual en Lima (la fecha del servidor puede estar en otra zona). */
const thisYear = () => Number(new Intl.DateTimeFormat("en-CA", { year: "numeric", timeZone: "America/Lima" }).format(new Date()));

export default async function CalendarioPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user || !(hasPermission(user, "resource", "VIEW") || hasPermission(user, "quote", "VIEW"))) notFound();
  const sp = await searchParams;
  const asked = Number(one(sp.anio));
  const year = Number.isInteger(asked) && asked >= MIN_HOLIDAY_YEAR && asked <= MAX_HOLIDAY_YEAR ? asked : thisYear();
  const data = await loadCalendarPage(user, one(sp.cal) || null, year);
  return <CalendarWorkspace data={data} currentYear={thisYear()} />;
}
