"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, ClipboardList, ExternalLink, ListPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/tooltip";
import { budgetUnit, termLabel, VISIT_REQUIREMENTS, type FieldAntecedents } from "@/lib/quotes/field-antecedents";
import { TDR_TOPIC_LABEL, type TdrItem } from "@/lib/quotes/tdr-parser";
import { FIELD_VISIT_HELP, TDR_HELP } from "@/lib/ui/help-texts";
import { cn, fmt } from "@/lib/utils";

/**
 * «Antecedentes de campo (TDR y visita)»: panel plegable del editor de
 * presupuesto con lo que condiciona rendimientos y cuadrillas (permisos y
 * equipos de acceso de la última visita, plazo y condiciones del TDR) y las
 * partidas sugeridas del TDR para agregarlas al presupuesto.
 */
export function FieldAntecedentsPanel({
  quoteId,
  data,
  readOnly,
  initialOpen = false,
  initialDocId = null,
  onAddItems,
}: {
  quoteId: string;
  data: FieldAntecedents;
  readOnly: boolean;
  initialOpen?: boolean;
  initialDocId?: string | null;
  /** Agrega las partidas elegidas al presupuesto (solo revisiones editables) */
  onAddItems?: (items: TdrItem[]) => void;
}) {
  const [open, setOpen] = React.useState(initialOpen);
  const visit = data.latestVisit;
  const term = termLabel(data.term);
  const href = `/cotizaciones/${quoteId}/tdr`;

  if (data.tdrCount === 0 && data.visitCount === 0) {
    return (
      <p className="flex flex-wrap items-center gap-2 rounded-md border border-dashed px-3 py-1.5 text-xs text-muted-foreground">
        <ClipboardList className="size-4" aria-hidden />
        Sin TDR ni visita técnica registrados: los rendimientos y cuadrillas se costean sin antecedentes de campo.
        <Link href={href} className="text-primary underline-offset-2 hover:underline">
          Registrar TDR o visita
        </Link>
      </p>
    );
  }

  const flags = visit ? VISIT_REQUIREMENTS.filter(([key]) => visit[key]) : [];

  return (
    <section className="rounded-md border bg-card" aria-label="Antecedentes de campo">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-1.5 text-sm font-medium">
          {open ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
          <ClipboardList className="size-4 text-muted-foreground" aria-hidden />
          Antecedentes de campo (TDR y visita)
        </button>
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          {visit &&
            (flags.length ? (
              flags.map(([key, label, help]) => (
                <Hint key={key} content={help}>
                  <Badge variant="warning">{label}</Badge>
                </Hint>
              ))
            ) : (
              <Badge variant="outline">Sin andamios, manlift, LOTO ni PETAR</Badge>
            ))}
          {term && <Badge variant="outline">Plazo TDR: {term}</Badge>}
          {data.itemGroups.length > 0 && <Badge variant="secondary">{data.itemGroups.reduce((n, g) => n + g.items.length, 0)} partidas sugeridas</Badge>}
        </div>
        <span className="ml-auto text-xs text-muted-foreground">
          {data.tdrCount} TDR · {data.visitCount} {data.visitCount === 1 ? "visita" : "visitas"}
        </span>
        <Link href={href} className="inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline">
          <ExternalLink className="size-3" aria-hidden /> Ver detalle
        </Link>
      </div>

      {open && (
        <div className="grid max-h-80 gap-4 overflow-auto border-t p-3 text-sm md:grid-cols-2 xl:grid-cols-3">
          <div className="space-y-2">
            <Hint help={FIELD_VISIT_HELP} asChild>
              <h3 className="w-fit cursor-help text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {visit ? `Última visita · ${fmt.date(visit.visitDate)} (Rev ${visit.revision})` : "Visita técnica"}
              </h3>
            </Hint>
            {visit ? (
              <dl className="space-y-1.5">
                <Item label="Asistió" value={visit.attendees.join(", ")} />
                <Item label="Contacto en planta" value={[visit.clientContact, visit.clientContactRole].filter(Boolean).join(" — ")} />
                <Item label="Accesibilidad" value={visit.accessibility} />
                <Item label="Interferencias" value={visit.interferences} />
                <Item label="Otros requerimientos" value={visit.otherRequirements} />
                <Item label="Observaciones" value={visit.notes} />
                {visit.photoCount > 0 && <p className="text-xs text-muted-foreground">{visit.photoCount} foto(s) en la página TDR y visita.</p>}
              </dl>
            ) : (
              <p className="text-muted-foreground">Sin visita registrada.</p>
            )}
          </div>

          <div className="space-y-2">
            <Hint help={TDR_HELP} asChild>
              <h3 className="w-fit cursor-help text-xs font-semibold uppercase tracking-wide text-muted-foreground">TDR del cliente</h3>
            </Hint>
            {data.term ? (
              <div>
                <p className="font-medium">Plazo de ejecución: {term ?? "sin días indicados"}</p>
                {data.term.text && <p className="line-clamp-3 text-xs text-muted-foreground" title={data.term.text}>«{data.term.text}»</p>}
              </div>
            ) : (
              data.tdrCount > 0 && <p className="text-muted-foreground">El TDR no indica plazo de ejecución (o no se detectó).</p>
            )}
            {data.conditions.length > 0 ? (
              <ul className="space-y-1">
                {data.conditions.slice(0, 10).map((c, i) => (
                  <li key={i} className="line-clamp-2 text-xs" title={c.text}>
                    <span className="font-medium">{TDR_TOPIC_LABEL[c.topic]}:</span> {c.text}
                  </li>
                ))}
                {data.conditions.length > 10 && (
                  <li className="text-xs">
                    <Link href={href} className="text-primary underline-offset-2 hover:underline">
                      y {data.conditions.length - 10} condición(es) más
                    </Link>
                  </li>
                )}
              </ul>
            ) : (
              data.tdrCount > 0 && <p className="text-xs text-muted-foreground">Sin condiciones comerciales registradas.</p>
            )}
            {data.tdrCount === 0 && <p className="text-muted-foreground">Sin TDR cargado.</p>}
          </div>

          {data.itemGroups.length > 0 && (
            <SuggestedItems data={data} readOnly={readOnly || !onAddItems} initialDocId={initialDocId} onAddItems={onAddItems} />
          )}
        </div>
      )}
    </section>
  );
}

const qtyFmt = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });

