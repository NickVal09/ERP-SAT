"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Camera, X } from "lucide-react";
import { cn } from "@/lib/utils";

interface PhotoThumbProps {
  src: string | null;
  alt: string;
  /** Título del visor ampliado */
  caption?: string;
  className?: string;
}

/** Miniatura de la foto del equipo; al hacer clic se abre ampliada. */
export function PhotoThumb({ src, alt, caption, className }: PhotoThumbProps) {
  const [open, setOpen] = React.useState(false);
  if (!src) {
    return (
      <span className={cn("flex size-12 items-center justify-center rounded-md border border-dashed bg-muted/40 text-muted-foreground", className)} title="Sin foto">
        <Camera className="size-4" aria-hidden />
        <span className="sr-only">Sin foto</span>
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn("block size-12 overflow-hidden rounded-md border bg-muted/40 outline-none ring-offset-2 hover:ring-2 hover:ring-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue", className)}
        title="Ver foto ampliada"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- foto privada servida por la API */}
        <img src={src} alt={alt} loading="lazy" decoding="async" className="size-full object-cover" />
      </button>
      {open && <PhotoViewer src={src} alt={alt} caption={caption ?? alt} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Visor modal: Escape o clic fuera cierran. */
export function PhotoViewer({ src, alt, caption, onClose }: { src: string; alt: string; caption: string; onClose: () => void }) {
  const closeRef = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [onClose]);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={caption} className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4" onClick={onClose}>
      <figure className="relative flex max-h-full max-w-5xl flex-col gap-2" onClick={(e) => e.stopPropagation()}>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="absolute -top-2 right-0 -translate-y-full rounded-full bg-white/90 p-1.5 text-slate-900 shadow hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          title="Cerrar (Esc)"
        >
          <X className="size-4" aria-hidden />
          <span className="sr-only">Cerrar</span>
        </button>
        {/* eslint-disable-next-line @next/next/no-img-element -- foto privada servida por la API */}
        <img src={src} alt={alt} className="max-h-[80dvh] w-auto rounded-md bg-white object-contain" />
        <figcaption className="text-center text-sm text-white/90">{caption}</figcaption>
      </figure>
    </div>,
    document.body,
  );
}
