"use client";

import * as React from "react";
import { ListPlus, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, fmt } from "@/lib/utils";
import type { BudgetSummary, OfferResult, OverheadResult, SupervisionAllocation } from "@/lib/engine/apu-engine";
import type { EditorAction, EditorMarkup, EditorOverheadItem, ResourceOption } from "./editor-state";
import { NumericCell, TextCell } from "./numeric-cell";

// --- Hoja resumen (CD → Total) ------------------------------------------------

interface SummaryProps {
  summary: BudgetSummary;
  /** Método SAT_APU: costos reales en S/, factor k y GG exigido */
  offer?: OfferResult | null;
  /** Costo directo de partidas con precio unitario directo (sin desglose MO/materiales…) */
  directPriced?: number;
  markup: EditorMarkup;
  currency: "PEN" | "USD";
  dispatch: React.Dispatch<EditorAction>;
  readOnly: boolean;
}

/** Franja compacta: CD → GG → Utilidad → Descuento → Valor de venta → IGV → Total. */
export function SummaryPanel({ summary: s, offer = null, directPriced = 0, markup, currency, dispatch, readOnly }: SummaryProps) {
  const pctInput = (value: number, onCommit: (v: number) => void, label: string) => (
    <span className="inline-block w-[4.5rem] rounded-md border">
      <NumericCell aria-label={label} value={value} percent decimals={2} min={0} readOnly={readOnly} onCommit={onCommit} className="h-6 text-xs" />
    </span>
  );
  const cell = (label: React.ReactNode, value: number, opts: { strong?: boolean; extra?: React.ReactNode; title?: string } = {}) => (
    <div className="min-w-0 space-y-0.5" title={opts.title}>
      <div className="flex h-6 items-center gap-1.5 text-xs text-muted-foreground">
        <span className="truncate">{label}</span>
        {opts.extra}
      </div>
      <div className={cn("font-mono tabular-nums", opts.strong && "font-semibold")}>{fmt.money(value)}</div>
    </div>
  );

  return (
    <section aria-label="Resumen del presupuesto" className="space-y-2 text-sm">
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <span>MO {fmt.money(s.laborCost)}</span>
        <span>Materiales {fmt.money(s.materialCost)}</span>
        <span>Equipos {fmt.money(s.equipmentCost)}</span>
        <span>Subcontratos {fmt.money(s.subcontractCost)}</span>
        {directPriced > 0 && <span title="Partidas cotizadas sin APU">Precio directo {fmt.money(directPriced)}</span>}
        {!offer && s.proratedSupervision > 0 && <span>+ Supervisión prorrateada {fmt.money(s.proratedSupervision)}</span>}
      </div>
      {offer && (
        <div className="flex flex-wrap gap-x-5 gap-y-1 rounded-md bg-muted/50 px-2 py-1 text-xs" aria-label="Costo real en soles">
          <span>
            CD real <b className="font-mono">S/ {fmt.money(offer.realDirectCost)}</b>
          </span>
          <span title={`Fijos S/ ${fmt.money(offer.realOverheadFixed)} · Variables S/ ${fmt.money(offer.realOverheadVariable)}`}>
            GG real <b className="font-mono">S/ {fmt.money(offer.realOverhead)}</b> ({fmt.pct(offer.realOverheadPct)})
          </span>
          <span>
            Total real sin IGV <b className="font-mono">S/ {fmt.money(offer.realSubtotal)}</b>
          </span>
          {offer.currency === "USD" && <span>TC S/ {offer.exchangeRate.toFixed(3)}</span>}
          <span title="k = (CD + GG + CD·u) ÷ ((1 + % GG exigido + u) · CD); los precios unitarios se multiplican por k">
            Factor k <b className="font-mono">{offer.factor.toFixed(6)}</b>
          </span>
          {offer.ggRequiredPct != null && (
            <span title="Diferencia entre el GG real y el exigido, incluida en los precios unitarios">
              GG trasladado a precios {fmt.money(offer.compensation)}
            </span>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 items-end gap-x-4 gap-y-3 sm:grid-cols-4 lg:grid-cols-[repeat(6,minmax(0,1fr))_minmax(0,1.4fr)]">
        {cell("Costo directo", s.directCost, { strong: true })}
        {offer
          ? cell(offer.ggRequiredPct != null ? "GG exigido" : `Gastos gen. ${fmt.pct(s.overheadPct)}`, s.overhead, {
              title: "Vacío = se oferta el GG real. Con un %, la diferencia se reparte en los precios unitarios y el total no cambia.",
              extra: (
                <>
                  <input
                    type="checkbox"
                    aria-label="% GG exigido por el cliente"
                    title="% GG exigido por el cliente"
                    className="accent-brand-blue"
                    disabled={readOnly}
                    checked={markup.ggRequiredPct != null}
                    onChange={(e) => dispatch({ type: "UPDATE_MARKUP", patch: { ggRequiredPct: e.target.checked ? 0.1 : null } })}
                  />
                  {markup.ggRequiredPct != null &&
                    pctInput(markup.ggRequiredPct, (ggRequiredPct) => dispatch({ type: "UPDATE_MARKUP", patch: { ggRequiredPct } }), "% GG exigido")}
                </>
              ),
            })
          : markup.ggMode === "PORCENTAJE"
          ? cell("Gastos gen.", s.overhead, {
              extra: pctInput(markup.ggPercent, (ggPercent) => dispatch({ type: "UPDATE_MARKUP", patch: { ggPercent } }), "% gastos generales"),
            })
          : cell(`Gastos gen. ${fmt.pct(s.overheadPct)}`, s.overhead, {
              title: `Fijos ${fmt.money(s.overheadFixed)} · Variables ${fmt.money(s.overheadVariable)}`,
            })}
        {cell("Utilidad", s.utility, {
          extra: pctInput(markup.utilityPct, (utilityPct) => dispatch({ type: "UPDATE_MARKUP", patch: { utilityPct } }), "% utilidad"),
        })}
        {cell("Descuento", s.discount === 0 ? 0 : -s.discount, {
          extra: pctInput(markup.discountPct, (discountPct) => dispatch({ type: "UPDATE_MARKUP", patch: { discountPct } }), "% descuento"),
        })}
        {cell("Valor de venta", s.subtotal, { strong: true })}
        {cell(markup.applyIgv === false ? "IGV (no aplica)" : `IGV ${fmt.pct(s.igvRate)}`, s.tax, {
          extra: (
            <input
              type="checkbox"
              aria-label="Aplicar IGV"
              title="Aplicar IGV"
              className="accent-brand-blue"
              disabled={readOnly}
              checked={markup.applyIgv !== false}
              onChange={(e) => dispatch({ type: "UPDATE_MARKUP", patch: { applyIgv: e.target.checked } })}
            />
          ),
        })}
        <div className="rounded-md bg-primary/10 px-3 py-1.5">
          <div className="text-xs text-muted-foreground">Total</div>
          <div className="font-mono text-lg font-bold tabular-nums">{fmt.currency(s.total, currency)}</div>
        </div>
      </div>
    </section>
  );
}

// --- Gastos generales desagregados ---------------------------------------------

interface OverheadProps {
  items: EditorOverheadItem[];
  result: OverheadResult;
  workingDays: number;
  months: number;
  /** Plazo de ejecución ofertado (días calendario) */
  executionDays?: number | null;
  satMethod?: boolean;
  resources?: ResourceOption[];
  markup: EditorMarkup;
  supervisionAllocation: SupervisionAllocation;
  dispatch: React.Dispatch<EditorAction>;
  readOnly: boolean;
}

export function OverheadPanel({
  items,
  result,
  workingDays,
  months,
  executionDays = null,
  satMethod = false,
  resources = [],
  markup,
  supervisionAllocation,
  dispatch,
  readOnly,
}: OverheadProps) {
  const partial = new Map(result.lines.map((l) => [l.id, l] as const));
  const labor = resources.filter((r) => r.category === "MANO_DE_OBRA");
  const laborById = new Map(labor.map((r) => [r.id, r] as const));
  const select = "h-7 w-full rounded-sm border border-input bg-background px-1 text-xs disabled:opacity-60";

  return (
    <section className="space-y-3 text-sm" aria-label="Gastos generales">
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Modo GG</span>
          <select
            className={cn(select, "w-auto")}
            disabled={readOnly}
            value={markup.ggMode}
            onChange={(e) => dispatch({ type: "UPDATE_MARKUP", patch: { ggMode: e.target.value as EditorMarkup["ggMode"] } })}
          >
            <option value="DESAGREGADO">Desagregado</option>
            <option value="PORCENTAJE">% del costo directo</option>
          </select>
        </label>
        <label className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Supervisión</span>
          <select
            className={cn(select, "w-auto")}
            disabled={readOnly || markup.ggMode === "PORCENTAJE" || satMethod}
            title={satMethod ? "Con el cálculo APU.xlsx la supervisión queda en GG; use el % GG exigido para trasladar GG a los precios" : undefined}
            value={supervisionAllocation}
            onChange={(e) => dispatch({ type: "SET_SUPERVISION_ALLOCATION", value: e.target.value as SupervisionAllocation })}
          >
            <option value="GASTOS_GENERALES">En gastos generales</option>
            <option value="PRORRATEO_PARTIDAS">Prorrateada en partidas</option>
          </select>
        </label>
        <span className="text-xs text-muted-foreground">
          Plazo: {executionDays != null && (
            <>
              <b>{executionDays}</b> días calendario (ofertado) ·{" "}
            </>
          )}
          <b>{workingDays}</b> días hábiles · <b>{months.toFixed(2)}</b> meses
        </span>
      </div>

      {markup.ggMode === "DESAGREGADO" && (
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[860px] text-sm" style={{ tableLayout: "fixed" }}>
            <colgroup>
              <col />
              <col style={{ width: 92 }} />
              <col style={{ width: 108 }} />
              <col style={{ width: 64 }} />
              <col style={{ width: 76 }} />
              <col style={{ width: 84 }} />
              <col style={{ width: 96 }} />
              <col style={{ width: 52 }} />
              <col style={{ width: 150 }} />
              <col style={{ width: 104 }} />
              <col style={{ width: 36 }} />
            </colgroup>
            <thead className="bg-muted text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-2 py-1.5 text-left font-medium">Descripción</th>
                <th className="px-1 text-left font-medium">Naturaleza</th>
                <th className="px-1 text-left font-medium">Base</th>
                <th className="px-1 text-right font-medium">Cant.</th>
                <th className="px-1 text-right font-medium">% Ded.</th>
                <th className="px-1 text-right font-medium">Duración</th>
                <th className="px-1 text-right font-medium">Costo unit.</th>
                <th className="px-1 text-center font-medium" title="Supervisión (prorrateable)">Sup.</th>
                <th className="px-1 text-left font-medium" title="Personal enlazado a la planilla: costo diario × plazo y horas-hombre al requerimiento">
                  Personal
                </th>
                <th className="px-2 text-right font-medium">Parcial</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((o) => {
                const upd = (patch: Partial<EditorOverheadItem>) => dispatch({ type: "UPDATE_OVERHEAD", id: o.id, patch });
                const computedDuration = partial.get(o.id)?.duration ?? 0;
                return (
                  <tr key={o.id} className="group border-t">
                    <td className="px-1"><TextCell value={o.description} readOnly={readOnly} onCommit={(description) => upd({ description })} /></td>
                    <td className="px-1">
                      <select className={select} disabled={readOnly} value={o.nature} onChange={(e) => upd({ nature: e.target.value as EditorOverheadItem["nature"] })}>
                        <option value="VARIABLE">Variable</option>
                        <option value="FIJO">Fijo</option>
                      </select>
                    </td>
                    <td className="px-1">
                      <select className={select} disabled={readOnly} value={o.basis} onChange={(e) => upd({ basis: e.target.value as EditorOverheadItem["basis"] })}>
                        <option value="DIAS_PLAZO">Días de plazo</option>
                        <option value="DIAS_HABILES">Días hábiles</option>
                        <option value="MESES">Meses</option>
                        <option value="GLOBAL">Global</option>
                      </select>
                    </td>
                    <td><NumericCell value={o.quantity} decimals={2} min={0} readOnly={readOnly} onCommit={(quantity) => upd({ quantity })} /></td>
                    <td><NumericCell value={o.participation} percent decimals={0} min={0} readOnly={readOnly} onCommit={(participation) => upd({ participation })} /></td>
                    <td title={o.duration == null ? "Tomado del cronograma; escriba un valor para fijarlo" : undefined}>
                      <NumericCell
                        value={o.duration ?? computedDuration}
                        decimals={2}
                        min={0}
                        readOnly={readOnly || o.basis === "GLOBAL"}
                        className={o.duration == null ? "italic text-muted-foreground" : undefined}
                        onCommit={(duration) => upd({ duration })}
                      />
                    </td>
                    <td><NumericCell value={o.unitCost} min={0} readOnly={readOnly} onCommit={(unitCost) => upd({ unitCost })} /></td>
                    <td className="text-center">
                      <input type="checkbox" aria-label="Es supervisión" disabled={readOnly} checked={o.isSupervision} onChange={(e) => upd({ isSupervision: e.target.checked })} />
                    </td>
                    <td className="px-1">
                      <select
                        className={select}
                        disabled={readOnly}
                        aria-label="Personal enlazado"
                        value={o.resourceId ?? ""}
                        onChange={(e) => {
                          const r = laborById.get(e.target.value);
                          upd(r ? { resourceId: r.id, unitCost: r.dailyCost ?? o.unitCost, group: o.group ?? "PERSONAL_TECNICO" } : { resourceId: null });
                        }}
                      >
                        <option value="">—</option>
                        {o.resourceId && !laborById.has(o.resourceId) && <option value={o.resourceId}>(recurso inactivo)</option>}
                        {labor.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 text-right font-mono tabular-nums">{fmt.money(partial.get(o.id)?.partial ?? 0)}</td>
                    <td>
                      {!readOnly && (
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive opacity-0 group-hover:opacity-100" title="Quitar" onClick={() => dispatch({ type: "REMOVE_OVERHEAD", id: o.id })}>
                          <Trash2 />
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t bg-muted/40 text-xs">
              <tr>
                <td colSpan={9} className="px-2 py-1.5 text-right">
                  Fijos {fmt.money(result.fixed)} · Variables {fmt.money(result.variable)} · de los cuales supervisión {fmt.money(result.supervision)}
                </td>
                <td className="px-2 text-right font-mono font-semibold tabular-nums">{fmt.money(result.total)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {markup.ggMode === "DESAGREGADO" && !readOnly && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => dispatch({ type: "ADD_OVERHEAD", basis: satMethod ? "DIAS_PLAZO" : "DIAS_HABILES" })}>
            <Plus /> Agregar gasto general
          </Button>
          <Button
            variant="outline"
            size="sm"
            title="Agrega las partidas de la hoja Gastos Generales de APU.xlsx (las que aún no estén), con el personal enlazado a la planilla"
            onClick={() => dispatch({ type: "ADD_SAT_OVERHEAD_TEMPLATE", resources })}
          >
            <ListPlus /> Plantilla GG SAT
          </Button>
        </div>
      )}
    </section>
  );
}
