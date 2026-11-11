import { cn } from "@/lib/utils";
import { STOCK_STATE_CLASS, STOCK_STATE_LABEL, stockStatus, type MaterialStock } from "@/lib/inventory/stock-status";

const q2 = new Intl.NumberFormat("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

interface StockBadgeProps {
  /** Cantidad que requiere la cotización (todas las partidas) */
  required: number;
  stock: MaterialStock | undefined;
  unit?: string;
  className?: string;
  /** Muestra físico / disponible en la misma línea (pestaña Requerimiento la tiene en columnas) */
  showFigures?: boolean;
}

/** Semáforo de almacén: 🟢 En stock · 🟡 Stock parcial (falta X) · 🔴 Por comprar X. */
export function StockBadge({ required, stock, unit = "", className, showFigures }: StockBadgeProps) {
  const physical = stock?.physical ?? 0;
  const available = stock?.available ?? 0;
  const { state, shortfall } = stockStatus(required, available);
  const cls = STOCK_STATE_CLASS[state];
  const u = unit ? ` ${unit}` : "";
  const title =
    `Requerido en la cotización: ${q2.format(required)}${u}\n` +
    `Stock físico: ${q2.format(physical)}${u}\n` +
    `Disponible (físico − reservas de otras OT): ${q2.format(available)}${u}` +
    (shortfall > 0 ? `\nSolicitar a Logística: ${q2.format(shortfall)}${u}` : "");
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap text-[11px] leading-tight", cls.text, className)} title={title}>
      <span className={cn("size-2 shrink-0 rounded-full", cls.dot)} aria-hidden />
      {STOCK_STATE_LABEL[state]}
      {shortfall > 0 && <span className="font-mono tabular-nums">{state === "PARCIAL" ? `· faltan ${q2.format(shortfall)}` : q2.format(shortfall)}</span>}
      {showFigures && (
        <span className="text-muted-foreground">
          · fís. {q2.format(physical)} · disp. {q2.format(available)}
        </span>
      )}
    </span>
  );
}
