"use client";

import * as React from "react";
import { cn, parseLocaleNumber } from "@/lib/utils";

const display = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });

/**
 * Celda numérica compacta para tablas de cantidades. Acepta "1,5" o "1.234,5";
 * vacío = 0. Se marca en rojo si supera `max` (el servidor vuelve a validar).
 */
export function QtyInput({
  value,
  onChange,
  max,
  label,
  disabled,
  className,
}: {
  value: number;
  onChange: (n: number) => void;
  max?: number;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  const [text, setText] = React.useState(value ? display.format(value) : "");
  const [focused, setFocused] = React.useState(false);
  const [invalid, setInvalid] = React.useState(false);

  React.useEffect(() => {
    if (!focused) {
      setText(value ? display.format(value) : "");
      setInvalid(false);
    }
  }, [value, focused]);

  const over = max != null && value > max + 1e-9;
  return (
    <input
      inputMode="decimal"
      autoComplete="off"
      aria-label={label}
      aria-invalid={invalid || over || undefined}
      title={over ? `Máximo ${display.format(max!)}` : undefined}
      disabled={disabled}
      value={text}
      placeholder="0"
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        setText(e.target.value);
        const n = e.target.value.trim() === "" ? 0 : parseLocaleNumber(e.target.value);
        if (n == null || n < 0) setInvalid(true);
        else {
          setInvalid(false);
          onChange(n);
        }
      }}
      className={cn(
        "h-8 w-28 rounded-md border border-input bg-background px-2 text-right font-mono text-sm tabular-nums outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        (invalid || over) && "border-destructive text-destructive",
        className,
      )}
    />
  );
}
