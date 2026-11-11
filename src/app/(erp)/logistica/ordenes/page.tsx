import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, FilePlus2 } from "lucide-react";
import { EmptyRow, NUM, PageHeader, ProgressBar, StatCard, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { FilterChips, PoStatusBadge } from "@/components/purchasing/badges";
import { Button } from "@/components/ui/button";
import { fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { listPurchaseOrders, logisticsKpis, pickFilter, PO_FILTERS } from "@/server/purchasing/purchasing.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Órdenes de compra" };

export default async function OrdenesPage({ searchParams }: { searchParams: Promise<{ estado?: string }> }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "purchase_order", "VIEW")) notFound();
  const mayOrder = hasPermission(user, "purchase_order", "CREATE");
  const seeRequisitions = hasPermission(user, "requisition", "VIEW");
  const filter = pickFilter(PO_FILTERS, (await searchParams).estado);
  const [rows, kpi] = await Promise.all([listPurchaseOrders(filter.statuses), logisticsKpis()]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Órdenes de compra"
        subtitle="Emitidas desde una SolPed aprobada; el almacén las recibe verificando cantidad por cantidad contra la OC."
        actions={
          mayOrder && (
            <Button asChild variant="brand">
              <Link href="/logistica/ordenes/nueva">
                <FilePlus2 /> Emitir OC
              </Link>
            </Button>
          )
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Por recibir" value={kpi.toReceive} hint="Emitidas o con recepción parcial" />
        <StatCard label="Entrega vencida" value={kpi.overdue} tone={kpi.overdue > 0 ? "bad" : "good"} hint="OCs abiertas con fecha de entrega pasada" />
        <StatCard label="Monto abierto (con IGV)" value={fmt.currency(kpi.openAmount)} hint="En soles; las OCs en US$ al tipo de cambio de cada OC" />
        <StatCard label="Pendiente de recibir" value={fmt.currency(kpi.pendingAmount)} hint="Valor sin IGV de lo que falta entregar" />
      </div>

      <FilterChips basePath="/logistica/ordenes" filters={PO_FILTERS} active={filter.key} />

      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[980px] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>OC</th>
              <th className={TH}>Proveedor</th>
              <th className={TH}>SolPed</th>
              <th className={TH}>OT</th>
              <th className={TH}>Estado</th>
              <th className={TH}>Moneda</th>
              <th className={`${TH} text-right`}>Total</th>
              <th className={TH}>Entrega</th>
              <th className={`${TH} w-36`}>Recibido</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((po) => (
              <tr key={po.id} className="border-t hover:bg-accent/50">
                <td className={`${TD} whitespace-nowrap font-mono`}>
                  <Link href={`/logistica/ordenes/${po.id}`} className="font-medium underline-offset-2 hover:underline">
                    {po.number}
                  </Link>
                  <span className="block text-xs text-muted-foreground">{fmt.date(po.issueDate)}</span>
                </td>
                <td className={TD}>
                  {po.supplier}
                  <span className="block font-mono text-xs text-muted-foreground">RUC {po.supplierRuc}</span>
                </td>
                <td className={`${TD} whitespace-nowrap font-mono`}>
                  {po.requisition ? (
                    seeRequisitions ? (
                      <Link href={`/logistica/solped/${po.requisition.id}`} className="underline-offset-2 hover:underline">
                        {po.requisition.number}
                      </Link>
                    ) : (
                      po.requisition.number
                    )
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className={`${TD} whitespace-nowrap font-mono`}>
                  {po.workOrder ? (
                    <Link href={`/operaciones/${po.workOrder.id}`} className="underline-offset-2 hover:underline">
                      {po.workOrder.number}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className={TD}>
                  <PoStatusBadge status={po.status} />
                </td>
                <td className={TD}>{po.currency}</td>
                <td className={NUM}>
                  {fmt.currency(po.total, po.currency)}
                  {po.currency === "USD" && <span className="block text-xs text-muted-foreground">≈ {fmt.currency(po.totalPen)}</span>}
                </td>
                <td className={`${TD} whitespace-nowrap`}>
                  {po.deliveryDate ? (
                    <span className={po.overdue ? "inline-flex items-center gap-1 font-medium text-destructive" : undefined}>
                      {po.overdue && <AlertTriangle className="size-3.5" aria-label="Entrega vencida" />}
                      {fmt.date(po.deliveryDate)}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className={TD}>
                  {po.status === "ANULADA" ? (
                    <span className="text-xs text-muted-foreground">—</span>
                  ) : (
                    <div className="space-y-1">
                      <ProgressBar value={po.receivedShare} label={`Recibido ${po.number}`} />
                      <span className="block text-right font-mono text-xs tabular-nums text-muted-foreground">{fmt.pct(po.receivedShare)}</span>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <EmptyRow colSpan={9}>{filter.key === "todas" ? "Aún no hay órdenes de compra. Se emiten desde una SolPed aprobada." : "Ninguna orden de compra en este estado."}</EmptyRow>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
