import * as React from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/** Piezas de página compartidas por Almacén, Logística, Operaciones y Dashboard (sin estado: sirven en servidor y cliente). */

/** Cabecera de tabla corporativa (azul marino). */
export const TABLE_HEAD = "bg-brand-navy text-left text-xs uppercase tracking-wide text-white";
export const TH = "px-3 py-2 font-medium";
export const TD = "px-3 py-2";
export const NUM = "whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums";

export function PageHeader({
  title,
  subtitle,
  back,
  actions,
  children,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  back?: { href: string; label: string };
  actions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="space-y-2 border-b pb-3">
      {back && (
        <Link href={back.href} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-3.5" aria-hidden /> {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold">{title}</h1>
          {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

const TONE = {
  default: "",
  good: "text-emerald-700 dark:text-emerald-300",
  warn: "text-amber-700 dark:text-amber-300",
  bad: "text-destructive",
} as const;

/** Indicador (KPI) con valor grande, etiqueta y nota opcional. */
export function StatCard({ label, value, hint, tone = "default", className }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: keyof typeof TONE; className?: string }) {
  return (
    <div className={cn("rounded-lg border bg-card p-3 shadow-sm", className)}>
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn("mt-1 font-mono text-xl font-semibold tabular-nums", TONE[tone])}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Barra de avance 0–100 % (se recorta a 100 % visualmente; el texto muestra el valor real). */
export function ProgressBar({ value, tone = "default", label }: { value: number; tone?: "default" | "warn" | "bad"; label?: string }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} aria-label={label}>
      <div className={cn("h-full rounded-full", tone === "bad" ? "bg-destructive" : tone === "warn" ? "bg-amber-500" : "bg-brand-blue")} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function EmptyRow({ colSpan, children }: { colSpan: number; children: React.ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="p-8 text-center text-muted-foreground">
        {children}
      </td>
    </tr>
  );
}

export function Section({ title, actions, children, className }: { title: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-brand-navy dark:text-brand-cyan">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}