function Item({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="line-clamp-3 whitespace-pre-wrap" title={value}>
        {value}
      </dd>
    </div>
  );
}

function SuggestedItems({
  data,
  readOnly,
  initialDocId,
  onAddItems,
}: {
  data: FieldAntecedents;
  readOnly: boolean;
  initialDocId: string | null;
  onAddItems?: (items: TdrItem[]) => void;
}) {
  const [docId, setDocId] = React.useState(() => data.itemGroups.find((g) => g.docId === initialDocId)?.docId ?? data.itemGroups[0]!.docId);
  const group = data.itemGroups.find((g) => g.docId === docId) ?? data.itemGroups[0]!;
  const [selected, setSelected] = React.useState<Set<number>>(() => new Set());
  const all = selected.size === group.items.length;

  const choose = (id: string) => {
    setDocId(id);
    setSelected(new Set());
  };
  const toggle = (i: number) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  const add = () => {
    if (!onAddItems || selected.size === 0) return;
    onAddItems(group.items.filter((_, i) => selected.has(i)));
    setSelected(new Set());
  };

  return (
    <div className="space-y-2 md:col-span-2 xl:col-span-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Partidas sugeridas del TDR</h3>
        {data.itemGroups.length > 1 && (
          <select className="h-7 max-w-56 rounded-md border bg-background px-1 text-xs" value={group.docId} onChange={(e) => choose(e.target.value)} aria-label="TDR de origen">
            {data.itemGroups.map((g) => (
              <option key={g.docId} value={g.docId}>
                {g.fileName} (Rev {g.revision})
              </option>
            ))}
          </select>
        )}
      </div>
      {!group.reviewed && <p className="text-xs text-amber-700 dark:text-amber-300">Propuesta automática sin revisar: verifique descripciones, unidades y metrados.</p>}
      <ul className="max-h-48 space-y-0.5 overflow-auto rounded border p-1">
        {group.items.map((it, i) => {
          const unit = budgetUnit(it.unit, data.unitCodes);
          return (
            <li key={i}>
              <label className={cn("flex items-start gap-2 rounded px-1 py-0.5 text-xs", !readOnly && "cursor-pointer hover:bg-accent")}>
                {!readOnly && <input type="checkbox" className="mt-0.5 size-3.5" checked={selected.has(i)} onChange={() => toggle(i)} />}
                <span className="w-12 shrink-0 font-mono text-muted-foreground">{it.code ?? "—"}</span>
                <span className="min-w-0 flex-1">{it.description}</span>
                <span className={cn("shrink-0 font-mono", !unit.mapped && "text-amber-700 dark:text-amber-300")} title={unit.mapped ? undefined : `Unidad «${it.unit ?? "—"}» no registrada: se agregará en «${unit.code}»`}>
                  {it.quantity != null ? qtyFmt.format(it.quantity) : "—"} {it.unit ?? ""}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {!readOnly && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" className="text-xs text-primary underline-offset-2 hover:underline" onClick={() => setSelected(all ? new Set() : new Set(group.items.map((_, i) => i)))}>
            {all ? "Quitar selección" : "Seleccionar todas"}
          </button>
          <Button type="button" size="sm" variant="outline" onClick={add} disabled={selected.size === 0}>
            <ListPlus /> Agregar {selected.size || ""} al presupuesto
          </Button>
        </div>
      )}
    </div>
  );
}
