"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Ban, CheckCheck, Loader2, PenLine } from "lucide-react";
import { closePermitAction, signPermitAction } from "@/app/(erp)/ssoma/actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { textareaClass } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";
import { SignatureField, type SignatureValue } from "./signature-pad";

type Role = "SUPERVISOR_SSOMA" | "RESIDENTE";

/** Casillero de firma de un PETAR (supervisor SSOMA o residente). */
export function PermitSignSlot({ permitId, role, label, defaultName }: { permitId: string; role: Role; label: string; defaultName: string }) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [open, setOpen] = React.useState(false);
  const [sig, setSig] = React.useState<SignatureValue>({ signerName: defaultName, dataUrl: null });
  if (!open)
    return (
      <Button type="button" variant="brand" size="sm" onClick={() => setOpen(true)}>
        <PenLine /> Firmar como {label.toLowerCase()}
      </Button>
    );
  return (
    <div className="space-y-2">
      <SignatureField value={sig} onChange={setSig} label={`Firma del ${label.toLowerCase()}`} />
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          variant="brand"
          disabled={pending || !sig.dataUrl || sig.signerName.trim().length < 3}
          onClick={() => run(() => signPermitAction({ permitId, role, signature: { signerName: sig.signerName, dataUrl: sig.dataUrl } }), { onOk: () => router.refresh() })}
        >
          {pending ? <Loader2 className="animate-spin" /> : <CheckCheck />} Registrar firma
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancelar
        </Button>
      </div>
      <ActionMessage message={message} onClose={clear} />
    </div>
  );
}

/** Cierre (trabajo terminado) o anulación del PETAR. */
export function PermitCloseActions({ permitId, status }: { permitId: string; status: string }) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [mode, setMode] = React.useState<"CERRAR" | "ANULAR" | null>(null);
  const [note, setNote] = React.useState("");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {status === "AUTORIZADO" && (
          <Button type="button" size="sm" variant="outline" onClick={() => setMode("CERRAR")}>
            <CheckCheck /> Cerrar (trabajo terminado)
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={() => setMode("ANULAR")}>
          <Ban /> Anular
        </Button>
      </div>
      {mode && (
        <div className="space-y-2 rounded-md border bg-card p-3">
          <label className="block space-y-1 text-xs font-medium text-muted-foreground">
            {mode === "CERRAR" ? "Observaciones del cierre (área limpia y ordenada, bloqueos retirados…)" : "Motivo de la anulación *"}
            <textarea className={textareaClass} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={mode === "ANULAR" ? "destructive" : "brand"}
              disabled={pending || (mode === "ANULAR" && note.trim().length < 5)}
              onClick={() => run(() => closePermitAction({ permitId, action: mode, note: note.trim() || null }), { onOk: () => router.refresh() })}
            >
              {pending && <Loader2 className="animate-spin" />} {mode === "CERRAR" ? "Cerrar PETAR" : "Anular PETAR"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setMode(null)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
      <ActionMessage message={message} onClose={clear} />
    </div>
  );
}
