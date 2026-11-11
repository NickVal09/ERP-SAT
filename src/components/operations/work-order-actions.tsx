"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCheck, Info, Loader2, Lock, Play, Receipt, X } from "lucide-react";
import { registerInvoiceAction, workOrderStatusAction } from "@/app/(erp)/operaciones/actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Toast } from "@/components/ui/toast";
import { Hint } from "@/components/ui/tooltip";
import { CLOSE_HELP, CONCLUDE_HELP, INVOICE_FIX_HELP, INVOICE_HELP, invoicePendingLogsHelp, START_HELP } from "@/lib/ui/help-texts";

interface Props {
  workOrderId: string;
  number: string;
  status: string;
  today: string;
  /** Fin real (YYYY-MM-DD): la factura no puede ser anterior */
  actualEnd: string | null;
  invoiceRef: string | null;
  invoicedAt: string | null;
  /** Partes ENVIADOS sin revisar: no bloquean la factura, solo se avisan. */
  pendingLogs: number;
  can: { start: boolean; conclude: boolean; close: boolean; invoice: boolean };
}

/** Acciones de estado de la OT: iniciar, concluir (fecha de término), cerrar y registrar la factura. */
export function WorkOrderActions({ workOrderId, number, status, today, actualEnd, invoiceRef, invoicedAt, pendingLogs, can }: Props) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [concludeOpen, setConcludeOpen] = React.useState(false);
  const [endDate, setEndDate] = React.useState(today);

  if (!can.start && !can.conclude && !can.close && !can.invoice) return null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {can.start && (
          <Hint help={START_HELP} asChild>
            <Button size="sm" variant="brand" disabled={pending} onClick={() => run(() => workOrderStatusAction({ workOrderId, action: "INICIAR", date: today }))}>
              {pending ? <Loader2 className="animate-spin" /> : <Play />} Iniciar ejecución
            </Button>
          </Hint>
        )}
        {can.conclude && (
          <Hint help={CONCLUDE_HELP} asChild>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => setConcludeOpen(!concludeOpen)}>
              <CheckCheck /> Concluir
            </Button>
          </Hint>
        )}
        {can.close && (
          <Hint help={CLOSE_HELP} asChild>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => {
                if (!window.confirm(`¿Cerrar la ${number}? Se liberan las reservas de stock pendientes y la cotización pasa a Cerrada. No admite más partes ni despachos.`)) return;
                run(() => workOrderStatusAction({ workOrderId, action: "CERRAR" }));
              }}
            >
              <Lock /> Cerrar OT
            </Button>
          </Hint>
        )}
        {can.invoice && (
          <InvoiceButton
            workOrderId={workOrderId}
            number={number}
            status={status}
            today={today}
            actualEnd={actualEnd}
            invoiceRef={invoiceRef}
            invoicedAt={invoicedAt}
            pendingLogs={pendingLogs}
            onSaved={() => router.refresh()}
          />
        )}
      </div>

      {concludeOpen && (
        <form
          className="ml-auto flex max-w-md flex-wrap items-end gap-2 rounded-md border bg-card p-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => workOrderStatusAction({ workOrderId, action: "CONCLUIR", date: endDate }), { onOk: () => setConcludeOpen(false) });
          }}
        >
          <label className="min-w-0 flex-1 space-y-1 text-xs font-medium text-muted-foreground">
            Fecha de término real
            <Input type="date" value={endDate} max={today} onChange={(e) => setEndDate(e.target.value)} required />
          </label>
          <Hint help={CONCLUDE_HELP} asChild>
            <Button type="submit" size="sm" variant="brand" disabled={pending || !endDate}>
              {pending ? <Loader2 className="animate-spin" /> : <CheckCheck />} Concluir OT
            </Button>
          </Hint>
          <Button type="button" size="icon" variant="ghost" onClick={() => setConcludeOpen(false)} aria-label="Cancelar">
            <X />
          </Button>
        </form>
      )}

      <ActionMessage message={message} onClose={clear} className="ml-auto max-w-xl" />
    </div>
  );
}

const INVOICE_RE = /^[A-Z0-9][A-Z0-9-]{2,39}$/;

