"use client";

import * as React from "react";
import { CheckCircle2, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Aviso flotante breve (esquina inferior derecha) que se cierra solo.
 * `clearParam` quita ese parámetro de la URL (p. ej. «creada») para que
 * recargar la página no repita el aviso.
 */
export function Toast({
  title,
  description,
  clearParam,
  duration = 6000,
}: {
  title: string;
  description?: React.ReactNode;
  clearParam?: string;
  duration?: number;
}) {
  const [open, setOpen] = React.useState(true);

  React.useEffect(() => {
    if (clearParam) {
      const url = new URL(window.location.href);
      if (url.searchParams.has(clearParam)) {
        url.searchParams.delete(clearParam);
        window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
      }
    }
    const t = window.setTimeout(() => setOpen(false), duration);
    return () => window.clearTimeout(t);
  }, [clearParam, duration]);

  if (!open) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "fixed bottom-4 right-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] items-start gap-3 rounded-lg border border-l-4 border-l-brand-cyan bg-card p-3 text-sm shadow-lg",
      )}
    >
      <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        {description && <p className="text-muted-foreground">{description}</p>}
      </div>
      <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar aviso" className="opacity-60 hover:opacity-100">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
