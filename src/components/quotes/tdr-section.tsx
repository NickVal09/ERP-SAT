"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, ExternalLink, FilePlus2, FileText, ListPlus, Loader2, Plus, Save, Trash2, Upload } from "lucide-react";
import { deleteTdrAction, saveTdrAnalysisAction, uploadTdrAction } from "@/app/(erp)/cotizaciones/[quoteId]/tdr/actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { selectClass, textareaClass } from "@/components/masters/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Hint } from "@/components/ui/tooltip";
import { TDR_PARSE_STATUS_LABEL } from "@/lib/labels";
import { TDR_TOPIC_LABEL, TDR_TOPICS, type TdrTopic } from "@/lib/quotes/tdr-parser";
import { TDR_ADD_TO_BUDGET_HELP, TDR_REVIEW_HELP } from "@/lib/ui/help-texts";
import { cn, fmt, parseLocaleNumber, uid } from "@/lib/utils";
import type { TdrAnalysisInput } from "@/lib/validation/tdr";
import type { TdrPageData } from "@/server/quotes/antecedents.queries";

const ACCEPT = ".pdf,.docx,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MAX_MB = 25;

type Doc = TdrPageData["docs"][number];

export function TdrSection({ data }: { data: TdrPageData }) {
  return (
    <div className="space-y-4">
      {data.canEdit && <TdrUpload quoteId={data.quote.id} />}
      {data.docs.length === 0 ? (
        <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          Aún no hay TDR cargados para {data.quote.code}.
          {data.canEdit && " Cargue el PDF, Word o Excel que entregó el cliente: el sistema propondrá partidas, plazo y condiciones para que las revise."}
        </p>
      ) : (
        data.docs.map((doc, i) => <TdrDocCard key={doc.id} doc={doc} data={data} defaultOpen={i === 0} />)
      )}
    </div>
  );
}

function TdrUpload({ quoteId }: { quoteId: string }) {
  const { run, pending, message, clear, setMessage } = useAction();
  const formRef = React.useRef<HTMLFormElement>(null);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) {
      setMessage({ kind: "error", text: "Seleccione el TDR (PDF, Word o Excel)." });
      return;
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      setMessage({ kind: "error", text: `El archivo pesa ${(file.size / 1024 / 1024).toFixed(1)} MB; el máximo es ${MAX_MB} MB.` });
      return;
    }
    form.set("quoteId", quoteId);
    run(() => uploadTdrAction(form), { onOk: () => formRef.current?.reset() });
  };

  return (
    <form ref={formRef} onSubmit={submit} className="space-y-2 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-64 flex-1 space-y-1 text-xs font-medium">
          TDR del cliente (PDF, Word .docx o Excel .xlsx · máx. {MAX_MB} MB)
          <Input name="file" type="file" required accept={ACCEPT} className="h-9 py-1.5 text-xs" disabled={pending} />
        </label>
        <Button type="submit" variant="brand" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Upload />} {pending ? "Leyendo el documento…" : "Cargar y analizar"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Se reconocen tablas con columnas Descripción / Und. / Metrado (o Cantidad), líneas numeradas (1.01, 2.3.1) con unidad y metrado al final, el plazo de
        ejecución y las condiciones comerciales. Un PDF escaneado se guarda solo como adjunto.
      </p>
      <ActionMessage message={message} onClose={clear} />
    </form>
  );
}

// -----------------------------------------------------------------------------
//  Documento y su análisis
// -----------------------------------------------------------------------------

type ItemRow = { key: string; code: string; description: string; unit: string; quantity: string };
type CondRow = { key: string; topic: TdrTopic; text: string };

const qtyText = (n: number | null) => (n == null ? "" : String(Number(n.toFixed(4))));

function toRows(doc: Doc) {
  const a = doc.analysis;
  return {
    items: a.items.map((i) => ({ key: uid("it"), code: i.code ?? "", description: i.description, unit: i.unit ?? "", quantity: qtyText(i.quantity) })),
    termDays: a.term?.days != null ? String(a.term.days) : "",
    termType: (a.term?.dayType ?? "") as "" | "CALENDARIO" | "HABILES",
    termText: a.term?.text ?? "",
    conditions: a.conditions.map((c) => ({ key: uid("cd"), topic: c.topic, text: c.text })),
  };
}

const STATUS_VARIANT = { PROCESADO: "success", SIN_TEXTO: "warning", ERROR: "destructive" } as const;

