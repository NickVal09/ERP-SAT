"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Ventana modal accesible sobre el `<dialog>` nativo: atrapa el foco, Esc la cierra y el
 * fondo queda inerte. Controlada con `open` / `onClose`.
 *
 *   <Modal open={open} onClose={() => setOpen(false)} title="Registrar factura">…</Modal>
 *
 * Nota: el diálogo vive en la capa superior del navegador, así que los Hint (tooltips en
 * portal) no se ven encima: dentro del modal use texto de ayuda en línea.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  className,
  busy = false,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** Mientras se guarda: Esc y la X no cierran (evita perder el resultado). */
  busy?: boolean;
}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const titleId = React.useId();
  const descId = React.useId();

  React.useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault(); // Esc: lo decide el componente (no cerrar a medio guardar)
        if (!busy) onClose();
      }}
      className={cn(
        "m-auto w-[min(32rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-lg border bg-card p-0 text-card-foreground shadow-xl backdrop:bg-slate-950/55 backdrop:backdrop-blur-[1px]",
        className,
      )}
    >
      {open && (
        <div className="space-y-4 p-5">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <h2 id={titleId} className="text-base font-semibold leading-tight">
                {title}
              </h2>
              {description && (
                <p id={descId} className="text-sm text-muted-foreground">
                  {description}
                </p>
              )}
            </div>
            <button type="button" onClick={onClose} disabled={busy} className="rounded-md p-1 opacity-70 hover:bg-muted hover:opacity-100 disabled:opacity-30" aria-label="Cerrar">
              <X className="size-4" aria-hidden />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
