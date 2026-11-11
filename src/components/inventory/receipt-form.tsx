"use client";

import * as React from "react";
import { receiveAction } from "@/app/(erp)/almacen/recepciones/actions";
import { NUM, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { TextField } from "@/components/masters/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, fmt } from "@/lib/utils";
import type { ReceiptFormData } from "@/server/inventory/inventory.queries";
import { QtyInput } from "./qty-input";

const EPS = 1e-9;
const pendingQty = (lines: ReceiptFormData["lines"]) => Object.fromEntries(lines.map((l) => [l.id, l.pending]));

/** Recepción verificada contra la OC: cada línea admite como máximo su saldo pendiente. */
export function ReceiptForm({ po, mayCreate }: { po: ReceiptFormData; mayCreate: boolean }) {
  const [qty, setQty] = React.useState<Record<string, number>>(() => pendingQty(po.lines));
  const [guide, setGuide] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const { run, pending, message, clear } = useAction();

  // Tras registrar, la página se recarga con los nuevos saldos: se proponen otra vez los pendientes
  const linesKey = po.lines.map((l) => `${l.id}:${l.pending}`).join("|");
  React.useEffect(() => setQty(pendingQty(po.lines)), [linesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = po.lines.filter((l) => l.pending > EPS);
  const chosen = open.filter((l) => (qty[l.id] ?? 0) > 0);
  const over = chosen.filter((l) => (qty[l.id] ?? 0) > l.pending + EPS);
  const disabled = !mayCreate || !po.receivable || pending || chosen.length === 0 || over.length > 0 || !guide.trim();

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (disabled) return;
        run(
          () =>
            receiveAction({
              purchaseOrderId: po.id,
              guide: guide.trim(),
              notes: notes.trim() || null,
              lines: chosen.map((l) => ({ lineId: l.id, quantity: qty[l.id]! })),
            }),
          {
            onOk: () => {
              setGuide("");
              setNotes("");
            },
          },
        );
      }}
    >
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
              <th className={`${TH} text-right`}>P.U. ({po.currency === "USD" ? "US$" : "S/"})</th>
              <th className={`${TH} text-right`}>Recibe ahora</th>
            </tr>
          </thead>
          <tbody>
            {po.lines.map((l) => {
              const done = l.pending <= EPS;
              return (
                <tr key={l.id} className={cn("border-t", done && "text-muted-foreground")}>
                  <td className={`${TD} whitespace-nowrap font-mono text-xs`}>{l.code}</td>
                  <td className={TD}>
                    {l.name}
                    {!l.isMaterial && <p className="text-xs text-muted-foreground">Servicio / no inventariable: se registra la conformidad, sin stock.</p>}
                  </td>
                  <td className={TD}>{l.unit}</td>
                  <td className={NUM}>{fmt.qty(l.ordered)}</td>
                  <td className={NUM}>{fmt.qty(l.received)}</td>
                  <td className={cn(NUM, !done && "font-semibold")}>{fmt.qty(l.pending)}</td>
                  <td className={NUM}>{fmt.money(l.unitPrice)}</td>
                  <td className="px-3 py-1.5 text-right">
                    {done ? (
                      <Badge variant="success">Completa</Badge>
                    ) : (
                      <QtyInput label={`Cantidad recibida de ${l.code}`} value={qty[l.id] ?? 0} max={l.pending} disabled={!mayCreate || !po.receivable} onChange={(n) => setQty((q) => ({ ...q, [l.id]: n }))} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {po.receivable ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField label="Guía de remisión del proveedor" value={guide} onChange={setGuide} maxLength={60} mono placeholder="T001-000123" error={chosen.length > 0 && !guide.trim() ? "Obligatoria" : null} />
            <TextField label="Notas" value={notes} onChange={setNotes} maxLength={500} className="sm:col-span-2" placeholder="Estado de la mercadería, observaciones de la recepción…" />
          </div>
          {over.length > 0 && (
            <p className="text-sm text-destructive" role="alert">
              {over.map((l) => l.code).join(", ")}: no se puede recibir más de lo pendiente en la OC.
            </p>
          )}
          <ActionMessage message={message} onClose={clear} />
          <div className="flex flex-wrap items-center justify-end gap-3">
            <span className="text-sm text-muted-foreground">{chosen.length} línea(s) a ingresar</span>
            <Button type="submit" variant="brand" disabled={disabled}>
              {pending ? "Registrando…" : "Registrar ingreso"}
            </Button>
          </div>
          {!mayCreate && <p className="text-xs text-muted-foreground">Registrar recepciones requiere permiso de creación en Almacén.</p>}
        </>
      ) : (
        <ActionMessage message={message} onClose={clear} />
      )}
    </form>
  );
}