function TdrDocCard({ doc, data, defaultOpen }: { doc: Doc; data: TdrPageData; defaultOpen: boolean }) {
  const [open, setOpen] = React.useState(defaultOpen);
  const [initial] = React.useState(() => toRows(doc));
  const [items, setItems] = React.useState<ItemRow[]>(initial.items);
  const [termDays, setTermDays] = React.useState(initial.termDays);
  const [termType, setTermType] = React.useState(initial.termType);
  const [termText, setTermText] = React.useState(initial.termText);
  const [conditions, setConditions] = React.useState<CondRow[]>(initial.conditions);
  const [dirty, setDirty] = React.useState(false);
  const { run, pending, message, clear, setMessage } = useAction();
  const del = useAction();
  const readOnly = !data.canEdit;
  const unitCodes = React.useMemo(() => new Set(data.units.map((u) => u.code)), [data.units]);

  // Tras guardar llega el análisis revisado (otra fecha de revisión): se recarga el
  // formulario. Otras recargas (p. ej. al cargar otro TDR) no pisan lo que se edita.
  const version = doc.analysis.reviewedAt ?? "";
  const [seenVersion, setSeenVersion] = React.useState(version);
  if (seenVersion !== version) {
    const next = toRows(doc);
    setSeenVersion(version);
    setItems(next.items);
    setTermDays(next.termDays);
    setTermType(next.termType);
    setTermText(next.termText);
    setConditions(next.conditions);
    setDirty(false);
  }

  const touch = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setDirty(true);
  };
  const setItem = (key: string, patch: Partial<ItemRow>) => {
    setItems((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setDirty(true);
  };
  const setCond = (key: string, patch: Partial<CondRow>) => {
    setConditions((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setDirty(true);
  };

  const save = () => {
    const bad = items.find((r) => r.quantity.trim() && parseLocaleNumber(r.quantity) == null);
    if (bad) {
      setMessage({ kind: "error", text: `Metrado inválido en «${bad.description || bad.code}»: escriba un número (p. ej. 120.50).` });
      return;
    }
    const days = termDays.trim() ? parseLocaleNumber(termDays) : null;
    if (termDays.trim() && (days == null || !Number.isInteger(days) || days < 1)) {
      setMessage({ kind: "error", text: "El plazo de ejecución va en días enteros (p. ej. 30)." });
      return;
    }
    const analysis: TdrAnalysisInput = {
      items: items
        .filter((r) => r.description.trim() || r.quantity.trim())
        .map((r) => ({ code: r.code.trim() || null, description: r.description.trim(), unit: r.unit.trim() || null, quantity: r.quantity.trim() ? parseLocaleNumber(r.quantity) : null })),
      term: days != null || termText.trim() ? { days, dayType: termType || null, text: termText.trim() } : null,
      conditions: conditions.filter((c) => c.text.trim()).map((c) => ({ topic: c.topic, text: c.text.trim() })),
    };
    run(() => saveTdrAnalysisAction({ quoteId: data.quote.id, tdrId: doc.id, analysis }));
  };

  const remove = () => {
    if (!window.confirm(`¿Eliminar el TDR «${doc.fileName}» y su análisis? El archivo se borra del servidor; la auditoría conserva su huella.`)) return;
    del.run(() => deleteTdrAction({ quoteId: data.quote.id, tdrId: doc.id }));
  };

  const reviewed = doc.analysis.reviewedAt;

  return (
    <article className="overflow-hidden rounded-lg border bg-card">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/30 px-3 py-2">
        <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex min-w-0 items-center gap-1.5 text-left font-medium" aria-expanded={open}>
          {open ? <ChevronDown className="size-4 shrink-0" aria-hidden /> : <ChevronRight className="size-4 shrink-0" aria-hidden />}
          <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="truncate">{doc.fileName}</span>
        </button>
        <a href={`/api/tdr/${doc.id}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline">
          <ExternalLink className="size-3" aria-hidden /> {doc.mimeType === "application/pdf" ? "Abrir" : "Descargar"} ({(doc.sizeBytes / 1024 / 1024).toFixed(1)} MB)
        </a>
        <Badge variant={STATUS_VARIANT[doc.parseStatus]}>{TDR_PARSE_STATUS_LABEL[doc.parseStatus]}</Badge>
        {!doc.thisRevision && <Badge variant="secondary">Cargado en la Rev {doc.revision}</Badge>}
        <Hint help={TDR_REVIEW_HELP}>
          {reviewed ? (
            <Badge variant="outline">Revisado{doc.analysis.reviewedBy ? ` por ${doc.analysis.reviewedBy}` : ""} · {fmt.dateTime(reviewed)}</Badge>
          ) : (
            <Badge variant="warning">Propuesta sin revisar</Badge>
          )}
        </Hint>
        <span className="ml-auto text-xs text-muted-foreground">
          {doc.uploadedBy} · {fmt.dateTime(doc.createdAt)}
        </span>
        {data.canEdit && (
          <Button type="button" size="icon" variant="ghost" onClick={remove} disabled={del.pending} aria-label={`Eliminar el TDR ${doc.fileName}`} title="Eliminar TDR">
            {del.pending ? <Loader2 className="animate-spin" /> : <Trash2 />}
          </Button>
        )}
      </header>
      <ActionMessage message={del.message} onClose={del.clear} className="m-3" />

      {open && (
        <div className="space-y-5 p-3">
          {doc.parseMessage && <p className={cn("text-sm", doc.parseStatus === "PROCESADO" ? "text-muted-foreground" : "text-amber-700 dark:text-amber-300")}>{doc.parseMessage}</p>}

          {/* Plazo */}
          <section className="space-y-2" aria-labelledby={`plazo-${doc.id}`}>
            <h3 id={`plazo-${doc.id}`} className="text-sm font-semibold">
              Plazo de ejecución
            </h3>
            <div className="grid gap-2 sm:grid-cols-[8rem_10rem_1fr]">
              <label className="space-y-1 text-xs font-medium text-muted-foreground">
                Días
                <Input inputMode="numeric" value={termDays} onChange={(e) => touch(setTermDays)(e.target.value)} disabled={readOnly} placeholder="30" className="font-mono" />
              </label>
              <label className="space-y-1 text-xs font-medium text-muted-foreground">
                Tipo
                <select className={selectClass} value={termType} onChange={(e) => touch(setTermType)(e.target.value as typeof termType)} disabled={readOnly}>
                  <option value="">Sin indicar</option>
                  <option value="CALENDARIO">Calendario</option>
                  <option value="HABILES">Hábiles</option>
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-muted-foreground">
                Texto del TDR
                <Input value={termText} onChange={(e) => touch(setTermText)(e.target.value)} disabled={readOnly} maxLength={500} placeholder="El plazo de ejecución será de 30 días calendario…" />
              </label>
            </div>
          </section>

          {/* Partidas */}
          <section className="space-y-2" aria-labelledby={`partidas-${doc.id}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id={`partidas-${doc.id}`} className="text-sm font-semibold">
                Partidas sugeridas ({items.length})
              </h3>
              {!readOnly && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setItems((l) => [...l, { key: uid("it"), code: "", description: "", unit: "und", quantity: "" }]);
                    setDirty(true);
                  }}
                >
                  <Plus /> Partida
                </Button>
              )}
            </div>
            {items.length === 0 ? (
              <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
                No se reconocieron partidas.{!readOnly && " Agréguelas a mano si el TDR las lista (ítem, descripción, unidad y metrado)."}
              </p>
            ) : (
              <div className="max-h-[28rem] overflow-auto rounded-md border">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="sticky top-0 bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="w-24 px-2 py-1.5 font-medium">Ítem</th>
                      <th className="px-2 py-1.5 font-medium">Descripción</th>
                      <th className="w-24 px-2 py-1.5 font-medium">Und.</th>
                      <th className="w-32 px-2 py-1.5 text-right font-medium">Metrado</th>
                      {!readOnly && <th className="w-10" aria-label="Quitar" />}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((r, i) => {
                      const unknownUnit = r.unit.trim() !== "" && !unitCodes.has(r.unit.trim());
                      return (
                        <tr key={r.key} className="border-t">
                          <td className="px-1 py-1">
                            <Input value={r.code} onChange={(e) => setItem(r.key, { code: e.target.value })} disabled={readOnly} maxLength={20} className="h-8 font-mono text-xs" aria-label={`Ítem de la partida ${i + 1}`} />
                          </td>
                          <td className="px-1 py-1">
                            <Input value={r.description} onChange={(e) => setItem(r.key, { description: e.target.value })} disabled={readOnly} maxLength={500} className="h-8" aria-label={`Descripción de la partida ${i + 1}`} />
                          </td>
                          <td className="px-1 py-1">
                            <Input
                              value={r.unit}
                              list={`units-${doc.id}`}
                              onChange={(e) => setItem(r.key, { unit: e.target.value })}
                              disabled={readOnly}
                              maxLength={20}
                              className={cn("h-8 font-mono text-xs", unknownUnit && "border-amber-500")}
                              title={unknownUnit ? "Unidad no registrada en Maestros: al pasar al presupuesto se usará «und»." : undefined}
                              aria-label={`Unidad de la partida ${i + 1}`}
                            />
                          </td>
                          <td className="px-1 py-1">
                            <Input value={r.quantity} onChange={(e) => setItem(r.key, { quantity: e.target.value })} disabled={readOnly} inputMode="decimal" className="h-8 text-right font-mono" aria-label={`Metrado de la partida ${i + 1}`} />
                          </td>
                          {!readOnly && (
                            <td className="px-1 py-1 text-center">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                aria-label={`Quitar la partida ${i + 1}`}
                                onClick={() => {
                                  setItems((l) => l.filter((x) => x.key !== r.key));
                                  setDirty(true);
                                }}
                              >
                                <Trash2 />
                              </Button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <datalist id={`units-${doc.id}`}>
                  {data.units.map((u) => (
                    <option key={u.code} value={u.code} label={u.name} />
                  ))}
                </datalist>
              </div>
            )}
          </section>

          {/* Condiciones */}
          <section className="space-y-2" aria-labelledby={`condiciones-${doc.id}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id={`condiciones-${doc.id}`} className="text-sm font-semibold">
                Condiciones comerciales que exige el cliente ({conditions.length})
              </h3>
              {!readOnly && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setConditions((l) => [...l, { key: uid("cd"), topic: "OTRO", text: "" }]);
                    setDirty(true);
                  }}
                >
                  <Plus /> Condición
                </Button>
              )}
            </div>
            {conditions.length === 0 ? (
              <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
                No se detectaron condiciones (forma de pago, adelanto, garantías, penalidades, validez, moneda, retenciones, seguros, horario…).
              </p>
            ) : (
              <ul className="space-y-2">
                {conditions.map((c, i) => (
                  <li key={c.key} className="grid gap-2 sm:grid-cols-[12rem_1fr_auto]">
                    <select
                      className={selectClass}
                      value={c.topic}
                      onChange={(e) => setCond(c.key, { topic: e.target.value as TdrTopic })}
                      disabled={readOnly}
                      aria-label={`Tema de la condición ${i + 1}`}
                    >
                      {TDR_TOPICS.map((t) => (
                        <option key={t} value={t}>
                          {TDR_TOPIC_LABEL[t]}
                        </option>
                      ))}
                    </select>
                    <textarea
                      className={textareaClass}
                      rows={2}
                      maxLength={1000}
                      value={c.text}
                      onChange={(e) => setCond(c.key, { text: e.target.value })}
                      disabled={readOnly}
                      aria-label={`Texto de la condición ${i + 1}`}
                    />
                    {!readOnly && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Quitar la condición ${i + 1}`}
                        onClick={() => {
                          setConditions((l) => l.filter((x) => x.key !== c.key));
                          setDirty(true);
                        }}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {doc.text && (
            <details className="rounded-md border">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Texto extraído del documento</summary>
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap border-t bg-muted/30 p-3 font-mono text-xs leading-relaxed">
                {doc.text}
                {doc.textTruncated && "\n[… vista recortada: consulte el archivo original …]"}
              </pre>
            </details>
          )}

          {(!readOnly || data.budgetEditable) && (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
              {dirty && <Badge variant="warning">Cambios sin guardar</Badge>}
              {data.budgetEditable && items.length > 0 && (
                <Hint help={TDR_ADD_TO_BUDGET_HELP}>
                  {dirty ? (
                    <Button type="button" variant="outline" disabled>
                      <ListPlus /> Agregar partidas al presupuesto
                    </Button>
                  ) : (
                    <Button variant="outline" asChild>
                      <Link href={`/cotizaciones/${data.quote.id}/presupuesto?antecedentes=partidas&tdr=${doc.id}`}>
                        <ListPlus /> Agregar partidas al presupuesto
                      </Link>
                    </Button>
                  )}
                </Hint>
              )}
              {!readOnly && (
                <Button type="button" onClick={save} disabled={pending || (!dirty && Boolean(reviewed))}>
                  {pending ? <Loader2 className="animate-spin" /> : reviewed ? <Save /> : <FilePlus2 />} {reviewed ? "Guardar cambios" : "Guardar revisión"}
                </Button>
              )}
            </div>
          )}
          <ActionMessage message={message} onClose={clear} />
        </div>
      )}
    </article>
  );
}
