"use client";

import * as React from "react";
import Link from "next/link";
import { ClipboardList, FileSearch, Info, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Hint } from "@/components/ui/tooltip";
import { QuoteTabs } from "@/components/quotes/quote-tabs";
import { STATUS_LABEL } from "@/lib/labels";
import { FIELD_VISIT_HELP, QUOTE_STATUS_HELP, TDR_HELP } from "@/lib/ui/help-texts";
import { cn } from "@/lib/utils";
import type { TdrPageData } from "@/server/quotes/antecedents.queries";
import { FieldVisitSection } from "./field-visit-section";
import { TdrSection } from "./tdr-section";

type Section = "tdr" | "visita";

/**
 * «TDR y visita»: antecedentes técnicos de la cotización. Los TDR del cliente
 * (con su análisis asistido) y las visitas técnicas se registran en una
 * revisión y se ven en todas las del mismo código.
 */
export function TdrWorkspace({ data, initialSection }: { data: TdrPageData; initialSection: Section }) {
  const { quote } = data;
  const [section, setSection] = React.useState<Section>(initialSection);

  const select = (s: Section) => {
    setSection(s);
    // Conserva la sección al recargar o compartir el enlace (sin navegar)
    const url = new URL(window.location.href);
    if (s === "visita") url.searchParams.set("seccion", "visita");
    else url.searchParams.delete("seccion");
    window.history.replaceState(window.history.state, "", url);
  };

  const tabs: [Section, string, React.ReactNode, number][] = [
    ["tdr", "TDR del cliente", <FileSearch key="i" className="size-4" aria-hidden />, data.docs.length],
    ["visita", "Visita en campo", <ClipboardList key="i" className="size-4" aria-hidden />, data.visits.length],
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-10">
      <header className="space-y-3 border-b pb-4">
        <QuoteTabs quoteId={quote.id} active="tdr" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-lg font-semibold">
              {quote.code} <span className="text-muted-foreground">Rev {quote.revision}</span>
            </h1>
            <Hint help={QUOTE_STATUS_HELP[quote.status]} side="bottom">
              <Badge variant="outline">{STATUS_LABEL[quote.status]}</Badge>
            </Hint>
          </div>
          <p className="text-sm text-muted-foreground">
            {quote.title} · {quote.clientName}
          </p>
        </div>
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Antecedentes técnicos para costear rendimientos y cuadrillas. Se comparten entre todas las revisiones de {quote.code} y se muestran en el
          presupuesto (panel «Antecedentes de campo»).
        </p>
      </header>

      {data.latest ? (
        <div role="status" className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <Lock className="size-4 shrink-0" aria-hidden />
          <span>
            Esta revisión fue reemplazada por la Rev {data.latest.revision}: aquí solo se consultan los antecedentes.{" "}
            <Link className="underline underline-offset-2" href={`/cotizaciones/${data.latest.id}/tdr${section === "visita" ? "?seccion=visita" : ""}`}>
              Registrar o corregir en la Rev {data.latest.revision}
            </Link>
          </span>
        </div>
      ) : (
        !data.canEdit && (
          <p role="status" className="rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
            Solo lectura: su rol no tiene permiso para registrar TDR ni visitas técnicas.
          </p>
        )
      )}

      <div className="flex gap-1 border-b" role="tablist" aria-label="Antecedentes">
        {tabs.map(([key, label, icon, count]) => (
          <Hint key={key} help={key === "tdr" ? TDR_HELP : FIELD_VISIT_HELP} side="bottom" asChild>
            <button
              type="button"
              role="tab"
              aria-selected={section === key}
              onClick={() => select(key)}
              className={cn(
                "-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-1.5 text-sm",
                section === key ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {icon} {label}
              <span className="rounded bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{count}</span>
            </button>
          </Hint>
        ))}
      </div>

      {section === "tdr" ? <TdrSection data={data} /> : <FieldVisitSection data={data} />}
    </div>
  );
}
