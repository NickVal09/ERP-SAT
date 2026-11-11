"use client";

import * as React from "react";
import { cn, parseLocaleNumber } from "@/lib/utils";

const formatters = new Map<number, Intl.NumberFormat>();
function format(n: number, decimals: number) {
  let f = formatters.get(decimals);
  if (!f) {
    f = new Intl.NumberFormat("es-PE", { minimumFractionDigits: 0, maximumFractionDigits: decimals });
    formatters.set(decimals, f);
  }
  return f.format(n);
}

/** Escala para mostrar: los porcentajes viajan como fracción (0.09) y se editan como 9. */
const scale = (pct: boolean) => (pct ? 100 : 1);

export interface NumberFieldProps {
  id?: string;
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  /** Edita una fracción como porcentaje */
  percent?: boolean;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  /** Vacío = null (si no, vacío = 0) */
  nullable?: boolean;
  placeholder?: string;
  hint?: React.ReactNode;
  disabled?: boolean;
  className?: string;
}

/**
 * Campo numérico que acepta "1,234.56", "1.234,56" o "12,5" (pegado desde
 * Excel). Mientras se escribe guarda el texto; al salir lo normaliza.
 */
export function NumberField({
  id,
  label,
  value,
  onChange,
  percent = false,
  decimals = 4,
  prefix,
  suffix,
  nullable = false,
  placeholder,
  hint,
  disabled,
  className,
}: NumberFieldProps) {
  const autoId = React.useId();
  const inputId = id ?? autoId;
  const k = scale(percent);
  const shown = (v: number | null) => (v == null ? "" : format(Number((v * k).toFixed(decimals + 2)), decimals));
  const [text, setText] = React.useState(() => shown(value));
  const [focused, setFocused] = React.useState(false);
  const [invalid, setInvalid] = React.useState(false);

  // Sincroniza cambios externos (p. ej. al recargar la ficha) cuando no se está editando
  React.useEffect(() => {
    if (!focused) {
      setText(shown(value));
      setInvalid(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused, percent, decimals]);

  const commit = (raw: string) => {
    const n = parseLocaleNumber(raw);
    if (n == null) {
      if (raw.trim() === "") {
        setInvalid(false);
        onChange(nullable ? null : 0);
      } else setInvalid(true);
      return;
    }
    setInvalid(false);
    onChange(Number((n / k).toFixed(decimals + (percent ? 2 : 0) + 2)));
  };

  return (
    <div className={cn("space-y-1", className)}>
      <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <div
        className={cn(
          "flex h-9 items-center rounded-md border border-input bg-background text-sm focus-within:ring-1 focus-within:ring-ring",
          invalid && "border-destructive",
          disabled && "cursor-not-allowed opacity-60",
        )}
      >
        {prefix && <span className="pl-2.5 text-xs text-muted-foreground">{prefix}</span>}
        <input
          id={inputId}
          inputMode="decimal"
          autoComplete="off"
          value={text}
          disabled={disabled}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            setText(e.target.value);
            commit(e.target.value);
          }}
          onBlur={() => {
            setFocused(false);
          }}
          className="h-full w-full min-w-0 bg-transparent px-2.5 text-right font-mono tabular-nums outline-none disabled:cursor-not-allowed"
        />
        {(suffix || percent) && <span className="pr-2.5 text-xs text-muted-foreground">{suffix ?? "%"}</span>}
      </div>
      {invalid ? <p className="text-xs text-destructive">Número no válido.</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
