import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyRow, NUM, PageHeader, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { FitnessBadge } from "@/components/hr/crew-panel";
import { EmployeeForm } from "@/components/hr/employee-form";
import { TrainingList } from "@/components/hr/training-list";
import { Badge } from "@/components/ui/badge";
import { ATTENDANCE_STATUS_LABEL, WORK_ORDER_STATUS_LABEL } from "@/lib/labels";
import { todayInLima } from "@/lib/quotes/new-quote";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadEmployee, loadEmployeeForm } from "@/server/hr/hr.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ficha del colaborador" };

export default async function EmployeePage({ params }: { params: Promise<{ employeeId: string }> }) {
  const { employeeId } = await params;
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "hr", "VIEW")) notFound();
  const today = todayInLima();
  const [e, form] = await Promise.all([loadEmployee(employeeId, today), loadEmployeeForm()]);
  if (!e) notFound();
  const canEdit = hasPermission(user, "hr", "UPDATE");

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/rrhh/personal", label: "Personal" }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {e.name}
            {!e.form.isActive && <Badge variant="secondary">Cesado{e.form.terminationDate ? ` el ${fmt.date(e.form.terminationDate)}` : ""}</Badge>}
            {e.form.isActive && e.form.terminationDate && <Badge variant="warning">Cese programado {fmt.date(e.form.terminationDate)}</Badge>}
          </span>
        }
        subtitle={`DNI ${e.form.dni} · ${e.jobTitle}${e.user ? ` · Usuario ERP: ${e.user}` : ""}`}
        actions={<FitnessBadge fitness={e.fitness} />}
      />

      <Section title="Datos y habilitaciones">
        <EmployeeForm initial={e.form} jobTitles={form.jobTitles} today={today} canEdit={canEdit} />
      </Section>

      {e.payroll && (
        <Section title="Costo hora-hombre según planilla">
          <div className="space-y-2 rounded-md border bg-card p-4 text-sm">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-xs text-muted-foreground">Remuneración (sueldo + AF)</p>
                <p className="font-mono font-semibold tabular-nums">S/ {fmt.money(e.payroll.remuneration)}</p>
                {e.payroll.familyAllowance > 0 && <p className="text-xs text-muted-foreground">incluye AF S/ {fmt.money(e.payroll.familyAllowance)}</p>}
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Tarifa de planilla (tareo)</p>
                <p className="font-mono font-semibold tabular-nums">
                  S/ {e.payroll.wageHourly.toFixed(2)}/h · S/ {e.payroll.wageDaily.toFixed(2)}/día
                </p>
                <p className="text-xs text-muted-foreground">(sueldo + AF) ÷ 30 ÷ 8 · registrada: S/ {e.payroll.tareo.hourly.toFixed(2)}/h</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Costo empresa (con cargas y beneficios)</p>
                <p className="font-mono font-semibold tabular-nums">
                  S/ {e.payroll.hourlyCost.toFixed(2)}/h · S/ {e.payroll.dailyCost.toFixed(2)}/día
                </p>
                <p className="text-xs text-muted-foreground">
                  S/ {fmt.money(e.payroll.monthlyCost)}/mes · factor {e.payroll.loadFactor.toFixed(2)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Tarifa APU del cargo</p>
                {e.payroll.apu ? (
                  <>
                    <p className="font-mono font-semibold tabular-nums">S/ {e.payroll.apu.hourly.toFixed(2)}/h</p>
                    <p className={cn("text-xs", Math.abs(e.payroll.hourlyCost - e.payroll.apu.hourly) / (e.payroll.apu.hourly || 1) >= 0.05 ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>
                      {e.payroll.apu.code} · {e.payroll.apu.name} · diferencia {e.payroll.hourlyCost - e.payroll.apu.hourly >= 0 ? "+" : ""}
                      {(e.payroll.hourlyCost - e.payroll.apu.hourly).toFixed(2)} S/h
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">El cargo no está vinculado a una tarifa de mano de obra (RR. HH. › Cargos).</p>
                )}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">{e.payroll.formula} Es referencial: la tarifa APU no cambia sola; si difiere de la planilla real, actualícela en Maestros › Recursos.</p>
          </div>
        </Section>
      )}

      <Section title="Capacitaciones">
        <TrainingList employeeId={employeeId} trainings={e.trainings} today={today} canEdit={canEdit} />
      </Section>

      <Section title="Asignaciones a órdenes de trabajo">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[640px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>OT</th>
                <th className={TH}>Estado OT</th>
                <th className={TH}>Periodo</th>
                <th className={cn(TH, "text-right")}>HH previstas</th>
                <th className={TH}>Asignación</th>
              </tr>
            </thead>
            <tbody>
              {e.assignments.map((a) => (
                <tr key={a.id} className="border-t">
                  <td className={TD}>
                    <Link className="font-mono font-medium hover:underline" href={`/operaciones/${a.workOrder.id}`}>
                      {a.workOrder.number}
                    </Link>
                    <p className="text-xs text-muted-foreground">{a.workOrder.title}</p>
                  </td>
                  <td className={TD}>
                    <Badge variant="outline">{WORK_ORDER_STATUS_LABEL[a.workOrder.status] ?? a.workOrder.status}</Badge>
                  </td>
                  <td className={cn(TD, "whitespace-nowrap")}>
                    {fmt.date(a.start)} → {a.end ? fmt.date(a.end) : "—"}
                  </td>
                  <td className={NUM}>{fmt.money(a.plannedHours)}</td>
                  <td className={TD}>{a.released ? <Badge variant="secondary">Liberado</Badge> : <Badge variant="success">Vigente</Badge>}</td>
                </tr>
              ))}
              {e.assignments.length === 0 && <EmptyRow colSpan={5}>Sin asignaciones. Se asigna desde el panel de la OT (Equipo y cuadrilla).</EmptyRow>}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Asistencia de los últimos 45 días">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[720px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Fecha</th>
                <th className={TH}>Estado</th>
                <th className={TH}>OT</th>
                <th className={cn(TH, "text-right")}>HN</th>
                <th className={cn(TH, "text-right")}>25 %</th>
                <th className={cn(TH, "text-right")}>35 %</th>
                <th className={cn(TH, "text-right")}>Dom./fer.</th>
                <th className={TH}>Origen</th>
              </tr>
            </thead>
            <tbody>
              {e.attendance.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className={cn(TD, "whitespace-nowrap")}>{fmt.date(r.date)}</td>
                  <td className={TD}>{ATTENDANCE_STATUS_LABEL[r.status] ?? r.status}</td>
                  <td className={cn(TD, "font-mono text-xs")}>{r.workOrder ?? "—"}</td>
                  <td className={NUM}>{fmt.money(r.detail.normal)}</td>
                  <td className={NUM}>{fmt.money(r.detail.ot25)}</td>
                  <td className={NUM}>{fmt.money(r.detail.ot35)}</td>
                  <td className={NUM}>{fmt.money(r.detail.holiday)}</td>
                  <td className={cn(TD, "text-xs")}>
                    {r.dailyLog ? (
                      <Link className="font-mono text-brand-blue hover:underline" href={`/operaciones/partes/${r.dailyLog.id}`}>
                        {r.dailyLog.number}
                      </Link>
                    ) : (
                      "Manual"
                    )}
                  </td>
                </tr>
              ))}
              {e.attendance.length === 0 && <EmptyRow colSpan={8}>Sin asistencia registrada en el periodo.</EmptyRow>}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
