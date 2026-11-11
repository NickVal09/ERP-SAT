"use client";

import * as React from "react";
import { Ban, CheckCircle2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { textareaClass } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/action-result";
import { approveRequisitionAction, cancelPurchaseOrderAction, cancelRequisitionAction } from "@/app/(erp)/logistica/actions";

/** Anulación con motivo obligatorio: el botón abre el cuadro y pide confirmar. */
function CancelWithReason({ label, what, onConfirm, pending }: { label: string; what: string; onConfirm: (reason: string) => void; pending: boolean }) {
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const id = React.useId();
  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} className="text-destructive hover:text-destructive">
        <Ban /> {label}
      </Button>
    );
  }
  return (
    <div className="w-full space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 sm:w-96">
      <label htmlFor={id} className="block text-xs font-medium">
        Motivo de la anulación de {what}
      </label>
      <textarea id={id} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className={textareaClass} autoFocus />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={pending}>
          Volver
        </Button>
        <Button type="button" variant="destructive" size="sm" disabled={pending || reason.trim().length < 3} onClick={() => onConfirm(reason.trim())}>
          {pending ? "Anulando…" : "Confirmar anulación"}
        </Button>
      </div>
    </div>
  );
}

function useRefreshingAction() {
  const router = useRouter();
  const action = useAction();
  const run = (fn: () => Promise<ActionResult>) => action.run(fn, { onOk: () => router.refresh() });
  return { ...action, run };
}

/** Aprobar / anular una SolPed. */
export function RequisitionActions({ requisitionId, number, canApprove, canCancel }: { requisitionId: string; number: string; canApprove: boolean; canCancel: boolean }) {
  const { run, pending, message, clear } = useRefreshingAction();
  if (!canApprove && !canCancel && !message) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-start justify-end gap-2">
        {canApprove && (
          <Button type="button" variant="brand" size="sm" disabled={pending} onClick={() => run(() => approveRequisitionAction({ requisitionId }))}>
            <CheckCircle2 /> {pending ? "Aprobando…" : "Aprobar SolPed"}
          </Button>
        )}
        {canCancel && <CancelWithReason label="Anular" what={`la ${number}`} pending={pending} onConfirm={(reason) => run(() => cancelRequisitionAction({ requisitionId, reason }))} />}
      </div>
      <ActionMessage message={message} onClose={clear} />
    </div>
  );
}

/** Anular una OC emitida sin recepciones. */
export function PurchaseOrderActions({ purchaseOrderId, number, canCancel }: { purchaseOrderId: string; number: string; canCancel: boolean }) {
  const { run, pending, message, clear } = useRefreshingAction();
  if (!canCancel && !message) return null;
  return (
    <div className="space-y-2">
      {canCancel && (
        <div className="flex justify-end">
          <CancelWithReason label="Anular OC" what={`la ${number}`} pending={pending} onConfirm={(reason) => run(() => cancelPurchaseOrderAction({ purchaseOrderId, reason }))} />
        </div>
      )}
      <ActionMessage message={message} onClose={clear} />
    </div>
  );
}
