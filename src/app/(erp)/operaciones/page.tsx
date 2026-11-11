import Link from "next/link";
import { CalendarRange, ClipboardCheck, ClipboardPlus } from "lucide-react";
import { notFound } from "next/navigation";
import { EmptyRow, NUM, PageHeader, ProgressBar, Section, StatCard, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { GenerateWorkOrderButton } from "@/components/operations/generate-work-order-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/tooltip";
import { STATUS_LABEL, WORK_ORDER_STATUS_LABEL } from "@/lib/labels";
import { workOrderScope } from "@/lib/operations/scope";
import { CPI_EMPTY_HELP, CPI_LOW_HELP, CPI_OK_HELP, logsToReviewHelp, QUOTE_STATUS_HELP, TO_INVOICE_HELP, WORK_ORDER_STATUS_HELP } from "@/lib/ui/help-texts";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadWorkOrderList } from "@/server/operations/operations.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Operaciones" };

const STATUS_VARIANT: Record<string, "outline" | "secondary" | "warning" | "success"> = {
  PLANIFICADA: "outline",
  LIBERADA: "outline",
  EN_EJECUCION: "warning",
  SUSPENDIDA: "secondary",
  TERMINADA: "success",
  CERRADA: "secondary",
  ANULADA: "secondary",
  FACTURADA: "success",
};

