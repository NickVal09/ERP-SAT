"use client";

/**
 * Editor de Presupuesto y APU — hoja de cálculo inteligente.
 *
 *  ┌──────────── barra: código/rev · estado · advertencias · Actualizar precios · Guardar ───┐
 *  │  Árbol WBS (TanStack Table, editable)          │  APU de la partida seleccionada        │
 *  │  Ítem · Descripción · Und · Metrado · PU · …   │  Rendimiento · Jornada · recursos …    │
 *  ├────────────────────────────────────────────────┴────────────────────────────────────────┤
 *  │  Hoja resumen: CD · GG · Utilidad · Descuento · Valor venta · IGV · TOTAL               │
 *  └──────────────────────────────────────────────────────────────────────────────────────────┘
 *
 * Todo resultado se deriva en vivo con `calculateQuote()` (mismo motor que el
 * servidor). Las revisiones bloqueadas se muestran en solo lectura.
 */
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CopyPlus, FileDown, FilePlus2, FileSpreadsheet, FolderPlus, Lock, RefreshCw, Save } from "lucide-react";
import { QuoteTabs } from "@/components/quotes/quote-tabs";
import { FieldAntecedentsPanel } from "@/components/quotes/field-antecedents-panel";
import { budgetUnit, type FieldAntecedents } from "@/lib/quotes/field-antecedents";
import type { TdrItem } from "@/lib/quotes/tdr-parser";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { STATUS_LABEL } from "@/lib/labels";
import { QUOTE_STATUS_HELP } from "@/lib/ui/help-texts";
import { Hint } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { calculateQuote, explodeResources, isQuoteEditable, LOCKED_STATUSES, policyForMethod, REVISABLE_STATUSES, type QuoteStatus } from "@/lib/engine/apu-engine";
import type { MaterialStock } from "@/lib/inventory/stock-status";
import type { SaveBudgetInput, SaveBudgetResult } from "@/lib/validation/budget";
import { ApuPanel } from "./apu-panel";
import { editorReducer, newId, newPartidaParent, type EditorState, type ResourceOption } from "./editor-state";
import { OverheadPanel, SummaryPanel } from "./summary-panel";
import { buildGridRows, WbsGrid } from "./wbs-grid";
import { CalcParamsBar } from "./calc-params-bar";

export interface BudgetEditorQuote {
  id: string;
  code: string;
  revision: string;
  title: string;
  clientName: string;
  status: QuoteStatus;
  isLocked: boolean;
  currency: "PEN" | "USD";
  /** S10 (revisiones anteriores) o SAT_APU (libro maestro APU.xlsx) */
  calcMethod: "S10" | "SAT_APU";
  /** Plazo de ejecución ofertado (días calendario) */
  executionDays: number | null;
  /** S/ por US$ (oferta en dólares) */
  exchangeRate: number | null;
  dailyHours: number;
  startDate: string | null;
  endDate: string | null;
  weekendMask: string;
  holidays: string[];
  updatedAt: string;
}

export interface BudgetEditorProps {
  quote: BudgetEditorQuote;
  initial: Omit<EditorState, "dirty">;
  resources: ResourceOption[];
  /** Stock de los materiales por resourceId (físico y disponible para este proyecto) */
  stock?: Record<string, MaterialStock>;
  saveAction: (input: SaveBudgetInput) => Promise<SaveBudgetResult>;
  createRevisionAction: (quoteId: string) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  /** Precios de lista vigentes por resourceId */
  currentPricesAction: (resourceIds: string[]) => Promise<Record<string, number>>;
  /** TDR y visita técnica (antecedentes para costear); `open` lo despliega al llegar desde el TDR */
  antecedents?: { data: FieldAntecedents; open: boolean; docId: string | null } | null;
}

