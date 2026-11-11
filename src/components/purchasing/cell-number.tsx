"use client";

import * as React from "react";
import { cn, parseLocaleNumber } from "@/lib/utils";

const formatters = new Map<number, Intl.NumberFormat>();
const format = (n: number, decimals: number) => {
  let f = formatters.get(decimals);
  if (!f) formatters.set(decimals, (f = new Intl.NumberFormat("es-PE", { maximumFractionDigits: decimals, useGrouping: false })));
  return f.format(n);
};

/**
 * Número editable dentro de una celda de tabla (sin etiqueta visible: usa aria-label).
 * Acepta "1234.5", "1.234,5" o "12,5"; vacío = null.
 */
export function CellNumber({
  value,
  onChange,
  label,
  decimals = 4,
  invalid,
  disabled,
  className,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  label: string;
  decimals?: number;
  invalid?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const shown = (v: number | null) => (v == null ? "" : format(v, decimals));
  const [text, setText] = React.useState(() => shown(value));
  const [focused, setFocused] = React.useState(false);
  const [bad, setBad] = React.useState(false);

  React.useEffect(() => {
    if (!focused) {
      setText(shown(value));
      setBad(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused, decimals]);

  return (
    <input
      inputMode="decimal"
      autoComplete="off"
      aria-label={label}
      aria-invalid={invalid || bad || undefined}
      value={text}
      disabled={disabled}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        if (raw.trim() === "") {
          setBad(false);
          onChange(null);
          return;
        }
        const n = parseLocaleNumber(raw);
        setBad(n == null);
        if (n != null) onChange(n);
      }}
      className={cn(
        "h-8 w-28 rounded-md border border-input bg-background px-2 text-right font-mono text-sm tabular-nums outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
        (invalid || bad) && "border-destructive focus-visible:ring-destructive",
        className,
      )}
    />
  );
}
