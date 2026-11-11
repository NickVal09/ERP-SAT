"use client";

import * as React from "react";
import { AlertTriangle, Calculator, Tag, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, fmt } from "@/lib/utils";
import { RESOURCE_CATEGORIES, type ApuQuantityMode, type ApuResult } from "@/lib/engine/apu-engine";
import { DAILY_HOURS_MAX, DAILY_HOURS_MIN, dailyHoursError } from "@/lib/engine/apu";
import type { MaterialStock } from "@/lib/inventory/stock-status";
import { StockBadge } from "@/components/inventory/stock-badge";
import type { EditorAction, EditorApuLine, EditorWbsNode, ResourceOption } from "./editor-state";
import { NumericCell } from "./numeric-cell";
import { CATEGORY_DOT, CATEGORY_LABEL, ResourcePicker } from "./resource-picker";

/** Botón de cada sección del APU */
const ADD_LABEL: Record<(typeof RESOURCE_CATEGORIES)[number], string> = {
  MANO_DE_OBRA: "Agregar mano de obra",
  MATERIAL: "Agregar material",
  EQUIPO_HERRAMIENTA: "Agregar equipo",
  SUBCONTRATO: "Agregar subcontrato",
};

const MODE_LABEL: Record<ApuQuantityMode, string> = {
  CUADRILLA: "Cuadrilla",
  CANTIDAD_FIJA: "Cantidad",
  PORCENTAJE: "% de MO",
};

interface ApuPanelProps {
  node: EditorWbsNode;
  result: ApuResult | null;
  quoteDailyHours: number;
  resources: ResourceOption[];
  /** Stock de materiales por resourceId (físico / disponible) */
  stock?: Record<string, MaterialStock>;
  /** Cantidad total requerida por recurso en la cotización (todas las partidas) */
  required?: Map<string, number>;
  dispatch: React.Dispatch<EditorAction>;
  readOnly: boolean;
}

/** Número tal como se escribe en la fórmula (hasta 4 decimales, sin ceros de relleno). */
const num = (n: number) => n.toLocaleString("es-PE", { maximumFractionDigits: 4 });

