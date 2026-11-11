import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ClipboardPlus, FileSpreadsheet, TrendingDown, TrendingUp } from "lucide-react";
import { PageHeader, Section, StatCard, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { GanttChart } from "@/components/operations/gantt-chart";
import { SCurveChart } from "@/components/operations/s-curve-chart";
import { InitScheduleButton, RebaselineButton, ScheduleEditor } from "@/components/operations/schedule-tools";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WORK_ORDER_STATUS_LABEL } from "@/lib/labels";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadSchedulePage } from "@/server/operations/schedule.queries";
import { isWorkOrderClosed } from "@/lib/operations/work-order-status";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cronograma y Curva S" };

const DAY = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const ratio = (v: number | null) => (v == null ? "—" : v.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

function Variance({ label, value, good, bad, hint }: { label: string; value: number; good: string; bad: string; hint: string }) {
  const ok = value >= 0;
  const Icon = ok ? TrendingUp : TrendingDown;
  return (
    <StatCard
      label={label}
      tone={value === 0 ? "default" : ok ? "good" : "bad"}
      value={fmt.money(value)}
      hint={
        <span className="inline-flex items-center gap-1">
          <Icon className="size-3.5" aria-hidden /> {value === 0 ? "En lo previsto" : ok ? good : bad} · {hint}
        </span>
      }
    />
  );
}

export default async function SchedulePage({ params }: { params: Promise<{ workOrderId: string }> }) {
  const { workOrderId } = await params;
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "work_order", "VIEW")) notFound();
  const data = await loadSchedulePage(workOrderId, user, (r, a) => hasPermission(user, r, a));
  if (!data) notFound();
  const { workOrder: wo, current, evm, baselines } = data;
  const active = baselines[0] ?? null;
  const contractual = baselines.at(-1) ?? null;
  const slip = current && active ? days(active.end, current.end) : null;
  const ind = evm?.indicators;
  const critical = data.tasks.filter((t) => t.critical).length;

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 pb-10">
      <PageHeader
        back={{ href: `/operaciones/${wo.id}`, label: `Volver a la ${wo.number}` }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            Cronograma y Curva S · <span className="font-mono">{wo.number}</span>
            <Badge variant="outline">{WORK_ORDER_STATUS_LABEL[wo.status] ?? wo.status}</Badge>
          </span>
        }
        subtitle={[wo.title, wo.client, wo.quote, wo.resident && `Residente: ${wo.resident}`, wo.supervisor && `Supervisor: ${wo.supervisor}`].filter(Boolean).join(" · ")}
        actions={
          <>
            {data.scheduled && (
              <Button asChild size="sm" variant="outline">
                <a href={`/api/export/cronograma/${wo.id}`} download>
                  <FileSpreadsheet /> Exportar Gantt y Curva S (.xlsx)
                </a>
              </Button>
            )}
            {hasPermission(user, "daily_log", "CREATE") && !isWorkOrderClosed(wo.status) && (
              <Button asChild size="sm" variant="brand">
                <Link href={`/operaciones/partes/nuevo?ot=${wo.id}`}>
                  <ClipboardPlus /> Registrar parte diario
                </Link>
              </Button>
            )}
          </>
        }
      />

      {!data.scheduled ? (
        <div className="space-y-3 rounded-md border border-dashed p-6 text-sm">
          <p>Esta OT todavía no tiene cronograma. Al adjudicar una cotización se programa sola; para órdenes anteriores puede generarlo con los rendimientos del APU y el calendario laboral.</p>
          {data.can.init ? <InitScheduleButton workOrderId={wo.id} /> : <p className="text-muted-foreground">Solicite al residente o a la gerencia técnica que lo genere.</p>}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatCard label="Programación vigente" value={`${fmt.date(current!.start)} → ${fmt.date(current!.end)}`} className="col-span-2" hint={`${data.calendar.name ?? "Calendario predeterminado"} · ${data.tasks.length} partidas · ${critical} en ruta crítica`} />
            <StatCard
              label={active ? `Línea base v${active.version}` : "Línea base"}
              value={active ? fmt.date(active.end) : "—"}
              hint={active ? `${active.workingDays} días hábiles${contractual && contractual.version !== active.version ? ` · contractual v1: ${fmt.date(contractual.end)}` : " · contractual"}` : "Sin línea base"}
            />
            <StatCard
              label="Desvío de fin"
              tone={slip == null || slip === 0 ? "default" : slip > 0 ? "bad" : "good"}
              value={slip == null ? "—" : slip === 0 ? "0 d" : `${slip > 0 ? "+" : ""}${slip} d`}
              hint={slip == null ? "" : slip > 0 ? "Termina después de la línea base" : slip < 0 ? "Termina antes de la línea base" : "Igual a la línea base"}
            />
            <StatCard label="Avance planificado" value={ind ? fmt.pct(ind.plannedPct) : "—"} hint={`al ${fmt.date(data.today)}`} />
            <StatCard label="Avance real (EV)" value={ind ? fmt.pct(ind.earnedPct) : "—"} tone={ind && ind.earnedPct + 0.0001 < ind.plannedPct ? "warn" : "default"} hint="solo partes aprobados" />
          </div>

          <Section title="Diagrama de Gantt">
            {data.cpmError && (
              <p role="alert" className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-100">
                <AlertTriangle className="size-4" aria-hidden /> No se pudo calcular la ruta crítica: {data.cpmError}
              </p>
            )}
            <GanttChart tasks={data.tasks} calendar={data.calendar} today={data.today} />
          </Section>

          {evm && ind && (
            <Section title="Curva S · valor ganado">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                <StatCard label="BAC (presupuesto)" value={fmt.money(ind.bac)} hint={active ? `línea base v${active.version}` : "programación vigente"} />
                <Variance label="SV · variación de plazo" value={ind.sv} good="Adelantado" bad="Atrasado" hint="EV − PV" />
                <Variance label="CV · variación de costo" value={ind.cv} good="Bajo presupuesto" bad="Sobrecosto" hint="EV − AC" />
                <StatCard label="SPI" value={ratio(ind.spi)} tone={ind.spi == null ? "default" : ind.spi >= 1 ? "good" : ind.spi >= 0.9 ? "warn" : "bad"} hint="EV / PV · ≥ 1 en plazo" />
                <StatCard label="CPI" value={ratio(ind.cpi)} tone={ind.cpi == null ? "default" : ind.cpi >= 1 ? "good" : ind.cpi >= 0.9 ? "warn" : "bad"} hint="EV / AC · ≥ 1 en costo" />
                <StatCard
                  label="EAC (estimado al término)"
                  value={ind.eac == null ? "—" : fmt.money(ind.eac)}
                  tone={ind.vac == null ? "default" : ind.vac >= 0 ? "good" : "bad"}
                  hint={ind.vac == null ? "sin costo real aún" : `VAC ${fmt.money(ind.vac)} · BAC / CPI`}
                />
              </div>
              <SCurveChart evm={evm} cutoff={data.today} />
              <p className="text-xs text-muted-foreground">
                PV distribuye el costo de cada partida de la línea base en sus días hábiles. EV = metrado aprobado × costo unitario presupuestado (un parte cuenta al ser aprobado por el residente o la
                gerencia técnica). AC suma mano de obra y equipos de los partes aprobados, salidas de materiales del kardex y servicios recibidos.
              </p>
            </Section>
          )}

          {data.can.replan && (
            <details className="group rounded-md border bg-card">
              <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold uppercase tracking-wide text-brand-navy dark:text-brand-cyan">Reprogramar (cuadrillas y dependencias)</summary>
              <div className="border-t p-4">
                <ScheduleEditor workOrderId={wo.id} tasks={data.tasks} start={current!.start} />
              </div>
            </details>
          )}

          <Section title="Líneas base" actions={data.can.rebaseline ? <RebaselineButton workOrderId={wo.id} nextVersion={(active?.version ?? 0) + 1} /> : null}>
            <div className="overflow-auto rounded-md border">
              <table className="w-full min-w-[720px] text-sm">
                <thead className={TABLE_HEAD}>
                  <tr>
                    <th className={TH}>Versión</th>
                    <th className={TH}>Inicio</th>
                    <th className={TH}>Fin</th>
                    <th className={cn(TH, "text-right")}>Días háb.</th>
                    <th className={cn(TH, "text-right")}>Presupuesto</th>
                    <th className={TH}>Fijada</th>
                    <th className={TH}>Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {baselines.map((b, i) => (
                    <tr key={b.version} className="border-t">
                      <td className={TD}>
                        <span className="font-mono font-medium">v{b.version}</span>{" "}
                        {b.version === 1 && <Badge variant="outline">Contractual</Badge>} {i === 0 && <Badge variant="success">Vigente</Badge>}
                      </td>
                      <td className={TD}>{fmt.date(b.start)}</td>
                      <td className={TD}>{fmt.date(b.end)}</td>
                      <td className={cn(TD, "text-right font-mono tabular-nums")}>{b.workingDays}</td>
                      <td className={cn(TD, "text-right font-mono tabular-nums")}>{fmt.money(b.budgetCost)}</td>
                      <td className={cn(TD, "text-xs text-muted-foreground")}>
                        {fmt.dateTime(b.fixedAt)}
                        {b.fixedBy && ` · ${b.fixedBy}`}
                      </td>
                      <td className={cn(TD, "text-xs")}>{b.notes ?? "—"}</td>
                    </tr>
                  ))}
                  {baselines.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-muted-foreground">
                        Sin línea base.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">Las líneas base son inmutables (la base de datos rechaza cambios). Una ampliación de plazo se registra como una nueva versión con su motivo.</p>
          </Section>
        </>
      )}
    </div>
  );
}
