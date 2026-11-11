import Link from "next/link";
import { notFound } from "next/navigation";
import { PackageCheck } from "lucide-react";
import { EmptyRow, NUM, PageHeader, ProgressBar, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { PoStatusBadge } from "@/components/purchasing/badges";
import { PurchaseOrderActions } from "@/components/purchasing/record-actions";
import { Button } from "@/components/ui/button";
import { Toast } from "@/components/ui/toast";
import { CATEGORY_SINGULAR, PO_STATUS_LABEL, WORK_ORDER_STATUS_LABEL } from "@/lib/labels";
import { fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { isReceivable, loadPurchaseOrder } from "@/server/purchasing/purchasing.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Orden de compra" };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
    </div>
  );
}

export default async function OrdenPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ emitida?: string }> }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "purchase_order", "VIEW")) notFound();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const po = await loadPurchaseOrder(id);
  if (!po) notFound();

  const receivable = isReceivable(po.status);
  const canReceive = receivable && hasPermission(user, "inventory", "CREATE");
  const canCancel = hasPermission(user, "purchase_order", "UPDATE") && po.status === "EMITIDA" && !po.hasReceipts;
  const seeRequisition = hasPermission(user, "requisition", "VIEW");
  const cur = po.currency;

  return (
    <div className="space-y-5">
      {sp.emitida && <Toast title={`Orden de compra ${po.number} emitida`} description="Ya puede enviarla al proveedor; el almacén la recibirá contra esta OC." clearParam="emitida" />}
      <PageHeader
        back={{ href: "/logistica/ordenes", label: "Órdenes de compra" }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{po.number}</span>
            <PoStatusBadge status={po.status} />
          </span>
        }
        subtitle={
          <>
            {po.supplier.businessName} · RUC {po.supplier.ruc} · emitida el {fmt.date(po.issueDate)} por {po.createdBy}
          </>
        }
        actions={
          canReceive && (
            <Button asChild variant="brand">
              <Link href={`/almacen/recepciones?oc=${po.id}`}>
                <PackageCheck /> Registrar recepción
              </Link>
            </Button>
          )
        }
      >
        <PurchaseOrderActions purchaseOrderId={po.id} number={po.number} canCancel={canCancel} />
      </PageHeader>

      <dl className="grid gap-4 rounded-lg border bg-card p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Almacén de destino">
          <span className="font-mono">{po.warehouse.code}</span> · {po.warehouse.name}
        </Field>
        <Field label="Moneda">
          {cur === "USD" ? <>Dólares · T.C. {po.exchangeRate != null ? fmt.qty(po.exchangeRate) : "—"}</> : "Soles"}
        </Field>
        <Field label="Entrega">{po.deliveryDate ? fmt.date(po.deliveryDate) : "Sin fecha"}</Field>
        <Field label="Condición de pago">{po.paymentTerms ?? "—"}</Field>
        <Field label="SolPed">
          {po.requisition ? (
            seeRequisition ? (
              <Link href={`/logistica/solped/${po.requisition.id}`} className="font-mono underline-offset-2 hover:underline">
                {po.requisition.number}
              </Link>
            ) : (
              <span className="font-mono">{po.requisition.number}</span>
            )
          ) : (
            "—"
          )}
        </Field>
        <Field label="Orden de trabajo">
          {po.workOrder ? (
            <>
              <Link href={`/operaciones/${po.workOrder.id}`} className="font-mono underline-offset-2 hover:underline">
                {po.workOrder.number}
              </Link>{" "}
              <span className="text-xs text-muted-foreground">({WORK_ORDER_STATUS_LABEL[po.workOrder.status] ?? po.workOrder.status})</span>
              {po.workOrder.quote && (
                <span className="block font-mono text-xs text-muted-foreground">
                  {po.workOrder.quote.code} Rev {po.workOrder.quote.revision}
                </span>
              )}
            </>
          ) : (
            "Stock general"
          )}
        </Field>
        <Field label="Contacto del proveedor">{[po.supplier.contactName, po.supplier.phone, po.supplier.email].filter(Boolean).join(" · ") || "—"}</Field>
        <Field label="Recibido">
          {po.status === "ANULADA" ? (
            "—"
          ) : (
            <div className="space-y-1">
              <ProgressBar value={po.receivedShare} label="Avance de recepción" />
              <span className="font-mono text-xs tabular-nums text-muted-foreground">{fmt.pct(po.receivedShare)} del valor</span>
            </div>
          )}
        </Field>
      </dl>

      {po.notes && <p className="whitespace-pre-line rounded-md border bg-muted/40 p-3 text-sm">{po.notes}</p>}

      <Section title="Ítems">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[860px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Código</th>
                <th className={TH}>Descripción</th>
                <th className={TH}>Und</th>
                <th className={`${TH} text-right`}>Pedido</th>
                <th className={`${TH} text-right`}>Recibido</th>
                <th className={`${TH} text-right`}>Pendiente</th>
                <th className={`${TH} text-right`}>P.U.</th>
                <th className={`${TH} text-right`}>Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {po.lines.map((l) => (
                <tr key={l.id} className="border-t">
                  <td className={`${TD} whitespace-nowrap font-mono text-xs`}>{l.code}</td>
                  <td className={TD}>
                    {l.name}
                    {l.category !== "MATERIAL" && <span className="ml-1 text-xs text-muted-foreground">({CATEGORY_SINGULAR[l.category] ?? l.category}: sin stock)</span>}
                  </td>
                  <td className={TD}>{l.unit}</td>
                  <td className={NUM}>{fmt.qty(l.quantity)}</td>
                  <td className={NUM}>{fmt.qty(l.receivedQty)}</td>
                  <td className={`${NUM} ${l.pending > 0 && receivable ? "font-semibold text-amber-700 dark:text-amber-300" : "text-muted-foreground"}`}>{fmt.qty(l.pending)}</td>
                  <td className={NUM}>{fmt.money(l.unitPrice)}</td>
                  <td className={NUM}>{fmt.money(l.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t bg-muted/40 text-sm">
              <tr>
                <td colSpan={7} className="px-3 py-1.5 text-right text-muted-foreground">
                  Subtotal
                </td>
                <td className={NUM}>{fmt.currency(po.subtotal, cur)}</td>
              </tr>
              <tr>
                <td colSpan={7} className="px-3 py-1.5 text-right text-muted-foreground">
                  IGV
                </td>
                <td className={NUM}>{fmt.currency(po.tax, cur)}</td>
              </tr>
              <tr className="font-semibold">
                <td colSpan={7} className="px-3 py-1.5 text-right">
                  Total
                </td>
                <td className={NUM}>
                  {fmt.currency(po.total, cur)}
                  {cur === "USD" && po.exchangeRate != null && <span className="block text-xs font-normal text-muted-foreground">≈ {fmt.currency(po.total * po.exchangeRate)}</span>}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Section>

      <Section title="Recepciones">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[640px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Fecha</th>
                <th className={TH}>Nota de ingreso · guía</th>
                <th className={`${TH} text-right`}>Ítems</th>
                <th className={TH}>Estado resultante</th>
                <th className={`${TH} text-right`}>Reservado para la OT</th>
                <th className={TH}>Registró</th>
              </tr>
            </thead>
            <tbody>
              {po.receipts.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className={`${TD} whitespace-nowrap`}>{fmt.dateTime(r.at)}</td>
                  <td className={`${TD} font-mono text-xs`}>{r.documentRef}</td>
                  <td className={NUM}>{r.lines ?? "—"}</td>
                  <td className={TD}>{r.status ? PO_STATUS_LABEL[r.status] ?? r.status : "—"}</td>
                  <td className={NUM}>{r.reserved > 0 ? fmt.qty(r.reserved) : "—"}</td>
                  <td className={TD}>{r.user}</td>
                </tr>
              ))}
              {po.receipts.length === 0 && <EmptyRow colSpan={6}>Sin recepciones registradas.</EmptyRow>}
            </tbody>
          </table>
        </div>
      </Section>

      {po.movements.length > 0 && (
        <Section title="Ingresos al almacén (kardex)">
          <div className="overflow-auto rounded-md border">
            <table className="w-full min-w-[820px] text-sm">
              <thead className={TABLE_HEAD}>
                <tr>
                  <th className={TH}>Fecha</th>
                  <th className={TH}>Documento</th>
                  <th className={TH}>Material</th>
                  <th className={TH}>Almacén</th>
                  <th className={`${TH} text-right`}>Cantidad</th>
                  <th className={`${TH} text-right`}>Costo unit. (S/)</th>
                  <th className={`${TH} text-right`}>Total (S/)</th>
                </tr>
              </thead>
              <tbody>
                {po.movements.map((m) => (
                  <tr key={m.id} className="border-t">
                    <td className={`${TD} whitespace-nowrap`}>{fmt.dateTime(m.at)}</td>
                    <td className={`${TD} font-mono text-xs`}>{m.documentRef ?? "—"}</td>
                    <td className={TD}>
                      <span className="font-mono text-xs text-muted-foreground">{m.code}</span> {m.name}
                    </td>
                    <td className={`${TD} font-mono text-xs`}>{m.warehouse}</td>
                    <td className={NUM}>
                      {fmt.qty(m.quantity)} <span className="text-xs text-muted-foreground">{m.unit}</span>
                    </td>
                    <td className={NUM}>{fmt.money(m.unitCost)}</td>
                    <td className={NUM}>{fmt.money(m.totalCost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">Los servicios, alquileres y subcontratos no ingresan al kardex: su conformidad figura en Recepciones y su costo se imputa a la OT.</p>
        </Section>
      )}
    </div>
  );
}
