import Link from "next/link";
import { CircleDollarSign, Wrench } from "lucide-react";
import { ProgressBar } from "@/components/erp/page-parts";
import { Badge } from "@/components/ui/badge";
import { STATUS_LABEL, WORK_ORDER_STATUS_LABEL } from "@/lib/labels";
import { PIPELINE_LABEL, type PipelineStage } from "@/lib/operations/pipeline";
import { cn, fmt } from "@/lib/utils";
import type { PipelineCard } from "@/server/dashboard.queries";

const ACCENT: Record<PipelineStage, string> = {
  COTIZADA: "border-t-slate-400",
  EN_APROBACION: "border-t-amber-500",
  APROBADA: "border-t-brand-blue",
  EN_EJECUCION: "border-t-brand-cyan",
  CONCLUIDA: "border-t-emerald-600",
};

/** Columnas del embudo de proyectos: Cotizada → En aprobación → Aprobada → En ejecución → Concluida / Facturada. */
export function PipelineBoard({ columns }: { columns: { stage: PipelineStage; cards: PipelineCard[]; amount: number }[] }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2">
      <div className="grid min-w-[1100px] grid-cols-5 gap-3">
        {columns.map(({ stage, cards, amount }) => (
          <section key={stage} aria-label={PIPELINE_LABEL[stage]} className={cn("flex flex-col rounded-lg border border-t-4 bg-muted/30", ACCENT[stage])}>
            <header className="flex items-baseline justify-between gap-2 px-3 py-2">
              <h3 className="text-sm font-semibold">
                {PIPELINE_LABEL[stage]} <span className="font-normal text-muted-foreground">({cards.length})</span>
              </h3>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">{fmt.currency(amount)}</span>
            </header>
            <ul className="flex max-h-[32rem] flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
              {cards.map((c) => (
                <li key={c.id}>
                  <Card card={c} />
                </li>
              ))}
              {cards.length === 0 && <li className="px-2 py-6 text-center text-xs text-muted-foreground">Sin proyectos</li>}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function Card({ card: c }: { card: PipelineCard }) {
  const wo = c.workOrder;
  return (
    <article className="space-y-1.5 rounded-md border bg-card p-2.5 text-sm shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <Link href={`/cotizaciones/${c.id}/aprobaciones`} className="font-mono text-xs font-medium hover:underline">
          {c.code} Rev {c.revision}
        </Link>
        <Badge variant="outline" className="shrink-0 px-1.5 text-[10px]">
          {STATUS_LABEL[c.status as keyof typeof STATUS_LABEL] ?? c.status}
        </Badge>
      </div>
      <p className="line-clamp-2 leading-snug" title={c.title}>
        {c.title}
      </p>
      <p className="truncate text-xs text-muted-foreground" title={c.client}>
        {c.client}
      </p>
      <p className="font-mono text-xs tabular-nums">{fmt.currency(c.total, c.currency)}</p>
      {wo && (
        <div className="space-y-1 border-t pt-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <Link href={`/operaciones/${wo.id}`} className="inline-flex items-center gap-1 font-mono hover:underline">
              <Wrench className="size-3" aria-hidden /> {wo.number}
            </Link>
            <span className="text-muted-foreground">{WORK_ORDER_STATUS_LABEL[wo.status] ?? wo.status}</span>
          </div>
          <div className="flex items-center gap-2">
            <ProgressBar value={wo.progress} tone={wo.cpi != null && wo.cpi < 1 ? "bad" : "default"} label={`Avance de ${wo.number}`} />
            <span className="w-10 text-right font-mono text-[11px] tabular-nums">{fmt.pct(wo.progress)}</span>
          </div>
          {wo.invoiceRef ? (
            <Badge variant="success" className="text-[10px]">
              <CircleDollarSign className="size-3" /> Facturada · {wo.invoiceRef}
            </Badge>
          ) : (
            (wo.status === "TERMINADA" || wo.status === "CERRADA") && (
              <Badge variant="warning" className="text-[10px]">
                Por facturar
              </Badge>
            )
          )}
        </div>
      )}
    </article>
  );
}