/** Se monta con key = partida: el aviso de jornada inválida no pasa a otra partida. */
export function ApuPanel({ node, result, quoteDailyHours, resources, stock = {}, required, dispatch, readOnly }: ApuPanelProps) {
  const [hoursError, setHoursError] = React.useState<string | null>(null);
  const apu = node.apu;
  if (!apu) return <DirectPricePanel node={node} dispatch={dispatch} readOnly={readOnly} />;

  const computed = new Map(result?.lines.map((l) => [l.id, l] as const));
  const usedIds = new Set(apu.lines.map((l) => l.resourceId));
  const effectiveHours = apu.dailyHours ?? quoteDailyHours;

  const updateLine = (line: EditorApuLine, patch: Extract<EditorAction, { type: "UPDATE_APU_LINE" }>["patch"]) =>
    dispatch({ type: "UPDATE_APU_LINE", nodeId: node.id, lineId: line.id, patch });

  return (
    <section className="flex h-full flex-col gap-3" aria-label={`APU de la partida ${node.code}`}>
      {/* Cabecera */}
      <header className="space-y-2 border-b pb-3">
        <div className="flex items-baseline justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-xs text-muted-foreground">Partida {node.code}</p>
            <h2 className="truncate text-base font-semibold" title={node.description}>
              {node.description}
            </h2>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Costo unitario / {node.unit ?? "und"}</p>
            <p className="font-mono text-xl font-semibold tabular-nums">{fmt.money(result?.unitCost ?? 0)}</p>
            {!readOnly && (
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs text-brand-blue hover:underline"
                title="Cotizar esta partida con un precio unitario directo, sin APU"
                onClick={() => {
                  const cu = result?.unitCost ?? 0;
                  const msg = `¿Cotizar con precio unitario directo? Se descartará el APU (${apu.lines.length} recurso(s)) y la partida quedará con P.U. ${fmt.money(cu)}.`;
                  if (apu.lines.length === 0 || window.confirm(msg)) dispatch({ type: "SET_PRICING", id: node.id, mode: "DIRECTO", unitPrice: cu });
                }}
              >
                <Tag className="size-3" /> Usar precio directo
              </button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-4 gap-2 text-sm">
          <label className="space-y-0.5">
            <span className="text-xs text-muted-foreground">Rend. M.O. ({node.unit ?? "und"}/día)</span>
            <div className="rounded-md border">
              <NumericCell
                aria-label="Rendimiento"
                value={apu.dailyOutput}
                decimals={4}
                min={0}
                readOnly={readOnly}
                onCommit={(dailyOutput) => dispatch({ type: "UPDATE_APU", nodeId: node.id, patch: { dailyOutput } })}
              />
            </div>
          </label>
          <label className="space-y-0.5" title="Rendimiento de los equipos por cuadrilla; vacío = el de mano de obra">
            <span className="text-xs text-muted-foreground">Rend. E.Q.{apu.equipmentDailyOutput == null && " · = M.O."}</span>
            <div className="rounded-md border">
              <NumericCell
                aria-label="Rendimiento de equipos"
                value={apu.equipmentDailyOutput ?? apu.dailyOutput}
                decimals={4}
                min={0}
                readOnly={readOnly}
                className={apu.equipmentDailyOutput == null ? "italic text-muted-foreground" : undefined}
                onCommit={(v) =>
                  dispatch({ type: "UPDATE_APU", nodeId: node.id, patch: { equipmentDailyOutput: v === apu.dailyOutput ? null : v } })
                }
              />
            </div>
          </label>
          <label
            className="space-y-0.5"
            title={`Horas por día de la cuadrilla de esta partida (${DAILY_HOURS_MIN} a ${DAILY_HOURS_MAX} h). Por defecto, la jornada de la cotización: ${quoteDailyHours} h.`}
          >
            <span className="text-xs text-muted-foreground">Jornada (h/día){apu.dailyHours != null && apu.dailyHours !== quoteDailyHours && " · propia"}</span>
            <div className={cn("rounded-md border", hoursError && "border-destructive")}>
              <NumericCell
                aria-label="Jornada"
                value={effectiveHours}
                decimals={2}
                readOnly={readOnly}
                onCommit={(h) => {
                  const error = dailyHoursError(h);
                  if (error) {
                    setHoursError(`${error} Ingresó ${num(h)} h; se mantiene ${num(effectiveHours)} h.`);
                    return;
                  }
                  setHoursError(null);
                  dispatch({ type: "UPDATE_APU", nodeId: node.id, patch: { dailyHours: h === quoteDailyHours ? null : h } });
                }}
              />
            </div>
          </label>
          <div className="space-y-0.5">
            <span className="text-xs text-muted-foreground">HH por {node.unit ?? "und"}</span>
            <p className="h-8 px-2 text-right font-mono leading-8 tabular-nums">{fmt.qty(result?.laborHoursPerUnit ?? 0)}</p>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Cantidad M.O./Equipo = Cuadrilla × Jornada ÷ Rendimiento = Cuadrilla × {num(effectiveHours)} ÷ {num(apu.dailyOutput)}
          {apu.equipmentDailyOutput != null && ` (equipos ÷ ${num(apu.equipmentDailyOutput)})`} · Herramientas (%m.o.) = % × subtotal de mano de obra
        </p>
        {hoursError && (
          <p role="alert" className="text-xs text-destructive">
            {hoursError}
          </p>
        )}
      </header>

      {/* Detalle por categoría (min-h-36: nunca se aplasta a cero; si no cabe, se desplaza el panel) */}
      <div className="min-h-36 flex-1 overflow-auto">
        <table className="w-full text-sm" style={{ tableLayout: "fixed" }}>
          <colgroup>
            <col />
            <col style={{ width: 84 }} />
            <col style={{ width: 72 }} />
            <col style={{ width: 100 }} />
            <col style={{ width: 80 }} />
            <col style={{ width: 84 }} />
            <col style={{ width: 30 }} />
          </colgroup>
          <thead className="sticky top-0 z-10 bg-background">
            <tr className="text-xs uppercase tracking-wide text-muted-foreground">
              <th className="px-1 py-1 text-left font-medium">Recurso</th>
              <th className="px-1 py-1 text-left font-medium">Modo</th>
              <th className="px-1 py-1 text-right font-medium" title="Cuadrilla, % o desperdicio según el modo">Cuad./%</th>
              <th className="px-1 py-1 text-right font-medium">Cantidad</th>
              <th className="px-1 py-1 text-right font-medium">Precio</th>
              <th className="px-1 py-1 text-right font-medium">Parcial</th>
              <th />
            </tr>
          </thead>
          {RESOURCE_CATEGORIES.map((category) => {
            const lines = apu.lines.filter((l) => l.category === category);
            return (
              <tbody key={category} className="border-t">
                <tr className="bg-muted/40">
                  <td colSpan={5} className="px-1 py-1 text-xs font-semibold">
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        <span className={cn("mr-1.5 inline-block size-2 rounded-full", CATEGORY_DOT[category])} />
                        {CATEGORY_LABEL[category]}
                      </span>
                      {!readOnly && (
                        <ResourcePicker
                          resources={resources}
                          usedIds={usedIds}
                          category={category}
                          label={ADD_LABEL[category]}
                          stock={category === "MATERIAL" ? stock : undefined}
                          onSelect={(resource) => dispatch({ type: "ADD_APU_LINE", nodeId: node.id, resource })}
                        />
                      )}
                    </div>
                  </td>
                  <td className="px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums">
                    {fmt.money(result?.byCategory[category] ?? 0)}
                  </td>
                  <td />
                </tr>
                {lines.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-2 py-1 text-xs italic text-muted-foreground">
                      Sin {CATEGORY_LABEL[category].toLowerCase()}.
                    </td>
                  </tr>
                )}
                {lines.map((line) => {
                  const c = computed.get(line.id);
                  return (
                    <tr key={line.id} className="group border-b border-dashed last:border-0">
                      <td className="px-1 py-0.5" title={`${line.resourceCode} · ${line.resourceName}`}>
                        <span className="block truncate font-mono text-[10px] leading-tight text-muted-foreground">{line.resourceCode}</span>
                        <span className="block truncate leading-tight">{line.resourceName}</span>
                        {line.category === "MATERIAL" && (
                          <StockBadge required={required?.get(line.resourceId) ?? 0} stock={stock[line.resourceId]} unit={line.unit} />
                        )}
                      </td>
                      <td className="px-1">
                        {readOnly ? (
                          <span className="text-xs">{MODE_LABEL[line.quantityMode]}</span>
                        ) : (
                          <select
                            aria-label="Modo de cantidad"
                            className="h-7 w-full rounded-sm border border-input bg-background px-1 text-xs"
                            value={line.quantityMode}
                            onChange={(e) => {
                              const mode = e.target.value as ApuQuantityMode;
                              updateLine(line, {
                                quantityMode: mode,
                                crew: mode === "CUADRILLA" ? line.crew ?? 1 : line.crew,
                                quantity: mode === "CANTIDAD_FIJA" ? line.quantity ?? 1 : line.quantity,
                                percent: mode === "PORCENTAJE" ? line.percent ?? 0.03 : line.percent,
                                percentBase: mode === "PORCENTAJE" ? "MANO_DE_OBRA" : line.percentBase,
                              });
                            }}
                          >
                            {(line.category === "MANO_DE_OBRA" || line.category === "EQUIPO_HERRAMIENTA") && <option value="CUADRILLA">Cuadrilla</option>}
                            <option value="CANTIDAD_FIJA">Cantidad</option>
                            {line.category === "EQUIPO_HERRAMIENTA" && <option value="PORCENTAJE">% de MO</option>}
                          </select>
                        )}
                      </td>
                      <td className="px-0">
                        {line.quantityMode === "CUADRILLA" && (
                          <NumericCell aria-label="Cuadrilla" value={line.crew} decimals={2} min={0} readOnly={readOnly} onCommit={(crew) => updateLine(line, { crew })} />
                        )}
                        {line.quantityMode === "PORCENTAJE" && (
                          <NumericCell aria-label="Porcentaje" value={line.percent} percent decimals={2} min={0} readOnly={readOnly} onCommit={(percent) => updateLine(line, { percent })} />
                        )}
                        {line.quantityMode === "CANTIDAD_FIJA" && (
                          <NumericCell aria-label="Desperdicio" value={line.wastePct} percent decimals={1} min={0} readOnly={readOnly} onCommit={(wastePct) => updateLine(line, { wastePct })} />
                        )}
                      </td>
                      <td className="px-0">
                        <div className="flex items-center">
                          {line.quantityMode === "CANTIDAD_FIJA" ? (
                            <NumericCell aria-label="Cantidad" value={line.quantity} decimals={4} min={0} readOnly={readOnly} onCommit={(quantity) => updateLine(line, { quantity })} />
                          ) : (
                            <span className="block flex-1 px-2 text-right font-mono tabular-nums text-muted-foreground" title="Calculado">
                              {line.quantityMode === "PORCENTAJE" ? fmt.pct(c?.quantity ?? 0) : fmt.qty(c?.quantity ?? 0)}
                            </span>
                          )}
                          <span className="w-7 shrink-0 text-[10px] text-muted-foreground">{line.quantityMode === "PORCENTAJE" ? "MO" : line.unit}</span>
                        </div>
                      </td>
                      <td className="px-0">
                        {line.quantityMode === "PORCENTAJE" ? (
                          <span className="block px-2 text-right font-mono tabular-nums text-muted-foreground" title="Base: Σ mano de obra">
                            {fmt.money(c?.unitPrice ?? 0)}
                          </span>
                        ) : (
                          <NumericCell aria-label="Precio unitario" value={line.unitPrice} min={0} readOnly={readOnly} onCommit={(unitPrice) => updateLine(line, { unitPrice })} />
                        )}
                      </td>
                      <td className="px-2 text-right font-mono tabular-nums">{fmt.money(c?.partial ?? 0)}</td>
                      <td>
                        {!readOnly && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-destructive opacity-0 group-hover:opacity-100 focus:opacity-100"
                            title="Quitar recurso"
                            onClick={() => dispatch({ type: "REMOVE_APU_LINE", nodeId: node.id, lineId: line.id })}
                          >
                            <Trash2 />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            );
          })}
        </table>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <ResourcePicker
          resources={resources}
          usedIds={usedIds}
          stock={stock}
          disabled={readOnly}
          onSelect={(resource) => dispatch({ type: "ADD_APU_LINE", nodeId: node.id, resource })}
        />
        {result && result.warnings.length > 0 && (
          <Badge variant="warning" title={result.warnings.join("\n")}>
            <AlertTriangle className="size-3" /> {result.warnings.length} advertencia(s)
          </Badge>
        )}
      </footer>
    </section>
  );
}

/** Partida cotizada con precio unitario directo (sin APU), p. ej. creada desde «Nueva cotización». */
function DirectPricePanel({ node, dispatch, readOnly }: Pick<ApuPanelProps, "node" | "dispatch" | "readOnly">) {
  const unit = node.unit ?? "und";
  return (
    <section className="flex h-full flex-col gap-3" aria-label={`Precio de la partida ${node.code}`}>
      <header className="flex items-baseline justify-between gap-3 border-b pb-3">
        <div className="min-w-0">
          <p className="font-mono text-xs text-muted-foreground">Partida {node.code} · precio unitario directo</p>
          <h2 className="truncate text-base font-semibold" title={node.description}>
            {node.description}
          </h2>
        </div>
        <label className="w-40 shrink-0 space-y-0.5 text-right">
          <span className="text-xs text-muted-foreground">Precio unitario / {unit}</span>
          <span className="block rounded-md border">
            <NumericCell
              aria-label="Precio unitario directo"
              value={node.directUnitPrice}
              min={0}
              readOnly={readOnly}
              className="h-8 text-base font-semibold"
              onCommit={(directUnitPrice) => dispatch({ type: "UPDATE_NODE", id: node.id, patch: { directUnitPrice } })}
            />
          </span>
        </label>
      </header>
      <div className="flex-1 space-y-2 text-sm text-muted-foreground">
        <p>
          Esta partida se cotiza con un precio unitario directo, sin análisis de precios unitarios. No entra en la explosión de insumos ni en el
          desglose por mano de obra, materiales y equipos; en el FCC figura como servicio.
        </p>
        <p>Para sustentar el precio con recursos, rendimientos y cuadrillas, arme su APU.</p>
      </div>
      {!readOnly && (
        <footer className="border-t pt-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (window.confirm(`¿Armar el APU de la partida ${node.code}? El precio unitario pasará a ser el costo del APU (0 hasta agregar recursos).`)) {
                dispatch({ type: "SET_PRICING", id: node.id, mode: "APU" });
              }
            }}
          >
            <Calculator /> Armar APU
          </Button>
        </footer>
      )}
    </section>
  );
}
