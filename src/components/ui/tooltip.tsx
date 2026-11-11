"use client";

import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import type { HelpText } from "@/lib/ui/help-texts";
import { cn } from "@/lib/utils";

/** Pulsación larga (táctil) que abre la ayuda, y cuánto queda visible al soltar. */
const LONG_PRESS_MS = 450;
const TOUCH_VISIBLE_MS = 6000;
const MOVE_TOLERANCE_PX = 10;

export interface HintProps {
  /** Texto de ayuda del catálogo (título opcional + explicación). */
  help?: HelpText | null;
  /** Contenido libre; se usa si no hay `help`. */
  content?: React.ReactNode;
  children: React.ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  /**
   * true: el único hijo (botón o enlace que ya recibe foco) es el disparador.
   * false (por defecto): se envuelve en un <span> enfocable, para insignias, celdas
   * o botones deshabilitados (que no reciben eventos del puntero ni foco).
   */
  asChild?: boolean;
  /** Clases del <span> envolvente (solo sin asChild). */
  className?: string;
}

/**
 * Ayuda emergente accesible: aparece al pasar el ratón (150 ms), al enfocar con
 * el teclado y con una pulsación larga en pantallas táctiles; Esc la cierra.
 * Radix enlaza el texto al disparador con aria-describedby y role="tooltip".
 */
export function Hint({ help, content, children, side = "top", align = "center", asChild = false, className }: HintProps) {
  const [open, setOpen] = React.useState(false);
  const pressTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hideTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const touchStart = React.useRef<{ x: number; y: number } | null>(null);
  const longPressed = React.useRef(false);

  React.useEffect(
    () => () => {
      clearTimeout(pressTimer.current);
      clearTimeout(hideTimer.current);
    },
    [],
  );

  const body = help ? (
    <>
      {help.title && <span className="mb-1 block font-semibold">{help.title}</span>}
      <span className="block">{help.text}</span>
      {help.note && <span className="mt-1.5 block border-t border-white/15 pt-1.5 text-slate-300">{help.note}</span>}
    </>
  ) : (
    content
  );
  if (body == null || body === "" || body === false) return <>{children}</>;

  // En pantallas angostas una ayuda a la izquierda/derecha no cabe y Radix solo la
  // corrige en vertical: pasa arriba (o abajo), donde sí se desplaza para caber.
  // Se evalúa al abrir (el contenido no existe cerrado, así que no afecta la hidratación).
  const placement =
    (side === "left" || side === "right") && typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches ? "top" : side;

  const openFromTouch = () => {
    clearTimeout(pressTimer.current);
    longPressed.current = true;
    setOpen(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setOpen(false), TOUCH_VISIBLE_MS);
  };
  const cancelPress = () => {
    clearTimeout(pressTimer.current);
    touchStart.current = null;
  };

  const touchHandlers = {
    onTouchStart: (e: React.TouchEvent) => {
      const t = e.touches[0];
      longPressed.current = false;
      touchStart.current = t ? { x: t.clientX, y: t.clientY } : null;
      clearTimeout(pressTimer.current);
      pressTimer.current = setTimeout(openFromTouch, LONG_PRESS_MS);
    },
    onTouchMove: (e: React.TouchEvent) => {
      const t = e.touches[0];
      const s = touchStart.current;
      if (t && s && Math.hypot(t.clientX - s.x, t.clientY - s.y) > MOVE_TOLERANCE_PX) cancelPress();
    },
    onTouchEnd: (e: React.TouchEvent) => {
      cancelPress();
      // Una pulsación larga solo informa: no dispara el clic del botón o enlace.
      if (longPressed.current && e.cancelable) e.preventDefault();
    },
    onTouchCancel: cancelPress,
    onContextMenu: (e: React.MouseEvent) => {
      // Android abre el menú contextual con la pulsación larga: se muestra la ayuda en su lugar.
      if (touchStart.current || longPressed.current) {
        e.preventDefault();
        if (!longPressed.current) openFromTouch();
      }
    },
    // Al levantar el dedo el navegador emite pointerleave: no debe cerrar la ayuda recién abierta.
    onPointerLeave: (e: React.PointerEvent) => {
      if (e.pointerType === "touch") e.preventDefault();
    },
  };

  const onOpenChange = (next: boolean) => {
    if (!next) {
      longPressed.current = false;
      clearTimeout(hideTimer.current);
    }
    setOpen(next);
  };

  return (
    <TooltipPrimitive.Provider delayDuration={150} skipDelayDuration={300} disableHoverableContent>
      <TooltipPrimitive.Root open={open} onOpenChange={onOpenChange}>
        <TooltipPrimitive.Trigger asChild {...touchHandlers}>
          {asChild ? (
            children
          ) : (
            <span
              tabIndex={0}
              className={cn(
                "inline-flex max-w-full cursor-help rounded-md align-middle outline-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 [@media(pointer:coarse)]:select-none",
                className,
              )}
            >
              {children}
            </span>
          )}
        </TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={placement}
            align={align}
            sideOffset={6}
            collisionPadding={8}
            className="pointer-events-none z-50 max-w-[min(20rem,calc(100vw-1rem))] animate-hint-in select-none rounded-md border border-white/10 bg-slate-900/95 p-2.5 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-white shadow-lg transition-opacity duration-150 motion-reduce:animate-none dark:border-white/20"
          >
            {body}
            <TooltipPrimitive.Arrow width={10} height={5} className="fill-slate-900/95" />
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
