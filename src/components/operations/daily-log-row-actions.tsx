"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, MessageSquareWarning, Pencil, Trash2 } from "lucide-react";
import { deleteDailyLogAction, reviewDailyLogAction } from "@/app/(erp)/operaciones/actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { textareaClass } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";

/** Modificar / aprobar / observar / eliminar un parte diario (tabla del panel de la OT y detalle del parte). */
export function DailyLogRowActions({
  dailyLogId,
  label,
  canApprove,
  canDelete,
  approveBlockedReason,
  layout = "row",
  redirectTo,
  editHref,
  editTitle,
}: {
  dailyLogId: string;
  label: string;
  canApprove: boolean;
  canDelete: boolean;
  /** Motivo por el que no puede revisar (p. ej. lo registró la misma persona) */
  approveBlockedReason?: string | null;
  layout?: "row" | "panel";
  /** Al eliminar, navegar aquí (p. ej. el panel de la OT desde el detalle del parte) */
  redirectTo?: string;
  /** Enlace a «Modificar» (parte no aprobado y usuario habilitado); null = sin botón */
  editHref?: string | null;
  editTitle?: string;
}) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [observing, setObserving] = React.useState(false);
  const [note, setNote] = React.useState("");
  if (!canApprove && !canDelete && !editHref) return null;
  const blocked = !!approveBlockedReason;

  return (
    <div className={layout === "row" ? "flex flex-col items-end gap-1" : "space-y-2"}>
      <div className={layout === "row" ? "flex justify-end gap-1" : "flex flex-wrap gap-2"}>
        {editHref && (
          <Button asChild size="sm" variant="outline" title={editTitle ?? "Modificar: corregir textos, horas, recursos y fotos antes de la aprobación"}>
            <Link href={editHref} aria-label={`Modificar el parte del ${label}`}>
              <Pencil /> Modificar
            </Link>
          </Button>
        )}
        {canApprove && (
          <>
            <Button
              size="sm"
              variant={layout === "panel" ? "brand" : "outline"}
              disabled={pending || blocked}
              title={approveBlockedReason ?? "Aprobar: cuenta en la Curva S, genera la salida de materiales y el tareo"}
              onClick={() => {
                if (!window.confirm(`¿Aprobar el parte del ${label}? Desde ese momento cuenta en el avance y la Curva S, y se registran la salida de materiales y la asistencia.`)) return;
                run(() => reviewDailyLogAction({ dailyLogId, decision: "APROBAR", note: null }));
              }}
            >
              {pending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Aprobar
            </Button>
            <Button size="sm" variant="outline" disabled={pending || blocked} title={approveBlockedReason ?? "Devolver al supervisor con una observación"} onClick={() => setObserving((v) => !v)}>
              <MessageSquareWarning /> Observar
            </Button>
          </>
        )}
        {canDelete && (
          <Button
            size={layout === "row" ? "icon" : "sm"}
            variant="ghost"
            disabled={pending}
            title="Eliminar el parte"
            aria-label={`Eliminar el parte del ${label}`}
            onClick={() => {
              if (!window.confirm(`¿Eliminar el parte del ${label}? También se borran sus fotos.`)) return;
              run(() => deleteDailyLogAction(dailyLogId), { onOk: () => redirectTo && router.push(redirectTo) });
            }}
          >
            <Trash2 className="text-destructive" />
            {layout === "panel" && "Eliminar"}
          </Button>
        )}
      </div>
      {observing && (
        <div className="w-full max-w-md space-y-1.5 text-left">
          <textarea
            className={textareaClass}
            rows={3}
            maxLength={2000}
            placeholder="Qué debe corregir el supervisor (metrado, horas, fotos…)"
            aria-label="Observación para el supervisor"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="ghost" onClick={() => setObserving(false)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pending || note.trim().length < 5}
              onClick={() => run(() => reviewDailyLogAction({ dailyLogId, decision: "OBSERVAR", note }), { onOk: () => setObserving(false) })}
            >
              Devolver con observación
            </Button>
          </div>
        </div>
      )}
      <ActionMessage message={message} onClose={clear} className={layout === "row" ? "max-w-xs text-xs" : undefined} />
    </div>
  );
}
