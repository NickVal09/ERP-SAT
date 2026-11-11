"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, X } from "lucide-react";
import type { ActionResult } from "@/lib/action-result";
import { cn } from "@/lib/utils";

export type ActionMessageState = { kind: "ok" | "error"; text: string } | null;

/**
 * Ejecuta una Server Action con estado de envío y mensaje de resultado.
 *
 *   const { run, pending, message, clear } = useAction();
 *   run(() => saveAction(input), { ok: "Guardado.", onOk: (r) => router.push(...) });
 */
export function useAction() {
  const [message, setMessage] = React.useState<ActionMessageState>(null);
  const [pending, startTransition] = React.useTransition();

  const run = React.useCallback(<T extends object>(fn: () => Promise<ActionResult<T>>, opts: { ok?: string; onOk?: (res: { ok: true; message?: string } & T) => void } = {}) => {
    startTransition(async () => {
      setMessage(null);
      try {
        const res = await fn();
        if (res.ok) {
          setMessage({ kind: "ok", text: res.message ?? opts.ok ?? "Listo." });
          opts.onOk?.(res);
        } else setMessage({ kind: "error", text: res.error });
      } catch {
        setMessage({ kind: "error", text: "No se pudo completar la operación. Intente de nuevo; si persiste, avise al administrador." });
      }
    });
  }, []);

  return { run, pending, message, setMessage, clear: () => setMessage(null) };
}

/** Mensaje en línea del resultado de una acción (éxito o error). */
export function ActionMessage({ message, onClose, className }: { message: ActionMessageState; onClose?: () => void; className?: string }) {
  if (!message) return null;
  const ok = message.kind === "ok";
  return (
    <div
      role={ok ? "status" : "alert"}
      className={cn(
        "flex items-start gap-2 rounded-md border px-3 py-2 text-sm",
        ok ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200" : "border-destructive/40 bg-destructive/10 text-destructive",
        className,
      )}
    >
      {ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <p className="min-w-0 flex-1">{message.text}</p>
      {onClose && (
        <button type="button" onClick={onClose} className="opacity-70 hover:opacity-100" aria-label="Cerrar mensaje">
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}
