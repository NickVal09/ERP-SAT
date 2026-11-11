import Link from "next/link";
import { cn } from "@/lib/utils";

const TABS = [
  ["tdr", "TDR y visita"],
  ["presupuesto", "Presupuesto"],
  ["aprobaciones", "Aprobaciones"],
  ["fcc", "FCC"],
  ["insumos", "Insumos"],
  ["requerimiento", "Requerimiento"],
] as const;

export type QuoteTab = (typeof TABS)[number][0];

/** Navegación entre las secciones de una revisión (usable en servidor y cliente). */
export function QuoteTabs({ quoteId, active, className }: { quoteId: string; active: QuoteTab; className?: string }) {
  return (
    <nav aria-label="Secciones de la cotización" className={cn("inline-flex rounded-md border bg-background p-0.5 text-sm", className)}>
      {TABS.map(([key, label]) => (
        <Link
          key={key}
          href={`/cotizaciones/${quoteId}/${key}`}
          aria-current={active === key ? "page" : undefined}
          className={cn(
            "rounded px-3 py-1 transition-colors",
            active === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