export function BudgetEditor({ quote, initial, resources, stock = {}, saveAction, createRevisionAction, currentPricesAction, antecedents }: BudgetEditorProps) {
  const router = useRouter();
  const [state, dispatch] = React.useReducer(editorReducer, { ...initial, dirty: false });
  const [tab, setTab] = React.useState<"budget" | "overhead">("budget");
  const [selectedId, setSelectedId] = React.useState<string | null>(
    () => initial.wbs.find((n) => n.itemType === "PARTIDA")?.id ?? null,
  );
  const [message, setMessage] = React.useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [isPending, startTransition] = React.useTransition();
  const versionRef = React.useRef(quote.updatedAt);

  const readOnly = !isQuoteEditable(quote);

  // Recalculo en vivo; useDeferredValue mantiene fluida la escritura en presupuestos grandes
  const deferred = React.useDeferredValue(state);
  const calc = React.useMemo(
    () =>
      calculateQuote({
        method: deferred.params.calcMethod,
        executionDays: deferred.params.executionDays,
        currency: quote.currency,
        exchangeRate: deferred.params.exchangeRate,
        dailyHours: quote.dailyHours,
        startDate: quote.startDate,
        endDate: quote.endDate,
        weekendMask: quote.weekendMask,
        holidays: quote.holidays,
        wbs: deferred.wbs,
        overheadItems: deferred.overhead,
        markup: deferred.markup,
        supervisionAllocation: deferred.supervisionAllocation,
      }),
    [deferred, quote.dailyHours, quote.startDate, quote.endDate, quote.weekendMask, quote.holidays, quote.currency],
  );

  const required = React.useMemo(() => {
    const ex = explodeResources(deferred.wbs, { quoteDailyHours: quote.dailyHours, policy: policyForMethod(deferred.params.calcMethod) });
    return new Map(ex.lines.map((l) => [l.resourceId, l.totalQuantity] as const));
  }, [deferred.wbs, deferred.params.calcMethod, quote.dailyHours]);

  const gridRows = React.useMemo(() => buildGridRows(deferred.wbs, calc.rows), [deferred.wbs, calc.rows]);
  const selectedNode = state.wbs.find((n) => n.id === selectedId && n.itemType === "PARTIDA") ?? null;
  const selectedResult = calc.rows.find((r) => r.id === selectedId)?.apu ?? null;
  const satMethod = state.params.calcMethod === "SAT_APU";
  const withSupervision = satMethod || calc.summary.proratedSupervision > 0;
  // Parte del costo directo cotizada con precio unitario directo (sin desglose por categoría)
  const directPriced = React.useMemo(() => {
    const direct = new Set(deferred.wbs.filter((n) => n.itemType === "PARTIDA" && n.directUnitPrice != null).map((n) => n.id));
    return calc.rows.reduce((sum, r) => (direct.has(r.id) && r.childIds.length === 0 ? sum + r.total : sum), 0);
  }, [deferred.wbs, calc.rows]);

  const save = React.useCallback(() => {
    if (readOnly || !state.dirty) return;
    setMessage(null);
    startTransition(async () => {
      const res = await saveAction({
        quoteId: quote.id,
        expectedUpdatedAt: versionRef.current,
        wbs: state.wbs.map((n) => ({
          id: n.id,
          parentId: n.parentId,
          code: n.code,
          itemType: n.itemType,
          description: n.description,
          unit: n.unit,
          quantity: n.quantity,
          sortOrder: n.sortOrder,
          apu: n.apu && {
            dailyOutput: n.apu.dailyOutput,
            equipmentDailyOutput: n.apu.equipmentDailyOutput ?? null,
            dailyHours: n.apu.dailyHours,
            templateId: n.apu.templateId ?? null,
            lines: n.apu.lines.map((l) => ({
              id: l.id,
              resourceId: l.resourceId,
              category: l.category,
              quantityMode: l.quantityMode,
              crew: l.crew,
              quantity: l.quantity,
              wastePct: l.wastePct,
              percent: l.percent,
              percentBase: l.percentBase ?? null,
              unitPrice: l.unitPrice,
            })),
          },
          directUnitPrice: n.itemType === "PARTIDA" && !n.apu ? (n.directUnitPrice ?? 0) : null,
        })),
        overhead: state.overhead,
        markup: state.markup,
        supervisionAllocation: state.supervisionAllocation,
        params: state.params,
      });
      if (res.ok) {
        versionRef.current = res.updatedAt;
        dispatch({ type: "MARK_SAVED" });
        setMessage({ kind: "ok", text: "Presupuesto guardado y recalculado en el servidor." });
      } else {
        setMessage({ kind: "error", text: [res.error, ...(res.issues ?? [])].join(" · ") });
      }
    });
  }, [readOnly, state, saveAction, quote.id]);

  // Ctrl/Cmd + S: primero confirma la celda en edición (blur → commit) y guarda
  // en el render siguiente, cuando el reducer ya incluye ese último valor.
  const [saveRequested, setSaveRequested] = React.useState(false);
  React.useEffect(() => {
    if (!saveRequested) return;
    setSaveRequested(false);
    save();
  }, [saveRequested, save]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur?.();
        setSaveRequested(true);
      }
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (state.dirty) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [save, state.dirty]);

  const refreshPrices = () =>
    startTransition(async () => {
      const ids = [...new Set(state.wbs.flatMap((n) => n.apu?.lines.map((l) => l.resourceId) ?? []))];
      const prices = await currentPricesAction([...ids, ...state.overhead.flatMap((o) => (o.resourceId ? [o.resourceId] : []))]);
      const dailyCosts = Object.fromEntries(resources.flatMap((r) => (r.dailyCost != null ? [[r.id, r.dailyCost] as const] : [])));
      dispatch({ type: "REFRESH_PRICES", prices, dailyCosts });
      setMessage({ kind: "ok", text: `Precios actualizados con la lista vigente (${Object.keys(prices).length} recursos).` });
    });

  // La grilla se pinta con el estado diferido: la fila nueva aparece un render después,
  // así que el desplazamiento hasta ella espera a que exista en la grilla.
  const scrollToRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    const id = scrollToRef.current;
    if (!id || !deferred.wbs.some((n) => n.id === id)) return;
    scrollToRef.current = null;
    requestAnimationFrame(() => document.querySelector(`[data-row-id="${id}"]`)?.scrollIntoView({ block: "nearest" }));
  }, [deferred.wbs]);

  const addPartida = () => {
    const id = newId();
    dispatch({ type: "ADD_NODE", parentId: newPartidaParent(state.wbs, selectedId), itemType: "PARTIDA", id });
    setSelectedId(id);
    setTab("budget");
    scrollToRef.current = id;
  };

  // Partidas sugeridas del TDR → título «Partidas del TDR» con APU en blanco (quedan sin guardar)
  const addTdrItems = (items: TdrItem[]) => {
    if (readOnly || items.length === 0 || !antecedents) return;
    const titleId = newId();
    dispatch({ type: "ADD_NODE", parentId: null, itemType: "TITULO", id: titleId });
    dispatch({ type: "UPDATE_NODE", id: titleId, patch: { description: "Partidas del TDR" } });
    let unmapped = 0;
    const ids = items.map((it) => {
      const id = newId();
      const unit = budgetUnit(it.unit, antecedents.data.unitCodes);
      if (!unit.mapped) unmapped += 1;
      dispatch({ type: "ADD_NODE", parentId: titleId, itemType: "PARTIDA", id });
      dispatch({ type: "UPDATE_NODE", id, patch: { description: it.description, unit: unit.code, quantity: it.quantity != null && it.quantity > 0 ? it.quantity : 1 } });
      return id;
    });
    setSelectedId(ids[0] ?? titleId);
    setTab("budget");
    scrollToRef.current = ids[0] ?? titleId;
    setMessage({
      kind: "ok",
      text:
        `Se agregaron ${items.length} partida(s) del TDR bajo el título «Partidas del TDR», con APU en blanco: complete rendimiento y recursos y pulse Guardar.` +
        (unmapped ? ` ${unmapped} con unidad no registrada quedaron en «und»: revíselas.` : ""),
    });
  };

  const createRevision = () =>
    startTransition(async () => {
      const res = await createRevisionAction(quote.id);
      if (res.ok) router.push(`/cotizaciones/${res.id}/presupuesto`);
      else setMessage({ kind: "error", text: res.error });
    });

  return (
    <div className="flex h-[calc(100dvh-4rem)] min-h-[54rem] flex-col gap-3">
      {/* min-h-[54rem]: en pantallas bajas se desplaza la página (la barra queda fija arriba) y la tabla y el APU conservan un alto útil */}
      {/* Barra superior fija: acciones, parámetros de cálculo y pestañas siguen visibles al desplazarse */}
      <div className="sticky top-0 z-50 -mx-4 -mt-4 space-y-2 bg-background/95 px-4 pt-4 shadow-[0_1px_0_0_hsl(var(--border))] backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <header className="flex flex-wrap items-center gap-3 border-b pb-2">
        {/* min-w-60: el código no se parte; si no caben las acciones, pasan a la línea siguiente */}
        <div className="min-w-60 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="whitespace-nowrap font-mono text-lg font-semibold">
              {quote.code} <span className="text-muted-foreground">Rev {quote.revision}</span>
            </h1>
            <Hint help={QUOTE_STATUS_HELP[quote.status]} side="bottom">
              <Badge variant={readOnly ? "secondary" : "outline"}>
                {readOnly && <Lock className="size-3" />} {STATUS_LABEL[quote.status]}
              </Badge>
            </Hint>
            <Badge
              variant="outline"
              title={
                satMethod
                  ? "Reglas del libro maestro APU.xlsx: costos sin redondeo intermedio, GG por plazo, % GG exigido repartido en los precios y oferta convertida con el tipo de cambio"
                  : "Revisión calculada con la convención S10 (redondeo a 2 decimales)"
              }
            >
              {satMethod ? "Cálculo APU.xlsx" : "Cálculo S10"}
            </Badge>
            {state.dirty && <Badge variant="warning">Cambios sin guardar</Badge>}
            {calc.warnings.length > 0 && (
              <Badge variant="warning" title={calc.warnings.join("\n")}>
                <AlertTriangle className="size-3" /> {calc.warnings.length}
              </Badge>
            )}
          </div>
          <p className="truncate text-sm text-muted-foreground">
            {quote.title} · {quote.clientName}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <QuoteTabs quoteId={quote.id} active="presupuesto" className="self-center" />
          <Button variant="outline" asChild>
            <a
              href={`/api/export/docx/${quote.id}`}
              download
              title={state.dirty ? "Descarga lo último guardado: guarde antes para incluir los cambios" : "Descargar la cotización en Word (.docx)"}
            >
              <FileDown /> Word
            </a>
          </Button>
          <Button variant="outline" asChild>
            <a
              href={`/api/export/xlsx/${quote.id}`}
              download
              title={
                state.dirty
                  ? "Descarga lo último guardado: guarde antes para incluir los cambios"
                  : "Presupuesto completo en Excel: resumen, desagregado, APU y requerimientos (con fórmulas)"
              }
            >
              <FileSpreadsheet /> Excel
            </a>
          </Button>
          {readOnly ? (
            REVISABLE_STATUSES.includes(quote.status) && (
              <Button onClick={createRevision} disabled={isPending}>
                <CopyPlus /> Crear nueva revisión
              </Button>
            )
          ) : (
            <>
              <Button variant="outline" onClick={() => dispatch({ type: "ADD_NODE", parentId: null, itemType: "TITULO" })}>
                <FolderPlus /> Título
              </Button>
              <Button
                variant="outline"
                onClick={addPartida}
                title="Nueva partida con APU en blanco (jornada de la cotización, rendimiento 1). Se crea junto a la partida seleccionada o en el último título."
              >
                <FilePlus2 /> Partida
              </Button>
              <Button variant="outline" onClick={refreshPrices} disabled={isPending} title="Reemplaza los precios congelados por la lista vigente">
                <RefreshCw /> Actualizar precios
              </Button>
              <Button onClick={save} disabled={!state.dirty || isPending}>
                <Save /> {isPending ? "Guardando…" : "Guardar"}
              </Button>
            </>
          )}
        </div>
      </header>

      {readOnly && (
        <div role="status" className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <Lock className="size-4" />
          {quote.status === "EN_REVISION" ? (
            <span>
              En aprobación: el presupuesto no se puede modificar mientras se firma.{" "}
              <Link className="underline underline-offset-2" href={`/cotizaciones/${quote.id}/aprobaciones`}>
                Ver firmas o retirarla
              </Link>
            </span>
          ) : !LOCKED_STATUSES.includes(quote.status)
            ? "Solo lectura: su rol no tiene permiso para editar presupuestos."
            : quote.status === "SUPERADA"
              ? "Esta revisión fue reemplazada por una posterior y es de solo lectura."
              : REVISABLE_STATUSES.includes(quote.status)
                ? `Esta revisión está bloqueada (${STATUS_LABEL[quote.status].toLowerCase()}). Para modificarla cree la Rev siguiente.`
                : `Esta revisión está bloqueada (${STATUS_LABEL[quote.status].toLowerCase()}).`}
        </div>
      )}
      {message && (
        <div
          role={message.kind === "error" ? "alert" : "status"}
          className={cn(
            "rounded-md border px-3 py-2 text-sm",
            message.kind === "error" ? "border-destructive/50 bg-destructive/10 text-destructive" : "border-emerald-500/40 bg-emerald-500/10",
          )}
        >
          {message.text}
        </div>
      )}

      <CalcParamsBar
        params={state.params}
        currency={quote.currency}
        workingDays={calc.workingDays}
        readOnly={readOnly}
        onChange={(patch) => dispatch({ type: "SET_PARAMS", patch })}
      />

      {/* Pestañas */}
      <div className="flex gap-1 border-b" role="tablist">
        {(
          [
            ["budget", "Presupuesto y APU"],
            ["overhead", "Gastos generales"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              "-mb-px border-b-2 px-3 py-1.5 text-sm",
              tab === key ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      </div>

      {antecedents && (
        <FieldAntecedentsPanel
          quoteId={quote.id}
          data={antecedents.data}
          readOnly={readOnly}
          initialOpen={antecedents.open}
          initialDocId={antecedents.docId}
          onAddItems={readOnly ? undefined : addTdrItems}
        />
      )}

      <main className="min-h-0 flex-1 overflow-hidden">
        {tab === "budget" ? (
          // Presupuesto arriba / APU abajo (estilo S10); lado a lado solo en pantallas muy anchas
          <div className="grid h-full min-h-0 grid-rows-[minmax(0,2fr)_minmax(0,3fr)] gap-3 min-[1800px]:grid-cols-[minmax(0,1fr)_minmax(600px,40%)] min-[1800px]:grid-rows-1">
            <div className="min-h-0">
              <WbsGrid
                data={gridRows}
                directCost={satMethod ? (calc.offer?.realDirectCost ?? 0) : calc.summary.directCostBase}
                offerCurrency={satMethod ? (quote.currency === "USD" ? "US$" : "S/") : null}
                selectedId={selectedId}
                onSelect={setSelectedId}
                dispatch={dispatch}
                readOnly={readOnly}
                withSupervision={withSupervision}
              />
            </div>
            <aside className="min-h-0 overflow-auto rounded-md border p-3">
              {selectedNode ? (
                <ApuPanel
                  key={selectedNode.id}
                  node={selectedNode}
                  result={selectedResult}
                  quoteDailyHours={quote.dailyHours}
                  resources={resources}
                  stock={stock}
                  required={required}
                  dispatch={dispatch}
                  readOnly={readOnly}
                />
              ) : (
                <p className="p-6 text-center text-sm text-muted-foreground">Seleccione una partida para ver y editar su análisis de precios unitarios.</p>
              )}
            </aside>
          </div>
        ) : (
          <div className="h-full overflow-auto">
            <OverheadPanel
              items={state.overhead}
              result={calc.overhead}
              workingDays={calc.workingDays}
              months={calc.months}
              executionDays={calc.executionDays ?? null}
              satMethod={satMethod}
              resources={resources}
              markup={state.markup}
              supervisionAllocation={state.supervisionAllocation}
              dispatch={dispatch}
              readOnly={readOnly}
            />
          </div>
        )}
      </main>

      <footer className="rounded-md border bg-card p-3">
        <SummaryPanel
          summary={calc.summary}
          offer={calc.offer ?? null}
          directPriced={directPriced}
          markup={state.markup}
          currency={quote.currency}
          dispatch={dispatch}
          readOnly={readOnly}
        />
      </footer>
    </div>
  );
}
