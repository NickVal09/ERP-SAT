import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyRow, NUM, PageHeader, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { RequisitionStatusBadge } from "@/components/purchasing/badges";
import { PurchaseOrderForm } from "@/components/purchasing/purchase-order-form";
import { Button } from "@/components/ui/button";
import { REQUISITION_STATUS_LABEL } from "@/lib/labels";
import { todayInLima } from "@/lib/quotes/new-quote";
import { fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadPurchaseOrderForm, orderableRequisitions } from "@/server/purchasing/purchasing.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nueva orden de compra" };

export default async function NuevaOrdenPage({ searchParams }: { searchParams: Promise<{ solped?: string }> }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "purchase_order", "CREATE")) notFound();
  const { solped } = await searchParams;
  const back = { href: "/logistica/ordenes", label: "Órdenes de compra" };

  // Sin SolPed: elegir una aprobada con saldo por pedir
  if (!solped) {
    const rows = await orderableRequisitions();
    return (
      <div className="space-y-4">
        <PageHeader back={back} title="Nueva orden de compra" subtitle="Elija la solicitud de pedido aprobada que va a atender." />
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[760px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>SolPed</th>
                <th className={TH}>Cotización / OT</th>
                <th className={TH}>Estado</th>
                <th className={`${TH} text-right`}>Ítems por pedir</th>
                <th className={`${TH} text-right`}>Costo pendiente</th>
                <th className={TH}>
                  <span className="sr-only">Acción</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t hover:bg-accent/50">
                  <td className={`${TD} whitespace-nowrap font-mono font-medium`}>{r.number}</td>
                  <td className={TD}>
                    {r.quote ? (
                      <span className="font-mono">
                        {r.quote.code} Rev {r.quote.revision}
                      </span>
                    ) : (
                      "—"
                    )}
                    {r.workOrder && <span className="ml-2 font-mono text-xs text-muted-foreground">{r.workOrder.number}</span>}
                  </td>
                  <td className={TD}>
                    <RequisitionStatusBadge status={r.status} />
                  </td>
                  <td className={NUM}>
                    {r.pendingLines} de {r.lineCount}
                  </td>
                  <td className={NUM}>{fmt.currency(r.pendingCost)}</td>
                  <td className="px-3 py-1.5 text-right">
                    <Button asChild size="sm" variant="brand">
                      <Link href={`/logistica/ordenes/nueva?solped=${r.id}`}>Emitir OC</Link>
                    </Button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <EmptyRow colSpan={6}>
                  No hay solicitudes aprobadas con saldo por pedir.{" "}
                  <Link href="/logistica?estado=por-aprobar" className="underline">
                    Ver SolPed por aprobar
                  </Link>
                </EmptyRow>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  const data = await loadPurchaseOrderForm(solped);
  if (!data) notFound();
  const { requisition } = data;
  const title = (
    <>
      Nueva orden de compra · <span className="font-mono">{requisition.number}</span>
    </>
  );
  const subtitle = [requisition.quote && `${requisition.quote.code} Rev ${requisition.quote.revision} — ${requisition.quote.title}`, requisition.workOrder?.number].filter(Boolean).join(" · ");
  const backToSolped = { href: `/logistica/solped/${requisition.id}`, label: `SolPed ${requisition.number}` };

  if (!requisition.orderable || data.lines.length === 0) {
    return (
      <div className="space-y-4">
        <PageHeader back={backToSolped} title={title} subtitle={subtitle} />
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">
          {!requisition.orderable
            ? `La SolPed está «${REQUISITION_STATUS_LABEL[requisition.status] ?? requisition.status}»: debe estar aprobada para emitir órdenes de compra.`
            : "Todos los ítems de esta SolPed ya fueron pedidos en órdenes de compra."}
        </p>
      </div>
    );
  }
  if (data.suppliers.length === 0 || data.warehouses.length === 0) {
    return (
      <div className="space-y-4">
        <PageHeader back={backToSolped} title={title} subtitle={subtitle} />
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">
          {data.suppliers.length === 0 ? (
            <>
              No hay proveedores activos. Regístrelos en{" "}
              <Link href="/maestros/proveedores" className="underline">
                Maestros → Proveedores
              </Link>
              .
            </>
          ) : (
            <>
              No hay almacenes activos. Créelos en{" "}
              <Link href="/almacen" className="underline">
                Almacén
              </Link>
              .
            </>
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader back={backToSolped} title={title} subtitle={subtitle} />
      <PurchaseOrderForm data={data} today={todayInLima()} />
    </div>
  );
}
