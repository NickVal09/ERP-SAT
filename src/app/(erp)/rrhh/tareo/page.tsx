import Link from "next/link";
import { ChevronLeft, ChevronRight, FileSpreadsheet } from "lucide-react";
import { NUM, PageHeader, Section, StatCard, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { AttendanceForm } from "@/components/hr/attendance-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { selectClass } from "@/components/masters/form-parts";
import { addDays, OVERTIME_25, OVERTIME_35, REST_DAY_FACTOR } from "@/lib/hr/tareo";
import { isoWeek } from "@/lib/export/tareo-xlsx";
import { todayInLima } from "@/lib/quotes/new-quote";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadActiveEmployeeOptions, loadTareo } from "@/server/hr/hr.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tareo semanal" };

const DAY_NAMES = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

export default async function TareoPage({ searchParams }: { searchParams: Promise<{ semana?: string; ot?: string }> }) {
  const sp = await searchParams;
  const user = (await getCurrentUser())!;
  const today = todayInLima();
  const date = sp.semana && /^\d{4}-\d{2}-\d{2}$/.test(sp.semana) ? sp.semana : today;
  const ot = sp.ot || null;
  const canEdit = hasPermission(user, "hr", "UPDATE");
  const [t, employees] = await Promise.all([loadTareo(date, ot), canEdit ? loadActiveEmployeeOptions() : Promise.resolve([])]);
  const { week } = t;
  const { year, week: wn } = isoWeek(week.start);
  const holidays = new Map(t.holidays.map((h) => [h.date, h.name]));
  const link = (d: string) => `/rrhh/tareo?semana=${d}${ot ? `&ot=${ot}` : ""}`;
  const xlsx = `/api/rrhh/tareo?semana=${week.start}${ot ? `&ot=${ot}` : ""}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tareo semanal"
        subtitle={`Semana ${year}-S${String(wn).padStart(2, "0")} · ${fmt.date(week.start)} al ${fmt.date(week.end)} · consolidado de partes diarios aprobados y registros manuales`}
        actions={
          hasPermission(user, "hr", "EXPORT") || hasPermission(user, "hr", "VIEW") ? (
            <Button asChild size="sm" variant="brand">
              <a href={xlsx}>
                <FileSpreadsheet /> Exportar Excel
              </a>
            </Button>
          ) : null
        }
      />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button asChild size="sm" variant="outline">
            <Link href={link(addDays(week.start, -7))} aria-label="Semana anterior">
              <ChevronLeft /> Anterior
            </Link>
          </Button>
          <Button asChild size="sm" variant="ghost">
            <Link href={link(today)}>Semana actual</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={link(addDays(week.start, 7))} aria-label="Semana siguiente">
              Siguiente <ChevronRight />
            </Link>
          </Button>
        </div>
        <form className="flex flex-wrap items-end gap-2" action="/rrhh/tareo">
          <label className="space-y-1 text-xs font-medium">
            Ir a la semana del
            <Input type="date" name="semana" defaultValue={week.start} className="h-8 w-40" />
          </label>
          <label className="space-y-1 text-xs font-medium">
            Orden de trabajo
            <select name="ot" defaultValue={ot ?? ""} className={cn(selectClass, "h-8 w-56")}>
              <option value="">Todas</option>
              {t.workOrders.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.number} · {w.title}
                </option>
              ))}
            </select>
          </label>
          <Button size="sm" variant="outline" type="submit">
            Ver
          </Button>
        </form>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <StatCard label="Personal" value={t.rows.length} />
        <StatCard label="HN" value={fmt.money(t.totals.normal)} />
        <StatCard label="H 25 %" value={fmt.money(t.totals.ot25)} />
        <StatCard label="H 35 %" value={fmt.money(t.totals.ot35)} />
        <StatCard label="Dom. / feriado" value={fmt.money(t.totals.holiday)} />
        <StatCard label="Importe estimado" value={`S/ ${fmt.money(t.totals.amount)}`} hint="a tarifa de planilla" />
      </div>

      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[1200px] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>Colaborador</th>
              <th className={TH}>Cargo</th>
              {week.days.map((d, i) => (
                <th key={d} className={cn(TH, "text-center", (i === 6 || holidays.has(d)) && "bg-amber-700")} title={holidays.get(d)}>
                  {DAY_NAMES[i]} {d.slice(8, 10)}
                </th>
              ))}
              <th className={cn(TH, "text-right")}>HN</th>
              <th className={cn(TH, "text-right")}>25 %</th>
              <th className={cn(TH, "text-right")}>35 %</th>
              <th className={cn(TH, "text-right")}>Dom./fer.</th>
              <th className={cn(TH, "text-right")}>Total</th>
              <th className={cn(TH, "text-right")}>Importe</th>
              <th className={TH}>OT</th>
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r) => (
              <tr key={r.id} className="border-t">
                <td className={TD}>
                  <Link className="hover:underline" href={`/rrhh/personal/${r.id}`}>
                    {r.name}
                  </Link>
                  <p className="font-mono text-xs text-muted-foreground">DNI {r.dni}</p>
                </td>
                <td className={cn(TD, "text-xs text-muted-foreground")}>{r.jobTitle}</td>
                {r.days.map((d, i) => (
                  <td key={d.date} className={cn("px-2 py-2 text-center font-mono text-xs tabular-nums", (i === 6 || holidays.has(d.date)) && "bg-amber-500/10", d.mark && "font-semibold text-destructive")}>
                    {d.hours > 0 ? d.hours : d.mark || "·"}
                  </td>
                ))}
                <td className={NUM}>{fmt.money(r.normal)}</td>
                <td className={NUM}>{fmt.money(r.ot25)}</td>
                <td className={NUM}>{fmt.money(r.ot35)}</td>
                <td className={NUM}>{fmt.money(r.holiday)}</td>
                <td className={cn(NUM, "font-semibold")}>{fmt.money(r.total)}</td>
                <td className={NUM}>{fmt.money(r.amount)}</td>
                <td className={cn(TD, "font-mono text-xs")}>{r.workOrders.join(", ") || "—"}</td>
              </tr>
            ))}
            {t.rows.length === 0 && (
              <tr>
                <td colSpan={16} className="p-8 text-center text-muted-foreground">
                  Sin asistencia en la semana. Se llena sola al aprobar los partes diarios con cuadrilla nominal.
                </td>
              </tr>
            )}
          </tbody>
          {t.rows.length > 0 && (
            <tfoot>
              <tr className="border-t bg-muted/40 font-medium">
                <td className={TD} colSpan={9}>
                  Totales
                </td>
                <td className={NUM}>{fmt.money(t.totals.normal)}</td>
                <td className={NUM}>{fmt.money(t.totals.ot25)}</td>
                <td className={NUM}>{fmt.money(t.totals.ot35)}</td>
                <td className={NUM}>{fmt.money(t.totals.holiday)}</td>
                <td className={NUM}>{fmt.money(t.totals.total)}</td>
                <td className={NUM}>{fmt.money(t.totals.amount)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Importe = tarifa h × (HN + {OVERTIME_25} × H25 + {OVERTIME_35} × H35 + {REST_DAY_FACTOR} × Dom./fer.). Marcas: F falta · DM descanso médico · V vacaciones · P permiso. Columnas en ámbar: domingo o feriado
        {t.holidays.length ? ` (${t.holidays.map((h) => `${fmt.date(h.date)} ${h.name}`).join(", ")})` : ""}.
      </p>

      {canEdit && (
        <Section title="Registro manual de asistencia">
          <AttendanceForm employees={employees} workOrders={t.workOrders} defaultDate={today >= week.start && today <= week.end ? today : week.start} />
        </Section>
      )}
    </div>
  );
}
