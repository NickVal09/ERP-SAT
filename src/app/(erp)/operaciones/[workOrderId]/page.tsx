import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarRange, Camera, ClipboardPlus, FileSpreadsheet, PackageOpen, ScrollText } from "lucide-react";
import { EmptyRow, NUM, PageHeader, ProgressBar, Section, StatCard, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { DailyLogRowActions } from "@/components/operations/daily-log-row-actions";
import { TeamAssign } from "@/components/operations/team-assign";
import { WorkOrderActions } from "@/components/operations/work-order-actions";
import { CrewPanel } from "@/components/hr/crew-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/tooltip";
import { DAILY_LOG_STATUS_LABEL, PO_STATUS_LABEL, REQUISITION_STATUS_LABEL, WORK_ORDER_STATUS_LABEL } from "@/lib/labels";
import { DAILY_LOG_STATUS_HELP, invoicedHelp, TO_INVOICE_HELP, WORK_ORDER_STATUS_HELP } from "@/lib/ui/help-texts";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadCrewPlan } from "@/server/hr/hr.queries";
import { loadWorkOrderPanel } from "@/server/operations/operations.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Orden de trabajo" };

const ratio = (x: number | null) => (x == null ? "—" : x.toFixed(2));
const dateRange = (a: string | null, b: string | null) => `${a ? fmt.date(a) : "—"} → ${b ? fmt.date(b) : "—"}`;