/**
 * Registrar / corregir la factura en una ventana modal: el botón que abre no guarda ni cierra;
 * se confirma con «Registrar factura» dentro del modal. Si falla, el modal queda abierto con el error.
 */
function InvoiceButton(props: {
  workOrderId: string;
  number: string;
  status: string;
  today: string;
  actualEnd: string | null;
  invoiceRef: string | null;
  invoicedAt: string | null;
  pendingLogs: number;
  onSaved: () => void;
}) {
  const { workOrderId, number, status, today, actualEnd, invoiceRef, invoicedAt, pendingLogs, onSaved } = props;
  const { run, pending, message, clear } = useAction();
  const [open, setOpen] = React.useState(false);
  const [ref, setRef] = React.useState(invoiceRef ?? "");
  const [date, setDate] = React.useState(invoicedAt ?? today);
  const [saved, setSaved] = React.useState<{ n: number; text: string } | null>(null);

  const normalized = ref.trim().toUpperCase();
  const refOk = INVOICE_RE.test(normalized);
  const dateOk = !!date && date <= today && (!actualEnd || date >= actualEnd);
  const fixing = !!invoiceRef;
  const pendingHelp = pendingLogs > 0 ? invoicePendingLogsHelp(pendingLogs) : null;

  const openModal = () => {
    setRef(invoiceRef ?? "");
    setDate(invoicedAt ?? today);
    clear();
    setOpen(true);
  };

  return (
    <>
      <Hint help={fixing ? INVOICE_FIX_HELP : INVOICE_HELP} side="bottom" align="end" asChild>
        <Button size="sm" variant={fixing ? "outline" : "brand"} onClick={openModal}>
          <Receipt /> {fixing ? "Corregir factura" : "Registrar factura"}
        </Button>
      </Hint>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        busy={pending}
        title={`${fixing ? "Corregir factura" : "Registrar factura"} · ${number}`}
        description={fixing ? "Corrija el número o la fecha del comprobante. El cambio queda en la auditoría." : "Comprobante electrónico emitido al cliente por esta orden de trabajo."}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!refOk || !dateOk) return;
            run(() => registerInvoiceAction({ workOrderId, invoiceRef: normalized, invoicedAt: date }), {
              onOk: (res) => {
                setOpen(false);
                setSaved({ n: Date.now(), text: res.message ?? `Factura ${normalized} registrada.` });
                onSaved();
              },
            });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
            <label className="space-y-1 text-sm font-medium">
              N.° de factura
              <Input
                value={ref}
                maxLength={40}
                placeholder="F001-00001234"
                autoFocus
                autoComplete="off"
                className="font-mono uppercase"
                aria-invalid={ref !== "" && !refOk}
                onChange={(e) => setRef(e.target.value)}
                required
              />
              <span className="block text-xs font-normal text-muted-foreground">Serie y número, p. ej. F001-00001234.</span>
            </label>
            <label className="space-y-1 text-sm font-medium">
              Fecha de emisión
              <Input type="date" value={date} min={actualEnd ?? undefined} max={today} onChange={(e) => setDate(e.target.value)} required />
            </label>
          </div>

          {!fixing && (
            <p className="flex gap-2 rounded-md border border-sky-500/30 bg-sky-500/10 p-2.5 text-xs text-sky-900 dark:text-sky-100">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                La OT y su cotización pasarán a <strong>«Facturada»</strong>, el estado final del ciclo.
                {status === "TERMINADA" && " Como la OT está solo concluida, también se cierra: se liberan sus reservas de stock y ya no admite partes ni despachos."}
              </span>
            </p>
          )}
          {pendingHelp && (
            <p className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-900 dark:text-amber-100">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                <strong>{pendingHelp.note}</strong> {pendingHelp.text}
              </span>
            </p>
          )}

          <ActionMessage message={message?.kind === "error" ? message : null} onClose={clear} />

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" variant="brand" disabled={pending || !refOk || !dateOk}>
              {pending ? <Loader2 className="animate-spin" /> : <Receipt />} {fixing ? "Guardar corrección" : "Registrar factura"}
            </Button>
          </div>
        </form>
      </Modal>

      {saved && <Toast key={saved.n} title="Factura registrada exitosamente" description={saved.text} />}
    </>
  );
}
