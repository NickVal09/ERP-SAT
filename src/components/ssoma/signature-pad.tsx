"use client";

import * as React from "react";
import { Eraser, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn, fmt } from "@/lib/utils";

/**
 * Firma táctil: lienzo con eventos de puntero (dedo, lápiz o mouse). Entrega la
 * firma como PNG (data URL); el servidor valida que sea PNG y su tamaño.
 * El trazo es oscuro sobre fondo transparente: se muestra siempre sobre blanco.
 */
export function SignaturePad({
  onChange,
  label = "Firma",
  height = 150,
  disabled,
  className,
}: {
  onChange: (dataUrl: string | null) => void;
  label?: string;
  height?: number;
  disabled?: boolean;
  className?: string;
}) {
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const drawing = React.useRef(false);
  const last = React.useRef<{ x: number; y: number } | null>(null);
  const length = React.useRef(0);
  const [signed, setSigned] = React.useState(false);

  // Ajusta la resolución del lienzo a la pantalla (nitidez en tabletas)
  React.useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = c.clientWidth;
    c.width = Math.round(w * dpr);
    c.height = Math.round(height * dpr);
    const ctx = c.getContext("2d")!;
    ctx.scale(dpr, dpr);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = "#0b1f3a";
  }, [height]);

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    last.current = point(e);
    const ctx = canvas.current!.getContext("2d")!;
    ctx.beginPath();
    ctx.arc(last.current.x, last.current.y, 1, 0, Math.PI * 2);
    ctx.fillStyle = "#0b1f3a";
    ctx.fill();
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !last.current) return;
    const p = point(e);
    const ctx = canvas.current!.getContext("2d")!;
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    length.current += Math.hypot(p.x - last.current.x, p.y - last.current.y);
    last.current = p;
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    // Un trazo mínimo para que cuente como firma (evita toques accidentales)
    if (length.current >= 40) {
      setSigned(true);
      onChange(canvas.current!.toDataURL("image/png"));
    }
  };
  const clear = () => {
    const c = canvas.current!;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    length.current = 0;
    setSigned(false);
    onChange(null);
  };

  return (
    <div className={cn("space-y-1", className)}>
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <PenLine className="size-3.5" aria-hidden /> {label}
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={clear} disabled={disabled}>
          <Eraser /> Limpiar
        </Button>
      </div>
      <canvas
        ref={canvas}
        role="img"
        aria-label={`${label}: firme con el dedo, lápiz o mouse dentro del recuadro`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={up}
        style={{ height, touchAction: "none" }}
        className={cn(
          "block w-full cursor-crosshair rounded-md border-2 border-dashed bg-white",
          signed ? "border-emerald-500/70" : "border-input",
          disabled && "cursor-not-allowed opacity-60",
        )}
      />
      <p className="text-[11px] text-muted-foreground">{signed ? "Firma capturada." : "Firme dentro del recuadro."}</p>
    </div>
  );
}

export type SignatureValue = { signerName: string; dataUrl: string | null };

/** Nombre de quien firma + lienzo. */
export function SignatureField({
  value,
  onChange,
  label = "Firma",
  nameLabel = "Nombre de quien firma",
  disabled,
}: {
  value: SignatureValue;
  onChange: (v: SignatureValue) => void;
  label?: string;
  nameLabel?: string;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-2 rounded-md border bg-card p-3">
      <label className="block space-y-1 text-xs font-medium text-muted-foreground">
        {nameLabel}
        <Input value={value.signerName} maxLength={120} disabled={disabled} onChange={(e) => onChange({ ...value, signerName: e.target.value })} />
      </label>
      <SignaturePad label={label} disabled={disabled} onChange={(dataUrl) => onChange({ ...value, dataUrl })} />
    </div>
  );
}

/** Firma guardada (imagen sobre blanco + nombre y fecha). */
export function SignatureBox({ src, name, role, signedAt, className }: { src: string | null; name: string; role?: string; signedAt?: string | null; className?: string }) {
  return (
    <figure className={cn("rounded-md border bg-card p-2", className)}>
      <div className="flex h-20 items-center justify-center rounded bg-white">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={`Firma de ${name}`} className="max-h-20 max-w-full object-contain" />
        ) : (
          <span className="text-xs text-slate-400">Sin firma</span>
        )}
      </div>
      <figcaption className="mt-1 text-xs">
        <span className="font-medium">{name}</span>
        {role && <span className="block text-muted-foreground">{role}</span>}
        {signedAt && <span className="block text-muted-foreground">{fmt.dateTime(signedAt)}</span>}
      </figcaption>
    </figure>
  );
}
