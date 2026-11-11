import Link from "next/link";
import { notFound } from "next/navigation";
import { ClipboardList } from "lucide-react";
import { EmptyRow, NUM, PageHeader, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { DispatchForm } from "@/components/inventory/dispatch-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WORK_ORDER_STATUS_LABEL } from "@/lib/labels";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadDispatchForm, loadDispatchIndex } from "@/server/inventory/inventory.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Despachos a obra" };

export default async function DespachosPage({ searchParams }: { searchParams: Promise<{ ot?: string }> }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "inventory", "VIEW")) notFound();
  const { ot } = await searchParams;
  const mayCreate = hasPermission(user, "inventory", "CREATE");

  if (ot) {
    const data = await loadDispatchForm(ot);
    if (!data) notFound();
    const wo = data.workOrder;
    return (
      <div className="mx-auto max-w-7xl space-y-4 pb-10">
        <PageHeader
          back={{ href: "/almacen/despachos", label: "Despachos a obra" }}
          title={
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-mono">{wo.number}</span>
              <Badge variant="outline">{WORK_ORDER_STATUS_LABEL[wo.status] ?? wo.status}</Badge>
            </span>
          }
          subtitle={
            <>
              {wo.title}
              {wo.quote && (
                <>
                  {" · "}
                  {wo.quote.client} · Cotización {wo.quote.label}
                </>
              )}
            </>
          }
          actions={
            hasPermission(user, "work_order", "VIEW") ? (
              <Button asChild variant="outline" size="sm">
                <Link href={`/operaciones/${wo.id}`}>
                  <ClipboardList /> Ver OT
                </Link>
              </Button>
            ) : null
          }
        />
        {!wo.quote ? (
          <p className="rounded-md border bg-muted/40 p-4 text-sm text-muted-foreground">Esta OT no proviene de una cotización: no tiene requerimiento de materiales contra el cual despachar.</p>
        ) : !data.canDispatch && !data.canReturn ? (
          <p className="rounded-md border bg-muted/40 p-4 text-sm text-muted-foreground">La OT está {WORK_ORDER_STATUS_LABEL[wo.status]?.toLowerCase()}: no admite despachos ni devoluciones.</p>
        ) : (
          <>
            {!data.canDispatch && (
              <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
                La OT está {WORK_ORDER_STATUS_LABEL[wo.status]?.toLowerCase()}: solo admite devoluciones de material sobrante.
              </p>
            )}
            <DispatchForm data={data} mayCreate={mayCreate} />
          </>
        )}
      </div>
    );
  }

  const orders = await loadDispatchIndex();
  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-10">
      <PageHeader
        back={{ href: "/almacen", label: "Almacén" }}
        title="Despachos a obra"
        subtitle="Vales de salida y devoluciones contra el requerimiento de materiales (Req. Mat) de la cotización adjudicada."
      />
      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[820px] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>OT</th>
              <th className={TH}>Proyecto</th>
              <th className={TH}>Cotización</th>
              <th className={TH}>Estado</th>
              <th className={`${TH} text-right`}>Materiales</th>
              <th className={`${TH} text-right`}>Por entregar</th>
              <th className={TH}>
                <span className="sr-only">Acción</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className="border-t hover:bg-accent/50">
                <td className={`${TD} whitespace-nowrap font-mono`}>{o.number}</td>
                <td className={TD}>
                  {o.title}
                  {o.client && <p className="text-xs text-muted-foreground">{o.client}</p>}
                </td>
                <td className={`${TD} whitespace-nowrap font-mono text-xs`}>{o.quote ?? "—"}</td>
                <td className={TD}>
                  <Badge variant="outline">{WORK_ORDER_STATUS_LABEL[o.status] ?? o.status}</Badge>
                </td>
                <td className={NUM}>{o.materials}</td>
                <td className={NUM}>{o.pending > 0 ? <span className="font-semibold">{o.pending}</span> : <span className="text-muted-foreground">0</span>}</td>
                <td className={`${TD} text-right`}>
                  <Button asChild size="sm" variant={o.canDispatch && o.pending > 0 ? "brand" : "outline"}>
                    <Link href={`/almacen/despachos?ot=${o.id}`}>{o.canDispatch ? "Despachar" : "Devolver"}</Link>
                  </Button>
                </td>
              </tr>
            ))}
            {orders.length === 0 && <EmptyRow colSpan={7}>No hay órdenes de trabajo abiertas. Se generan al adjudicar una cotización.</EmptyRow>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
