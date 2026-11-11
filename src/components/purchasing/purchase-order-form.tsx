"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileCheck2, RotateCcw, X } from "lucide-react";
import { createPurchaseOrderAction } from "@/app/(erp)/logistica/actions";
import { NUM, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { Labeled, selectClass, textareaClass } from "@/components/masters/form-parts";
import { NumberField } from "@/components/masters/number-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CURRENCY_LABEL, PAYMENT_TERMS } from "@/lib/labels";
import { fmt } from "@/lib/utils";
import type { PurchaseOrderInput } from "@/lib/validation/operations";
import type { PurchaseOrderFormData } from "@/server/purchasing/purchasing.queries";
import { CellNumber } from "./cell-number";

const IGV = 0.18;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const EPS = 1e-9;

type LineState = { quantity: number | null; unitPrice: number | null };

/** Formulario «Nueva orden de compra» desde las líneas pendientes de una SolPed aprobada. */
export function PurchaseOrderForm({ data, today }: { data: PurchaseOrderFormData; today: string }) {
  const router = useRouter();
  const { run, pending, message, setMessage, clear } = useAction();
  const supplierTerms = (id: string) => data.suppliers.find((s) => s.id === id)?.paymentTerms ?? "";

  const [supplierId, setSupplierId] = React.useState(data.suggestedSupplierId ?? "");
  const [warehouseId, setWarehouseId] = React.useState(data.defaultWarehouseId ?? "");
  const [currency, setCurrency] = React.useState<"PEN" | "USD">("PEN");
  const [exchangeRate, setExchangeRate] = React.useState<number | null>(null);
  const [paymentTerms, setPaymentTerms] = React.useState(() => (data.suggestedSupplierId ? supplierTerms(data.suggestedSupplierId) : ""));
  const [termsTouched, setTermsTouched] = React.useState(false);
  const [deliveryDate, setDeliveryDate] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const initialLines = React.useCallback(
    () => Object.fromEntries(data.lines.map((l) => [l.requisitionLineId, { quantity: l.pending, unitPrice: l.suggestedPrice } satisfies LineState])),
    [data.lines],
  );
  const [lines, setLines] = React.useState<Record<string, LineState>>(initialLines);

  const setLine = (id: string, patch: Partial<LineState>) => setLines((prev) => ({ ...prev, [id]: { ...prev[id]!, ...patch } }));

  const rows = data.lines.map((l) => {
    const s = lines[l.requisitionLineId]!;
    const qty = s.quantity ?? 0;
    const price = s.unitPrice ?? 0;
    const over = qty > l.pending + EPS;
    const negative = qty < 0 || price < 0 || (qty > 0 && s.unitPrice == null);
    return { ...l, qty, price, over, invalid: over || negative, lineTotal: qty > 0 ? r2(qty * price) : 0 };
  });
  const included = rows.filter((r) => r.qty > 0);
  const subtotal = r2(included.reduce((s, r) => s + r.lineTotal, 0));
  const tax = r2(subtotal * IGV);
  const total = r2(subtotal + tax);

  const problems = [
    !supplierId && "Elija el proveedor.",
    !warehouseId && "Elija el almacén de destino.",
    currency === "USD" && !(exchangeRate && exchangeRate > 0) && "Indique el tipo de cambio.",
    included.length === 0 && "Indique al menos una cantidad a comprar.",
    rows.some((r) => r.over) && "Hay cantidades mayores al saldo por pedir de la SolPed.",
    rows.some((r) => r.invalid && !r.over) && "Revise cantidades y precios (no pueden ser negativos ni quedar vacíos).",
    deliveryDate && deliveryDate < today && "La fecha de entrega no puede ser anterior a hoy.",
  ].filter((p): p is string => Boolean(p));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (problems.length) {
      setMessage({ kind: "error", text: problems.join(" ") });
      return;
    }
    const input: PurchaseOrderInput = {
      requisitionId: data.requisition.id,
      supplierId,
      warehouseId,
      currency,
      exchangeRate: currency === "USD" ? exchangeRate : null,
      paymentTerms: paymentTerms.trim() || null,
      deliveryDate: deliveryDate || null,
      notes: notes.trim() || null,
      lines: included.map((r) => ({ requisitionLineId: r.requisitionLineId, quantity: r.qty, unitPrice: r.price })),
    };
    run(() => createPurchaseOrderAction(input), { onOk: (res) => router.push(`/logistica/ordenes/${res.id}?emitida=1`) });
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <Section title="Proveedor y entrega">
        <div className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-3">
          <Labeled id="po-supplier" label="Proveedor *" className="sm:col-span-2 lg:col-span-1">
            <select
              id="po-supplier"
              value={supplierId}
              onChange={(e) => {
                setSupplierId(e.target.value);
                if (!termsTouched) setPaymentTerms(supplierTerms(e.target.value));
              }}
              className={selectClass}
            >
              <option value="">— Elija un proveedor —</option>
              {data.suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.businessName} · {s.ruc}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled id="po-warehouse" label="Almacén de destino *" hint="Donde se recibirá la mercadería.">
            <select id="po-warehouse" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={selectClass}>
              <option value="">— Elija un almacén —</option>
              {data.warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} · {w.name}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled id="po-delivery" label="Fecha de entrega">
            <Input id="po-delivery" type="date" min={today} value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} />
          </Labeled>
          <Labeled id="po-currency" label="Moneda">
            <select id="po-currency" value={currency} onChange={(e) => setCurrency(e.target.value as "PEN" | "USD")} className={selectClass}>
              {(["PEN", "USD"] as const).map((c) => (
                <option key={c} value={c}>
                  {CURRENCY_LABEL[c]}
                </option>
              ))}
            </select>
          </Labeled>
          {currency === "USD" && (
            <NumberField label="Tipo de cambio (S/ por US$) *" value={exchangeRate} onChange={setExchangeRate} decimals={4} nullable prefix="S/" hint="Se usa para valorizar el ingreso al almacén en soles." />
          )}
          <Labeled id="po-terms" label="Condición de pago" hint="Por defecto, la del proveedor.">
            <Input
              id="po-terms"
              list="po-terms-list"
              value={paymentTerms}
              maxLength={120}
              onChange={(e) => {
                setPaymentTerms(e.target.value);
                setTermsTouched(true);
              }}
            />
            <datalist id="po-terms-list">
              {PAYMENT_TERMS.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </Labeled>
          <Labeled id="po-notes" label="Observaciones" className="sm:col-span-2 lg:col-span-3">
            <textarea id="po-notes" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} className={textareaClass} />
          </Labeled>
        </div>
      </Section>

      <Section
        title={`Ítems por pedir (${included.length} de ${rows.length})`}
        actions={
          <Button type="button" variant="ghost" size="sm" onClick={() => setLines(initialLines())}>
            <RotateCcw /> Restablecer cantidades y precios
          </Button>
        }
      >
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[820px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Código</th>
                <th className={TH}>Descripción</th>
                <th className={TH}>Und</th>
                <th className={`${TH} text-right`}>Por pedir</th>
                <th className={`${TH} text-right`}>Cantidad</th>
                <th className={`${TH} text-right`}>P.U. ({currency === "PEN" ? "S/" : "US$"})</th>
                <th className={`${TH} text-right`}>Subtotal</th>
                <th className={TH}>
                  <span className="sr-only">Quitar</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.requisitionLineId} className={r.qty > 0 ? "border-t" : "border-t bg-muted/40 text-muted-foreground"}>
                  <td className={`${TD} whitespace-nowrap font-mono text-xs`}>{r.code}</td>
                  <td className={TD}>
                    {r.name}
                    {r.priceCurrency !== currency && r.qty > 0 && (
                      <span className="block text-xs text-amber-700 dark:text-amber-300">Precio de lista en {r.priceCurrency === "PEN" ? "soles" : "dólares"}: revise el P.U.</span>
                    )}
                    {r.over && <span className="block text-xs text-destructive">Máximo {fmt.qty(r.pending)} {r.unit}.</span>}
                  </td>
                  <td className={TD}>{r.unit}</td>
                  <td className={NUM}>{fmt.qty(r.pending)}</td>
                  <td className="px-3 py-1.5 text-right">
                    <CellNumber label={`Cantidad de ${r.name}`} value={lines[r.requisitionLineId]!.quantity} onChange={(v) => setLine(r.requisitionLineId, { quantity: v })} invalid={r.over} />
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <CellNumber label={`Precio unitario de ${r.name}`} value={lines[r.requisitionLineId]!.unitPrice} onChange={(v) => setLine(r.requisitionLineId, { unitPrice: v })} invalid={r.qty > 0 && (r.price < 0 || lines[r.requisitionLineId]!.unitPrice == null)} />
                  </td>
                  <td className={NUM}>{fmt.money(r.lineTotal)}</td>
                  <td className="px-2 py-1.5 text-right">
                    {r.qty > 0 ? (
                      <Button type="button" variant="ghost" size="icon" onClick={() => setLine(r.requisitionLineId, { quantity: 0 })} aria-label={`Quitar ${r.name} de la OC`} title="Quitar de esta OC">
                        <X />
                      </Button>
                    ) : (
                      <Button type="button" variant="ghost" size="sm" onClick={() => setLine(r.requisitionLineId, { quantity: r.pending })} title="Volver a incluir con el saldo pendiente">
                        Incluir
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">Para dejar un ítem para otra OC (otro proveedor), quítelo o reduzca su cantidad: el saldo sigue pendiente en la SolPed.</p>
      </Section>

      <div className="flex flex-col-reverse gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2 sm:max-w-md">
          <ActionMessage message={message} onClose={clear} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="brand" disabled={pending}>
              <FileCheck2 /> {pending ? "Emitiendo…" : "Emitir orden de compra"}
            </Button>
            <Button asChild variant="outline">
              <Link href={`/logistica/solped/${data.requisition.id}`}>Cancelar</Link>
            </Button>
          </div>
        </div>
        <dl className="min-w-64 space-y-1 rounded-lg border bg-card p-3 text-sm">
          <div className="flex justify-between gap-6">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd className="font-mono tabular-nums">{fmt.currency(subtotal, currency)}</dd>
          </div>
          <div className="flex justify-between gap-6">
            <dt className="text-muted-foreground">IGV 18 %</dt>
            <dd className="font-mono tabular-nums">{fmt.currency(tax, currency)}</dd>
          </div>
          <div className="flex justify-between gap-6 border-t pt-1 font-semibold">
            <dt>Total</dt>
            <dd className="font-mono tabular-nums">{fmt.currency(total, currency)}</dd>
          </div>
          {currency === "USD" && exchangeRate ? <p className="text-right text-xs text-muted-foreground">≈ {fmt.currency(r2(total * exchangeRate), "PEN")}</p> : null}
          <p className="text-xs text-muted-foreground">Vista previa: el servidor recalcula los importes al emitir.</p>
        </dl>
      </div>
    </form>
  );
}
