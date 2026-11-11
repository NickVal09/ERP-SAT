"use client";

import * as React from "react";
import { cn, parseLocaleNumber } from "@/lib/utils";

/**
 * Campo numérico compacto para celdas de tabla. Acepta "1,5", "1.234,56" o
 * "1,234.56"; vacío = null. Guarda el texto mientras se escribe.
 */
export function QtyInput({
  value,
  onChange,
  label,
  max,
  className,
  disabled,
  placeholder = "0",
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  /** Nombre accesible (la celda no tiene <label> visible) */
  label: string;
  max?: number;
  className?: string;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [text, setText] = React.useState(value == null ? "" : String(value).replace(".", ","));
  const [invalid, setInvalid] = React.useState(false);

  React.useEffect(() => {
    // Sincroniza cambios externos (p. ej. «limpiar») sin pisar lo que se escribe
    const parsed = parseLocaleNumber(text);
    if (value == null && text !== "" && parsed != null) setText("");
    else if (value != null && parsed !== value) setText(String(value).replace(".", ","));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const over = value != null && max != null && value > max;
  return (
    <input
      inputMode="decimal"
      autoComplete="off"
      aria-label={label}
      aria-invalid={invalid || over || undefined}
      disabled={disabled}
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        if (raw.trim() === "") {
          setInvalid(false);
          onChange(null);
          return;
        }
        const n = parseLocaleNumber(raw);
        setInvalid(n == null || n < 0);
        if (n != null && n >= 0) onChange(n);
      }}
      className={cn(
        "h-8 w-24 rounded-md border border-input bg-background px-2 text-right font-mono text-sm tabular-nums focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60",
        (invalid || over) && "border-destructive",
        className,
      )}
    />
  );
}
