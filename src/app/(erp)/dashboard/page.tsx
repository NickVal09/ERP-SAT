import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, History, ShieldCheck, TrendingDown } from "lucide-react";
import { PipelineBoard } from "@/components/dashboard/pipeline-board";
import { PageHeader, Section, StatCard } from "@/components/erp/page-parts";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadDashboard } from "@/server/dashboard.queries";
import { workOrderScope } from "@/lib/operations/scope";
import { todayInLima } from "@/lib/quotes/new-quote";
import { ssomaDashboardCard } from "@/server/ssoma/ssoma.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) notFound();
  const { pipeline, stock, cost, activity } = await loadDashboard((r, a) => hasPermission(user, r, a), workOrderScope(user));
  const ssoma = hasPermission(user, "ssoma", "VIEW") ? await ssomaDashboardCard(user, todayInLima()) : null;
  const nothing = !pipeline && !stock && !cost && !ssoma && activity.length === 0;

  return (
    <div className="mx-auto max-w-[96rem] space-y-6 pb-10">
      <PageHeader
        title="Dashboard"
        subtitle={`Bienvenido${user.name ? `, ${user.name}` : ""}. Seguimiento de cotizaciones, ejecución y alertas.`}
      />

      {/* Indicadores */}
      {(pipeline || stock || cost) && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {pipeline && (
            <>
              <StatCard label="En cotización" value={fmt.currency(pipeline.kpis.quoting.amount)} hint={`${pipeline.kpis.quoting.count} propuesta(s) sin adjudicar`} />
              <StatCard
                label="Adjudicado"
                value={fmt.currency(pipeline.kpis.awarded.amount)}
                hint={`${pipeline.kpis.awarded.count} proyecto(s) · ${pipeline.kpis.awarded.toStart} por iniciar`}
                tone="good"
              />
              <StatCard label="En ejecución" value={fmt.currency(pipeline.kpis.running.amount)} hint={`${pipeline.kpis.running.count} proyecto(s)`} />
              <StatCard
                label="Por facturar"
                value={fmt.currency(pipeline.kpis.toInvoice.amount)}
                hint={`${pipeline.kpis.toInvoice.count} OT concluida(s) sin factura`}
                tone={pipeline.kpis.toInvoice.count ? "warn" : "default"}
              />
            </>
          )}
          {stock && (
            <StatCard label="Bajo stock mínimo" value={stock.count} hint="Materiales con disponible menor al mínimo" tone={stock.count ? "bad" : "good"} />
          )}
          {cost && <StatCard label="OT con CPI < 1" value={cost.overrunCount} hint={`de ${cost.open} OT abiertas o concluidas`} tone={cost.overrunCount ? "bad" : "good"} />}
        </div>
      )}

      {/* Seguridad (SSOMA) */}
      {ssoma && (
        <Section
          title={
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="size-4" aria-hidden /> Seguridad (SSOMA) hoy
            </span>
          }
          actions={
            <Link href="/ssoma" className="text-xs text-brand-blue hover:underline">
              Ir al panel SSOMA →
            </Link>
          }
        >
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatCard
              label="Charlas de 5 min"
              value={`${ssoma.kpi.talksToday}/${ssoma.kpi.openWorkOrders}`}
              hint={ssoma.execNoTalk.length ? `Sin charla: ${ssoma.execNoTalk.join(", ")}` : "OT con charla registrada"}
              tone={ssoma.execNoTalk.length ? "warn" : "good"}
            />
            <StatCard label="PETAR por firmar" value={ssoma.kpi.permitsDraft} hint={`${ssoma.kpi.permitsAuthorized} autorizado(s) hoy`} tone={ssoma.kpi.permitsDraft ? "warn" : "default"} />
            <StatCard label="ATS de hoy" value={ssoma.kpi.atsToday} />
            <StatCard
              label="Equipos sin cinta del mes"
              value={ssoma.kpi.equipmentPending}
              hint={
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block size-3 rounded-sm border" style={{ backgroundColor: ssoma.color.hex }} aria-hidden /> Cinta {ssoma.color.name.toLowerCase()}
                </span>
              }
              tone={ssoma.kpi.equipmentPending ? "warn" : "good"}
            />
            <StatCard label="Equipos no aptos" value={ssoma.kpi.inspectionsNoApto} hint={`${ssoma.kpi.equipmentInMaintenance} en mantenimiento`} tone={ssoma.kpi.inspectionsNoApto ? "bad" : "good"} />
            <StatCard label="Personal no habilitado" value={ssoma.kpi.workersUnfit} hint={`${ssoma.kpi.workersExpiring} por vencer (SCTR / EMO)`} tone={ssoma.kpi.workersUnfit ? "bad" : "good"} />
          </div>
        </Section>
      )}

      {/* Kanban */}
      {pipeline && (
        <Section
          title="Proyectos por etapa"
          actions={
            <span className="text-xs text-muted-foreground">
              {pipeline.lost.count > 0 && `${pipeline.lost.count} no adjudicada(s) (${fmt.currency(pipeline.lost.amount)}) · `}Montos con IGV; los de dólares, en soles al tipo de cambio de cada cotización.
            </span>
          }
        >
          <PipelineBoard columns={pipeline.columns} />
        </Section>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Alertas */}
        {(stock || cost) && (
          <div className="space-y-6 lg:col-span-1">
            {cost && (
              <Section title="OT con sobrecosto">
                <ul className="divide-y rounded-md border bg-card text-sm">
                  {cost.overrun.map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <Link href={`/operaciones/${o.id}`} className="inline-flex items-center gap-1.5 font-mono hover:underline">
                        <TrendingDown className="size-4 text-destructive" aria-hidden /> {o.number}
                      </Link>
                      <span className="text-right text-xs text-muted-foreground">
                        CPI <span className="font-mono font-semibold text-destructive">{o.cpi?.toFixed(2)}</span> · avance {fmt.pct(o.physicalProgress)}
                      </span>
                    </li>
                  ))}
                  {cost.overrun.length === 0 && <li className="px-3 py-4 text-center text-xs text-muted-foreground">Ninguna OT supera su valor ganado.</li>}
                </ul>
              </Section>
            )}
            {stock && (
              <Section
                title="Stock bajo mínimo"
                actions={
                  <Link href="/almacen" className="text-xs text-brand-blue hover:underline">
                    Ver almacén
                  </Link>
                }
              >
                <ul className="divide-y rounded-md border bg-card text-sm">
                  {stock.items.map((m) => (
                    <li key={m.resourceId} className="flex items-start justify-between gap-2 px-3 py-2">
                      <Link href={`/almacen/kardex/${m.resourceId}`} className="min-w-0 hover:underline">
                        <span className="inline-flex items-start gap-1.5">
                          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                          <span className="min-w-0">
                            <span className="font-mono text-xs text-muted-foreground">{m.code}</span> {m.name}
                          </span>
                        </span>
                      </Link>
                      <span className="shrink-0 text-right font-mono text-xs tabular-nums">
                        <span className={cn(m.available <= 0 && "text-destructive")}>{fmt.qty(m.available)}</span>
                        <span className="text-muted-foreground">
                          {" "}
                          / mín {fmt.qty(m.minStock)} {m.unit}
                        </span>
                      </span>
                    </li>
                  ))}
                  {stock.items.length === 0 && <li className="px-3 py-4 text-center text-xs text-muted-foreground">Todos los materiales están sobre su stock mínimo.</li>}
                  {stock.count > stock.items.length && <li className="px-3 py-2 text-center text-xs text-muted-foreground">y {stock.count - stock.items.length} más</li>}
                </ul>
              </Section>
            )}
          </div>
        )}

        {/* Actividad */}
        {activity.length > 0 && (
          <Section
            title={
              <span className="inline-flex items-center gap-1.5">
                <History className="size-4" aria-hidden /> Actividad reciente
              </span>
            }
            className={stock || cost ? "lg:col-span-2" : "lg:col-span-3"}
          >
            <ol className="relative space-y-3 border-l pl-4">
              {activity.map((a) => (
                <li key={a.id} className="relative text-sm">
                  <span className="absolute -left-[21px] top-1.5 size-2.5 rounded-full border-2 border-background bg-brand-blue" aria-hidden />
                  <p>
                    {a.href ? (
                      <Link href={a.href} className="font-mono font-medium hover:underline">
                        {a.subject}
                      </Link>
                    ) : (
                      <span className="font-mono font-medium">{a.subject}</span>
                    )}{" "}
                    · {a.text}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {fmt.dateTime(a.at)}
                    {a.user && ` · ${a.user}`}
                  </p>
                </li>
              ))}
            </ol>
          </Section>
        )}
      </div>

      {nothing && <p className="rounded-md border p-8 text-center text-sm text-muted-foreground">Su rol no tiene módulos con indicadores. Use el menú para ir a su área de trabajo.</p>}
    </div>
  );
}