export default async function WorkOrderPanelPage({ params }: { params: Promise<{ workOrderId: string }> }) {
  const { workOrderId } = await params;
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "work_order", "VIEW")) notFound();
  const data = await loadWorkOrderPanel(workOrderId, user, (r, a) => hasPermission(user, r, a));
  if (!data) notFound();
  const { workOrder: wo, quote, indicators: k, tasks, materials, requisitions, purchaseOrders, logs, can } = data;
  const b = k.breakdown;
  const breakdownTotal = b.labor + b.equipment + b.materials + b.services;
  const pendingMaterials = materials.filter((m) => m.pending > 0).length;
  const toApprove = logs.filter((l) => l.status === "ENVIADO").length;
  const crewPlan = can.viewHr || can.assignCrew ? await loadCrewPlan(wo.id, data.today) : null;
  const sched = data.schedule;
  const slip = sched.end && sched.baseline ? Math.round((Date.parse(sched.end) - Date.parse(sched.baseline.end)) / 86_400_000) : null;

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-10">
      <PageHeader
        back={{ href: "/operaciones", label: "Operaciones" }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{wo.number}</span>
            <Hint help={WORK_ORDER_STATUS_HELP[wo.status]} side="bottom">
              <Badge variant={wo.status === "EN_EJECUCION" ? "warning" : wo.status === "TERMINADA" || wo.status === "FACTURADA" ? "success" : "outline"}>{WORK_ORDER_STATUS_LABEL[wo.status] ?? wo.status}</Badge>
            </Hint>
            {wo.invoiceRef ? (
              <Hint help={invoicedHelp(wo.invoiceRef, wo.invoicedAt)} side="bottom">
                <Badge variant="outline" className="font-mono">
                  {wo.invoiceRef}
                </Badge>
              </Hint>
            ) : (
              (wo.status === "TERMINADA" || wo.status === "CERRADA") && (
                <Hint help={TO_INVOICE_HELP} side="bottom">
                  <Badge variant="warning">Por facturar</Badge>
                </Hint>
              )
            )}
          </span>
        }
        subtitle={
          <>
            {wo.title}
            {quote && (
              <>
                {" · "}
                <Link className="font-mono hover:underline" href={`/cotizaciones/${quote.id}/presupuesto`}>
                  {quote.code} Rev {quote.revision}
                </Link>
                {" · "}
                {quote.client}
              </>
            )}
          </>
        }
        actions={
          <WorkOrderActions
            workOrderId={wo.id}
            number={wo.number}
            status={wo.status}
            today={data.today}
            actualEnd={wo.actualEnd}
            invoiceRef={wo.invoiceRef}
            invoicedAt={wo.invoicedAt}
            pendingLogs={toApprove}
            can={{ start: can.start, conclude: can.conclude, close: can.close, invoice: can.invoice }}
          />
        }
      >
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">Plazo planificado</dt>
            <dd>{dateRange(wo.plannedStart, wo.plannedEnd)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Ejecución real</dt>
            <dd>{dateRange(wo.actualStart, wo.actualEnd)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Lugar · residente · supervisor</dt>
            <dd>
              {wo.location ?? "—"} · {wo.resident ?? "sin residente"} · {wo.supervisor ?? "sin supervisor"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Factura</dt>
            <dd>{wo.invoiceRef ? `${wo.invoiceRef}${wo.invoicedAt ? ` · ${fmt.date(wo.invoicedAt)}` : ""}` : "—"}</dd>
          </div>
        </dl>
        <p className="text-xs text-muted-foreground">
          Montos en soles (S/).
          {quote?.exchangeRate != null && ` Presupuesto de la cotización en US$ convertido al tipo de cambio ${quote.exchangeRate}.`}
          {quote?.currency === "USD" && quote.exchangeRate === null && (
            <span className="text-amber-700 dark:text-amber-300"> La cotización está en US$ sin tipo de cambio: el presupuesto quedó en dólares y los indicadores de costo no son comparables.</span>
          )}
        </p>
      </PageHeader>

      {/* Indicadores */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-lg border bg-card p-3 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Avance físico</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums">{fmt.pct(k.physicalProgress)}</p>
          <div className="mt-1.5">
            <ProgressBar value={k.physicalProgress} label="Avance físico" />
          </div>
        </div>
        <StatCard label="Valor ganado" value={fmt.money(k.earnedValue)} hint={`de ${fmt.money(k.plannedCost)} presupuestado`} />
        <StatCard label="Costo real" value={fmt.money(k.actualCost)} hint={k.unassignedCost ? `${fmt.money(k.unassignedCost)} sin partida` : "todo imputado a partidas"} />
        <StatCard label="CPI" value={ratio(k.cpi)} tone={k.cpi == null ? "default" : k.cpi >= 1 ? "good" : "bad"} hint="Valor ganado / costo real" />
        <StatCard
          label="Desviación de costo"
          value={fmt.money(k.costVariance)}
          tone={k.costVariance < 0 ? "bad" : k.costVariance > 0 ? "good" : "default"}
          hint={k.costVariance < 0 ? "Sobrecosto" : "Ahorro o en línea"}
        />
        <StatCard label="HH reales" value={fmt.money(k.actualHours)} hint={`Req. HH presupuestadas: ${fmt.money(k.plannedHours)}`} tone={k.actualHours > k.plannedHours && k.plannedHours > 0 ? "bad" : "default"} />
        <StatCard label="HH ganadas" value={fmt.money(k.earnedHours)} hint="HH presupuestadas del avance logrado" />
        <StatCard
          label="Rendimiento HH"
          value={ratio(k.hoursPerformance)}
          tone={k.hoursPerformance == null ? "default" : k.hoursPerformance >= 1 ? "good" : "bad"}
          hint="HH ganadas / HH reales"
        />
        <div className="col-span-2 rounded-lg border bg-card p-3 shadow-sm md:col-span-3 lg:col-span-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Costo real por tipo</p>
          <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-0.5 text-sm">
            {(
              [
                ["Mano de obra", b.labor],
                ["Equipos", b.equipment],
                ["Materiales", b.materials],
                ["Servicios / subcontratos", b.services],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-mono tabular-nums">
                  {fmt.money(value)}
                  <span className="ml-1 text-xs text-muted-foreground">{breakdownTotal ? fmt.pct(value / breakdownTotal) : ""}</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {/* Cronograma */}
      <Section
        title="Cronograma y línea base"
        actions={
          <>
            {sched.start && (
              <Button asChild size="sm" variant="outline">
                <a href={`/api/export/cronograma/${wo.id}`} download>
                  <FileSpreadsheet /> Exportar Gantt y Curva S (.xlsx)
                </a>
              </Button>
            )}
            <Button asChild size="sm" variant="brand">
              <Link href={`/operaciones/cronograma/${wo.id}`}>
                <CalendarRange /> Gantt y Curva S
              </Link>
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard label="Programación vigente" value={sched.start ? `${fmt.date(sched.start)} → ${fmt.date(sched.end!)}` : "Sin cronograma"} className="col-span-2" />
          <StatCard
            label={sched.baseline ? `Línea base v${sched.baseline.version}` : "Línea base"}
            value={sched.baseline ? fmt.date(sched.baseline.end) : "—"}
            hint={sched.baseline ? `${sched.baseline.workingDays} días hábiles` : "Se fija al adjudicar"}
          />
          <StatCard
            label="Desvío de fin"
            value={slip == null ? "—" : `${slip > 0 ? "+" : ""}${slip} d`}
            tone={slip == null || slip === 0 ? "default" : slip > 0 ? "bad" : "good"}
            hint={slip == null ? "" : slip > 0 ? "Después de la línea base" : slip < 0 ? "Antes de la línea base" : "Según línea base"}
          />
        </div>
      </Section>

      {/* Equipo y cuadrilla */}
      {(can.editTeam || can.viewHr || data.crew.length > 0) && (
        <Section title={`Equipo y cuadrilla${data.crew.length ? ` · ${data.crew.length} asignado(s)` : ""}`}>
          {can.editTeam && <TeamAssign workOrderId={wo.id} team={data.team} residentId={wo.residentId} supervisorId={wo.supervisorId} />}
          <CrewPanel workOrderId={wo.id} crew={data.crew} plan={crewPlan} canAssign={can.assignCrew} today={data.today} plannedStart={wo.plannedStart} />
        </Section>
      )}

      {/* Partidas */}
      <Section title="Avance por partida (APU)">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[1100px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Código</th>
                <th className={TH}>Descripción</th>
                <th className={TH}>Und</th>
                <th className={cn(TH, "text-right")}>Metrado presup.</th>
                <th className={cn(TH, "text-right")}>Ejecutado</th>
                <th className={cn(TH, "w-36")}>Avance</th>
                <th className={cn(TH, "text-right")}>HH presup.</th>
                <th className={cn(TH, "text-right")}>HH reales</th>
                <th className={cn(TH, "text-right")}>Costo presup.</th>
                <th className={cn(TH, "text-right")}>Costo real</th>
                <th className={cn(TH, "text-right")}>Valor ganado</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((t) => {
                const costOver = t.actualCost > t.earnedValue && t.actualCost > 0;
                const hoursOver = t.actualHours > t.earnedHours && t.actualHours > 0;
                return (
                  <tr key={t.wbsItemId} className="border-t">
                    <td className={cn(TD, "whitespace-nowrap font-mono text-xs")}>{t.code}</td>
                    <td className={TD}>
                      {t.description}
                      <span className="ml-1 inline-flex flex-wrap gap-1">
                        {t.overrun && <Badge variant="warning">Metrado excedido</Badge>}
                        {costOver && <Badge variant="destructive">Sobrecosto</Badge>}
                      </span>
                    </td>
                    <td className={cn(TD, "text-muted-foreground")}>{t.unit}</td>
                    <td className={NUM}>{fmt.qty(t.plannedQty)}</td>
                    <td className={NUM}>{fmt.qty(t.executedQty)}</td>
                    <td className={TD}>
                      <div className="flex items-center gap-2">
                        <ProgressBar value={t.progress} tone={t.overrun ? "warn" : "default"} label={`Avance de ${t.code}`} />
                        <span className="w-12 text-right font-mono text-xs tabular-nums">{fmt.pct(t.progress)}</span>
                      </div>
                    </td>
                    <td className={NUM}>{fmt.money(t.plannedHours)}</td>
                    <td className={cn(NUM, hoursOver && "text-destructive")}>{fmt.money(t.actualHours)}</td>
                    <td className={NUM}>{fmt.money(t.plannedCost)}</td>
                    <td className={cn(NUM, costOver && "text-destructive")}>{fmt.money(t.actualCost)}</td>
                    <td className={NUM}>{fmt.money(t.earnedValue)}</td>
                  </tr>
                );
              })}
              {tasks.length === 0 && <EmptyRow colSpan={11}>La orden de trabajo no tiene partidas.</EmptyRow>}
            </tbody>
            {tasks.length > 0 && (
              <tfoot>
                <tr className="border-t bg-muted/40 font-medium">
                  <td className={TD} colSpan={6}>
                    Total partidas{k.unassignedCost || k.unassignedHours ? " (sin incluir lo no imputado a una partida)" : ""}
                  </td>
                  <td className={NUM}>{fmt.money(k.plannedHours)}</td>
                  <td className={NUM}>{fmt.money(k.actualHours - k.unassignedHours)}</td>
                  <td className={NUM}>{fmt.money(k.plannedCost)}</td>
                  <td className={NUM}>{fmt.money(k.actualCost - k.unassignedCost)}</td>
                  <td className={NUM}>{fmt.money(k.earnedValue)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          Valor ganado = metrado ejecutado (hasta el presupuestado) × costo unitario del APU. Sobrecosto: costo real de la partida mayor que su valor ganado.
        </p>
      </Section>

      {/* Materiales */}
      <Section
        title="Materiales (Req. Mat)"
        actions={
          can.dispatch && pendingMaterials > 0 ? (
            <Button asChild size="sm" variant="brand">
              <Link href={`/almacen/despachos?ot=${wo.id}`}>
                <PackageOpen /> Despachar a obra
              </Link>
            </Button>
          ) : undefined
        }
      >
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[860px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Material</th>
                <th className={TH}>Und</th>
                <th className={cn(TH, "text-right")}>Requerido</th>
                <th className={cn(TH, "text-right")}>Reservado</th>
                <th className={cn(TH, "text-right")}>Entregado</th>
                <th className={cn(TH, "text-right")}>Pendiente</th>
                <th className={cn(TH, "text-right")}>Costo cargado</th>
                <th className={TH}>
                  <span className="sr-only">Kardex</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {materials.map((m) => (
                <tr key={m.resourceId} className="border-t">
                  <td className={TD}>
                    <span className="font-mono text-xs text-muted-foreground">{m.code}</span> {m.name}
                  </td>
                  <td className={cn(TD, "text-muted-foreground")}>{m.unit}</td>
                  <td className={NUM}>{fmt.qty(m.required)}</td>
                  <td className={NUM}>{m.reserved ? fmt.qty(m.reserved) : "—"}</td>
                  <td className={NUM}>{fmt.qty(m.delivered)}</td>
                  <td className={cn(NUM, m.pending > 0 && m.reserved < m.pending && "text-amber-700 dark:text-amber-300")}>{m.pending ? fmt.qty(m.pending) : "—"}</td>
                  <td className={NUM}>{fmt.money(m.deliveredCost)}</td>
                  <td className="px-3 py-1.5 text-right">
                    {can.viewInventory && (
                      <Link className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-brand-blue hover:underline" href={`/almacen/kardex/${m.resourceId}?ot=${wo.id}&valuacion=cotizacion`}>
                        <ScrollText className="size-3.5" aria-hidden /> Kardex
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
              {materials.length === 0 && <EmptyRow colSpan={8}>El presupuesto no tiene materiales.</EmptyRow>}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          Reservado: stock separado para esta OT y aún no despachado. Pendiente en ámbar: lo reservado no cubre el saldo (falta compra o recepción).
        </p>
      </Section>

      {/* Compras */}
      {can.viewLogistics && (
        <Section title="Solicitudes de pedido y órdenes de compra">
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="overflow-auto rounded-md border">
              <table className="w-full min-w-[420px] text-sm">
                <thead className={TABLE_HEAD}>
                  <tr>
                    <th className={TH}>SolPed</th>
                    <th className={TH}>Fecha</th>
                    <th className={TH}>Estado</th>
                    <th className={cn(TH, "text-right")}>Ítems</th>
                  </tr>
                </thead>
                <tbody>
                  {requisitions.map((r) => (
                    <tr key={r.id} className="border-t">
                      <td className={cn(TD, "font-mono")}>
                        <Link className="hover:underline" href={`/logistica/solped/${r.id}`}>
                          {r.number}
                        </Link>
                        {r.auto && <span className="ml-1 text-[10px] uppercase text-muted-foreground">auto</span>}
                      </td>
                      <td className={cn(TD, "whitespace-nowrap text-muted-foreground")}>{fmt.dateTime(r.createdAt)}</td>
                      <td className={TD}>
                        <Badge variant="outline">{REQUISITION_STATUS_LABEL[r.status] ?? r.status}</Badge>
                      </td>
                      <td className={NUM}>{r.lines}</td>
                    </tr>
                  ))}
                  {requisitions.length === 0 && <EmptyRow colSpan={4}>Sin solicitudes de pedido.</EmptyRow>}
                </tbody>
              </table>
            </div>
            <div className="overflow-auto rounded-md border">
              <table className="w-full min-w-[480px] text-sm">
                <thead className={TABLE_HEAD}>
                  <tr>
                    <th className={TH}>OC</th>
                    <th className={TH}>Proveedor</th>
                    <th className={TH}>Estado</th>
                    <th className={cn(TH, "text-right")}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {purchaseOrders.map((p) => (
                    <tr key={p.id} className="border-t">
                      <td className={cn(TD, "font-mono")}>
                        <Link className="hover:underline" href={`/logistica/ordenes/${p.id}`}>
                          {p.number}
                        </Link>
                        {p.deliveryDate && <p className="text-xs text-muted-foreground">Entrega {fmt.date(p.deliveryDate)}</p>}
                      </td>
                      <td className={cn(TD, "text-muted-foreground")}>{p.supplier}</td>
                      <td className={TD}>
                        <Badge variant="outline">{PO_STATUS_LABEL[p.status] ?? p.status}</Badge>
                      </td>
                      <td className={NUM}>{fmt.currency(p.total, p.currency)}</td>
                    </tr>
                  ))}
                  {purchaseOrders.length === 0 && <EmptyRow colSpan={4}>Sin órdenes de compra.</EmptyRow>}
                </tbody>
              </table>
            </div>
          </div>
        </Section>
      )}

      {/* Partes diarios */}
      <Section
        title={`Partes diarios${toApprove ? ` · ${toApprove} por aprobar` : ""}`}
        actions={
          can.log ? (
            <Button asChild size="sm" variant="brand">
              <Link href={`/operaciones/partes/nuevo?ot=${wo.id}`}>
                <ClipboardPlus /> Registrar parte diario
              </Link>
            </Button>
          ) : undefined
        }
      >
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[860px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Parte</th>
                <th className={TH}>Fecha / turno</th>
                <th className={TH}>Estado</th>
                <th className={TH}>Registró / aprobó</th>
                <th className={cn(TH, "text-right")}>Partidas</th>
                <th className={cn(TH, "text-right")}>HH</th>
                <th className={cn(TH, "text-right")}>Costo MO + Eq.</th>
                <th className={TH}>
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => {
                const label = `${fmt.date(l.date)} (${l.shift === "DIA" ? "día" : "noche"})`;
                return (
                  <tr key={l.id} className="border-t align-top">
                    <td className={cn(TD, "whitespace-nowrap")}>
                      <Link className="font-mono font-medium text-brand-blue hover:underline" href={`/operaciones/partes/${l.id}`}>
                        {l.number ?? "Borrador"}
                      </Link>
                      {l.photos > 0 && (
                        <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <Camera className="size-3" aria-hidden /> {l.photos} foto(s)
                        </p>
                      )}
                    </td>
                    <td className={cn(TD, "whitespace-nowrap")}>
                      {fmt.date(l.date)} · {l.shift === "DIA" ? "Día" : "Noche"}
                      {l.notes && (
                        <p className="max-w-56 truncate text-xs text-muted-foreground" title={l.notes}>
                          {l.notes}
                        </p>
                      )}
                    </td>
                    <td className={TD}>
                      <Hint help={DAILY_LOG_STATUS_HELP[l.status]}>
                        <Badge variant={l.status === "APROBADO" ? "success" : l.status === "ENVIADO" || l.status === "OBSERVADO" ? "warning" : "outline"}>{DAILY_LOG_STATUS_LABEL[l.status] ?? l.status}</Badge>
                      </Hint>
                      {l.status === "OBSERVADO" && l.reviewNote && (
                        <p className="mt-1 max-w-48 text-xs text-amber-800 dark:text-amber-200" title={l.reviewNote}>
                          {l.reviewNote.length > 80 ? `${l.reviewNote.slice(0, 80)}…` : l.reviewNote}
                        </p>
                      )}
                    </td>
                    <td className={cn(TD, "text-xs")}>
                      {l.reportedBy}
                      {l.approvedBy && <p className="text-muted-foreground">Aprobó: {l.approvedBy}</p>}
                    </td>
                    <td className={NUM}>{l.partidas}</td>
                    <td className={NUM}>{fmt.money(l.hours)}</td>
                    <td className={NUM}>{fmt.money(l.cost)}</td>
                    <td className="px-3 py-1.5">
                      <DailyLogRowActions
                        dailyLogId={l.id}
                        label={label}
                        canApprove={can.approveLog && l.status === "ENVIADO"}
                        canDelete={can.deleteLog && l.status !== "APROBADO"}
                        approveBlockedReason={l.mine && !can.isAdmin ? "Lo aprueba una persona distinta de quien lo registró" : null}
                        editHref={l.canEdit ? `/operaciones/partes/${l.id}/editar` : null}
                        editTitle={l.status === "ENVIADO" ? "Modificar: si lo guarda como borrador vuelve a «Borrador» y debe reenviarse" : undefined}
                      />
                    </td>
                  </tr>
                );
              })}
              {logs.length === 0 && <EmptyRow colSpan={8}>Sin partes diarios. El primero pone la OT «En ejecución».</EmptyRow>}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">Flujo: el supervisor envía el parte → el residente o la gerencia técnica lo aprueba (o lo observa). Solo los partes aprobados cuentan en el avance, la Curva S, las HH, el costo, el consumo de materiales despachados y el tareo. Mientras no estén aprobados se pueden modificar (botón «Modificar»).</p>
      </Section>
    </div>
  );
}