export default async function OperacionesPage() {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "work_order", "VIEW")) notFound();
  const { orders, pendingQuotes, canGenerate } = await loadWorkOrderList((r, a) => hasPermission(user, r, a), workOrderScope(user));
  const scoped = !!workOrderScope(user);
  const toReview = orders.reduce((s, o) => s + o.logsToReview, 0);

  const running = orders.filter((o) => o.status === "EN_EJECUCION");
  const toInvoice = orders.filter((o) => (o.status === "TERMINADA" || o.status === "CERRADA") && !o.invoiceRef);
  const overrun = orders.filter((o) => o.cpi != null && o.cpi < 1 && o.status !== "ANULADA");

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-10">
      <PageHeader
        title="Operaciones"
        subtitle={scoped ? "Sus órdenes de trabajo asignadas como supervisor de campo: partes diarios, cronograma y avance." : "Órdenes de trabajo generadas de cotizaciones adjudicadas: cronograma, avance, horas hombre y costo real contra el presupuesto."}
        actions={
          hasPermission(user, "daily_log", "CREATE") ? (
            <Button asChild size="sm" variant="brand">
              <Link href="/operaciones/partes/nuevo">
                <ClipboardPlus /> Nuevo parte diario
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Órdenes de trabajo" value={orders.length} hint={`${orders.filter((o) => o.status === "PLANIFICADA" || o.status === "LIBERADA").length} por iniciar`} />
        <StatCard label="En ejecución" value={running.length} tone={running.length ? "warn" : "default"} />
        <StatCard label="CPI menor a 1" value={overrun.length} hint="Costo real mayor al valor ganado" tone={overrun.length ? "bad" : "good"} />
        {scoped ? (
          <StatCard label="Partes por aprobar" value={toReview} hint="Enviados, en revisión del residente" tone={toReview ? "warn" : "default"} />
        ) : (
          <StatCard label="Por facturar" value={toInvoice.length} hint="Concluidas sin factura" tone={toInvoice.length ? "warn" : "default"} />
        )}
      </div>

      {pendingQuotes.length > 0 && (
        <Section title="Cotizaciones adjudicadas sin OT">
          <div className="overflow-auto rounded-md border border-amber-500/40">
            <table className="w-full min-w-[720px] text-sm">
              <thead className={TABLE_HEAD}>
                <tr>
                  <th className={TH}>Cotización</th>
                  <th className={TH}>Proyecto</th>
                  <th className={TH}>Cliente</th>
                  <th className={TH}>Estado</th>
                  <th className={cn(TH, "text-right")}>Total</th>
                  <th className={TH}>
                    <span className="sr-only">Acción</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {pendingQuotes.map((q) => (
                  <tr key={q.id} className="border-t">
                    <td className={cn(TD, "whitespace-nowrap font-mono")}>
                      <Link className="hover:underline" href={`/cotizaciones/${q.id}/aprobaciones`}>
                        {q.code} Rev {q.revision}
                      </Link>
                    </td>
                    <td className={TD}>{q.title}</td>
                    <td className={cn(TD, "text-muted-foreground")}>{q.client}</td>
                    <td className={TD}>
                      <Hint help={QUOTE_STATUS_HELP[q.status]}>
                        <Badge variant="outline">{STATUS_LABEL[q.status]}</Badge>
                      </Hint>
                    </td>
                    <td className={NUM}>{fmt.currency(q.total, q.currency)}</td>
                    <td className="px-3 py-1.5 text-right">
                      {canGenerate ? <GenerateWorkOrderButton quoteId={q.id} label={`${q.code} Rev ${q.revision}`} /> : <span className="text-xs text-muted-foreground">Sin permiso para generar</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      <Section title="Órdenes de trabajo">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[1100px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>OT</th>
                <th className={TH}>Cotización / cliente</th>
                <th className={TH}>Supervisor</th>
                <th className={TH}>Estado</th>
                <th className={cn(TH, "w-40")}>Avance físico</th>
                <th className={cn(TH, "text-right")}>Costo presup.</th>
                <th className={cn(TH, "text-right")}>Costo real</th>
                <th className={cn(TH, "text-right")}>CPI</th>
                <th className={TH}>Fechas</th>
                <th className={TH}>Factura</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="border-t hover:bg-accent/50">
                  <td className={cn(TD, "whitespace-nowrap")}>
                    <Link className="font-mono font-medium hover:underline" href={`/operaciones/${o.id}`}>
                      {o.number}
                    </Link>
                    <p className="max-w-56 truncate text-xs text-muted-foreground" title={o.title}>
                      {o.title}
                    </p>
                  </td>
                  <td className={TD}>
                    {o.quote ? (
                      <Link className="whitespace-nowrap font-mono text-xs hover:underline" href={`/cotizaciones/${o.quote.id}/presupuesto`}>
                        {o.quote.code} Rev {o.quote.revision}
                      </Link>
                    ) : (
                      <span className="text-xs text-muted-foreground">Sin cotización</span>
                    )}
                    {o.client && <p className="text-xs text-muted-foreground">{o.client}</p>}
                  </td>
                  <td className={cn(TD, "text-xs")}>
                    {o.supervisor ?? <span className="text-muted-foreground">Sin asignar</span>}
                    {o.logsToReview > 0 && (
                      <p className="mt-0.5">
                        <Hint help={logsToReviewHelp(o.logsToReview)}>
                          <Badge variant="warning">
                            <ClipboardCheck className="size-3" aria-hidden /> {o.logsToReview} por aprobar
                          </Badge>
                        </Hint>
                      </p>
                    )}
                  </td>
                  <td className={TD}>
                    <Hint help={WORK_ORDER_STATUS_HELP[o.status]}>
                      <Badge variant={STATUS_VARIANT[o.status] ?? "outline"}>{WORK_ORDER_STATUS_LABEL[o.status] ?? o.status}</Badge>
                    </Hint>
                  </td>
                  <td className={TD}>
                    <div className="flex items-center gap-2">
                      <ProgressBar value={o.physicalProgress} label={`Avance de ${o.number}`} />
                      <span className="w-12 text-right font-mono text-xs tabular-nums">{fmt.pct(o.physicalProgress)}</span>
                    </div>
                  </td>
                  <td className={NUM}>{fmt.money(o.plannedCost)}</td>
                  <td className={NUM}>{fmt.money(o.actualCost)}</td>
                  <td className={cn(NUM, o.cpi != null && (o.cpi < 1 ? "font-semibold text-destructive" : "text-emerald-700 dark:text-emerald-300"))}>
                    <Hint help={o.cpi == null ? CPI_EMPTY_HELP : o.cpi < 1 ? CPI_LOW_HELP : CPI_OK_HELP} side="left" className="px-1">
                      {o.cpi == null ? "—" : o.cpi.toFixed(2)}
                    </Hint>
                  </td>
                  <td className={cn(TD, "whitespace-nowrap text-xs text-muted-foreground")}>
                    <p>Plan: {o.plannedStart ? fmt.date(o.plannedStart) : "—"} → {o.plannedEnd ? fmt.date(o.plannedEnd) : "—"}</p>
                    <p>Real: {o.actualStart ? fmt.date(o.actualStart) : "—"} → {o.actualEnd ? fmt.date(o.actualEnd) : "—"}</p>
                    <Link className="mt-0.5 inline-flex items-center gap-1 text-brand-blue hover:underline" href={`/operaciones/cronograma/${o.id}`}>
                      <CalendarRange className="size-3.5" aria-hidden /> Gantt y Curva S
                    </Link>
                  </td>
                  <td className={cn(TD, "whitespace-nowrap text-xs")}>
                    {o.invoiceRef ? (
                      <>
                        <span className="font-mono">{o.invoiceRef}</span>
                        {o.invoicedAt && <p className="text-muted-foreground">{fmt.date(o.invoicedAt)}</p>}
                      </>
                    ) : o.status === "TERMINADA" || o.status === "CERRADA" ? (
                      <Hint help={TO_INVOICE_HELP} side="left">
                        <Badge variant="warning">Por facturar</Badge>
                      </Hint>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {orders.length === 0 && (
                <EmptyRow colSpan={10}>{scoped ? "No tiene órdenes de trabajo asignadas. El residente o la gerencia técnica le asigna las OT desde su panel." : "Aún no hay órdenes de trabajo. Se generan automáticamente al adjudicar una cotización."}</EmptyRow>
              )}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">Montos a costo directo (sin gastos generales, utilidad ni IGV). CPI = valor ganado / costo real (mayor o igual a 1: dentro del presupuesto).</p>
      </Section>
    </div>
  );
}
