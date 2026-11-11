"use client";

import * as React from "react";
import { cn, parseLocaleNumber } from "@/lib/utils";

const formatters = new Map<number, Intl.NumberFormat>();
function format(n: number, decimals: number) {
  if (!formatters.has(decimals)) {
    formatters.set(decimals, new Intl.NumberFormat("es-PE", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
  }
  return formatters.get(decimals)!.format(n);
}

interface NumericCellProps {
  value: number | null;
  onCommit: (value: number) => void;
  decimals?: number;
  /** El valor se guarda como fracción y se edita/muestra como % (0.03 ↔ 3) */
  percent?: boolean;
  readOnly?: boolean;
  min?: number;
  className?: string;
  "aria-label"?: string;
}

/**
 * Celda numérica tipo hoja de cálculo: muestra el valor formateado, al enfocar
 * permite editar el número crudo; Enter/Tab confirma, Escape cancela.
 * Acepta "1,234.56", "1.234,56" y "12,5".
 */
export function NumericCell({ value, onCommit, decimals = 2, percent, readOnly, min, className, ...aria }: NumericCellProps) {
  const display = value == null ? "" : percent ? value * 100 : value;
  const [draft, setDraft] = React.useState<string | null>(null);
  const editing = draft !== null;
  // Escape llama a blur() en el mismo evento: el cierre de onBlur aún ve el
  // borrador anterior, así que la cancelación se señala por ref.
  const cancelled = React.useRef(false);

  const commit = (raw: string) => {
    setDraft(null);
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    const parsed = parseLocaleNumber(raw);
    if (parsed === null) return;
    let next = percent ? parsed / 100 : parsed;
    if (min !== undefined && next < min) next = min;
    if (next !== value) onCommit(next);
  };

  if (readOnly) {
    return (
      <span className={cn("block px-2 text-right font-mono tabular-nums", className)}>
        {display === "" ? "—" : `${format(display as number, decimals)}${percent ? " %" : ""}`}
      </span>
    );
  }

  return (
    <input
      inputMode="decimal"
      aria-label={aria["aria-label"]}
      className={cn(
        "h-7 w-full rounded-sm border border-transparent bg-transparent px-2 text-right font-mono text-sm tabular-nums outline-none",
        "hover:border-input focus:border-ring focus:bg-background focus:ring-1 focus:ring-ring",
        className,
      )}
      value={editing ? draft : display === "" ? "" : `${format(display as number, decimals)}${percent ? " %" : ""}`}
      onFocus={(e) => {
        setDraft(display === "" ? "" : String(display));
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => {
        if (draft !== null || cancelled.current) commit(e.currentTarget.value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
    />
  );
}

interface TextCellProps {
  value: string;
  onCommit: (value: string) => void;
  readOnly?: boolean;
  className?: string;
  placeholder?: string;
}

export function TextCell({ value, onCommit, readOnly, className, placeholder }: TextCellProps) {
  const [draft, setDraft] = React.useState<string | null>(null);
  if (readOnly) return <span className={cn("block truncate px-2", className)}>{value}</span>;
  return (
    <input
      className={cn(
        "h-7 w-full rounded-sm border border-transparent bg-transparent px-2 text-sm outline-none",
        "hover:border-input focus:border-ring focus:bg-background focus:ring-1 focus:ring-ring",
        className,
      )}
      placeholder={placeholder}
      value={draft ?? value}
      onFocus={() => setDraft(value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft.trim() !== value) onCommit(draft.trim());
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(null);
          requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
        }
      }}
    />
  );
}
