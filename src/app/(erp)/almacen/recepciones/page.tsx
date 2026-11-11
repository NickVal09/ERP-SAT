import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText } from "lucide-react";
import { EmptyRow, NUM, PageHeader, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { ReceiptForm } from "@/components/inventory/receipt-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PO_STATUS_LABEL } from "@/lib/labels";
import { fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadReceiptForm, loadReceiptIndex } from "@/server/inventory/inventory.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recepciones de compra" };

export default async function RecepcionesPage({ searchParams }: { searchParams: Promise<{ oc?: string }> }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "inventory", "VIEW")) notFound();
  const { oc } = await searchParams;
  const mayCreate = hasPermission(user, "inventory", "CREATE");

  if (oc) {
    const po = await loadReceiptForm(oc);
    if (!po) notFound();
    return (
      <div className="mx-auto max-w-7xl space-y-4 pb-10">
        <PageHeader
          back={{ href: "/almacen/recepciones", label: "Recepciones" }}
          title={
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-mono">{po.number}</span>
              <Badge variant="outline">{PO_STATUS_LABEL[po.status] ?? po.status}</Badge>
            </span>
          }
          subtitle={
            <>
              {po.supplier} · Destino {po.warehouse}
              {po.workOrder && <> · Para {po.workOrder.number}</>}
              {po.requisition && <> · SolPed {po.requisition}</>}
            </>
          }
          actions={
            hasPermission(user, "purchase_order", "VIEW") ? (
              <Button asChild variant="outline" size="sm">
                <Link href={`/logistica/ordenes/${po.id}`}>
                  <FileText /> Ver OC
                </Link>
              </Button>
            ) : null
          }
        />
        <p className="text-sm text-muted-foreground">
          Emitida el {fmt.date(po.issueDate)}
          {po.deliveryDate && <> · Entrega pactada {fmt.date(po.deliveryDate)}</>}
          {po.currency === "USD" && po.exchangeRate && <> · T.C. {po.exchangeRate.toFixed(4)} (el ingreso se valoriza en soles)</>}
        </p>
        {!po.receivable && (
          <p className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
            La OC está {(PO_STATUS_LABEL[po.status] ?? po.status).toLowerCase()}: no admite más recepciones.
          </p>
        )}
        <ReceiptForm po={po} mayCreate={mayCreate} />

        <Section title="Ingresos registrados">
          <div className="overflow-auto rounded-md border">
            <table className="w-full min-w-[640px] text-sm">
              <thead className={TABLE_HEAD}>
                <tr>
                  <th className={TH}>Fecha</th>
                  <th className={TH}>Documento</th>
                  <th className={TH}>Código</th>
                  <th className={`${TH} text-right`}>Cantidad</th>
                  <th className={`${TH} text-right`}>Costo (S/)</th>
                  <th className={TH}>Registró</th>
                </tr>
              </thead>
              <tbody>
                {po.receipts.map((m) => (
                  <tr key={m.id} className="border-t">
                    <td className={`${TD} whitespace-nowrap`}>{fmt.dateTime(m.movedAt)}</td>
                    <td className={`${TD} font-mono text-xs`}>{m.documentRef ?? "—"}</td>
                    <td className={`${TD} font-mono text-xs`}>{m.code}</td>
                    <td className={NUM}>{fmt.qty(m.quantity)}</td>
                    <td className={NUM}>{fmt.money(m.total)}</td>
                    <td className={`${TD} text-muted-foreground`}>{m.user}</td>
                  </tr>
                ))}
                {po.receipts.length === 0 && <EmptyRow colSpan={6}>Aún no hay ingresos de materiales para esta OC.</EmptyRow>}
              </tbody>
            </table>
          </div>
        </Section>
      </div>
    );
  }

  const orders = await loadReceiptIndex();
  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-10">
      <PageHeader
        back={{ href: "/almacen", label: "Almacén" }}
        title="Recepciones de compra"
        subtitle="Órdenes de compra emitidas con saldo por recibir. El ingreso se verifica contra la OC y se valoriza al precio de compra."
      />
      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[860px] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>OC</th>
              <th className={TH}>Proveedor</th>
              <th className={TH}>Almacén destino</th>
              <th className={TH}>OT</th>
              <th className={TH}>Estado</th>
              <th className={TH}>Entrega</th>
              <th className={`${TH} text-right`}>Líneas pendientes</th>
              <th className={`${TH} text-right`}>Total</th>
              <th className={TH}>
                <span className="sr-only">Acción</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className="border-t hover:bg-accent/50">
                <td className={`${TD} whitespace-nowrap font-mono`}>{o.number}</td>
                <td className={TD}>{o.supplier}</td>
                <td className={`${TD} text-muted-foreground`}>{o.warehouse}</td>
                <td className={`${TD} whitespace-nowrap font-mono text-xs`}>{o.workOrder ?? "—"}</td>
                <td className={TD}>
                  <Badge variant={o.status === "RECEPCION_PARCIAL" ? "warning" : "outline"}>{PO_STATUS_LABEL[o.status] ?? o.status}</Badge>
                </td>
                <td className={`${TD} whitespace-nowrap`}>{o.deliveryDate ? fmt.date(o.deliveryDate) : "—"}</td>
                <td className={NUM}>
                  {o.pendingLines} de {o.lines}
                </td>
                <td className={NUM}>{fmt.currency(o.total, o.currency)}</td>
                <td className={`${TD} text-right`}>
                  <Button asChild size="sm" variant="brand">
                    <Link href={`/almacen/recepciones?oc=${o.id}`}>Recibir</Link>
                  </Button>
                </td>
              </tr>
            ))}
            {orders.length === 0 && <EmptyRow colSpan={9}>No hay órdenes de compra pendientes de recepción.</EmptyRow>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
