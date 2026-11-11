"use client";

/**
 * Explosión de insumos de una revisión: requerimiento consolidado por recurso
 * (SUMIF de los APU), cruce con almacén y SolPeds ya emitidas, y generación de
 * la Solicitud de Pedido con lo pendiente. Las cantidades se recalculan en el
 * servidor al generar; aquí solo se eligen los recursos.
 */
import * as React from "react";
import { ChevronDown, ChevronRight, Download, FileText, PackagePlus, Search, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CATEGORY_DOT, CATEGORY_LABEL } from "@/components/budget/resource-picker";
import { QuoteTabs } from "@/components/quotes/quote-tabs";
import { RESOURCE_CATEGORIES, type ResourceCategory, type SupplyAction } from "@/lib/engine/apu-engine";
import { REQUISITION_STATUS_LABEL, STATUS_LABEL } from "@/lib/labels";
import { cn, fmt } from "@/lib/utils";
import type { InsumosPageData, SupplyRow } from "@/server/logistics/insumos.queries";

type ActionResult = { ok: true; message: string } | { ok: false; error: string };

interface Props {
  data: InsumosPageData;
  generateAction: (input: { quoteId: string; resourceIds: string[]; requiredDate: string | null; notes: string | null }) => Promise<ActionResult>;
  cancelAction: (input: { quoteId: string; requisitionId: string; reason: string }) => Promise<ActionResult>;
}

const qtyFmt = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 2 });
const qty = (n: number) => qtyFmt.format(n);

const ACTION_BADGE: Record<SupplyAction, { label: string; variant: "warning" | "success" | "outline" | "secondary" }> = {
  COMPRA: { label: "Compra", variant: "warning" },
  STOCK: { label: "Stock", variant: "success" },
  CONTRATACION: { label: "Contratación", variant: "outline" },
  ALQUILER: { label: "Alquiler", variant: "warning" },
  EQUIPO_PROPIO: { label: "Equipo propio", variant: "secondary" },
  SUBCONTRATO: { label: "Subcontrato", variant: "warning" },
  PORCENTUAL: { label: "% de MO", variant: "secondary" },
};

const VIA_REQUISITION: SupplyAction[] = ["COMPRA", "ALQUILER", "SUBCONTRATO"];
const CANCELLABLE = ["BORRADOR", "PENDIENTE_APROBACION", "APROBADA"];

export function SupplyPlanView({ data, generateAction, cancelAction }: Props) {
  const { quote, rows, summary } = data;
  const [filter, setFilter] = React.useState<"ALL" | ResourceCategory>("ALL");
  const [search, setSearch] = React.useState("");
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
  const selectableIds = React.useMemo(() => rows.filter((r) => r.selectable).map((r) => r.resourceId), [rows]);
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set(selectableIds));
  const [requiredDate, setRequiredDate] = React.useState(data.suggestedRequiredDate);
  const [notes, setNotes] = React.useState("");
  const [message, setMessage] = React.useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [isPending, startTransition] = React.useTransition();

  // Tras generar/anular, el servidor devuelve otro plan: reiniciar la selección
  React.useEffect(() => setSelected(new Set(selectableIds)), [selectableIds]);

  const visible = React.useMemo(() => {
    const words = fold(search).split(/\s+/).filter(Boolean);
    return rows.filter((r) => (filter === "ALL" || r.category === filter) && words.every((w) => fold(`${r.code} ${r.name}`).includes(w)));
  }, [rows, filter, search]);

  const chosen = rows.filter((r) => r.selectable && selected.has(r.resourceId));
  const chosenCost = chosen.reduce((s, r) => s + r.pendingCost, 0);
  const visibleSelectable = visible.filter((r) => r.selectable);
  const allVisibleChosen = visibleSelectable.length > 0 && visibleSelectable.every((r) => selected.has(r.resourceId));
  const roundingDiff = summary.explosionTotal - summary.directCost;

  const toggle = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };

  const run = (fn: () => Promise<ActionResult>) =>
    startTransition(async () => {
      setMessage(null);
      const res = await fn();
      setMessage(res.ok ? { kind: "ok", text: res.message } : { kind: "error", text: res.error });
    });

  const generate = () =>
    run(() => generateAction({ quoteId: quote.id, resourceIds: chosen.map((r) => r.resourceId), requiredDate: requiredDate || null, notes: notes.trim() || null }));

  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-6">
      <header className="space-y-3 border-b pb-4">
        <QuoteTabs quoteId={quote.id} active="insumos" />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-lg font-semibold">
                {quote.code} <span className="text-muted-foreground">Rev {quote.revision}</span>
              </h1>
              <Badge variant={quote.isLocked ? "secondary" : "outline"}>{STATUS_LABEL[quote.status]}</Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              Explosión de insumos · {quote.title} · {quote.clientName}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => downloadCsv(rows, `${quote.code}-Rev${quote.revision}-insumos.csv`)}>
            <Download /> Exportar CSV
          </Button>
        </div>
      </header>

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

      {/* Resumen por categoría */}
      <section aria-label="Resumen" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <SummaryCard title={`Costo directo (${quote.currency === "PEN" ? "S/" : "US$"})`} value={fmt.money(summary.explosionTotal)}>
          Presupuesto {fmt.money(summary.directCost)}
          {Math.abs(roundingDiff) >= 0.005 && <> · dif. por redondeo {fmt.money(roundingDiff)}</>}
        </SummaryCard>
        <SummaryCard title={CATEGORY_LABEL.MANO_DE_OBRA} dot={CATEGORY_DOT.MANO_DE_OBRA} value={fmt.money(summary.byCategory.MANO_DE_OBRA)}>
          {qty(summary.laborHours)} hh
          {summary.headcount != null && <> · ≈ {qty(summary.headcount)} personas en {summary.workingDays} días</>}
        </SummaryCard>
        {(["MATERIAL", "EQUIPO_HERRAMIENTA", "SUBCONTRATO"] as const).map((c) => (
          <SummaryCard key={c} title={CATEGORY_LABEL[c]} dot={CATEGORY_DOT[c]} value={fmt.money(summary.byCategory[c])}>
            {summary.pendingByCategory[c] > 0 ? <>Por pedir {fmt.money(summary.pendingByCategory[c])} (costo)</> : "Nada pendiente de pedir"}
          </SummaryCard>
        ))}
      </section>

      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex flex-wrap rounded-md border p-0.5 text-sm" role="tablist" aria-label="Categoría">
          {(["ALL", ...RESOURCE_CATEGORIES] as const).map((c) => (
            <button
              key={c}
              role="tab"
              aria-selected={filter === c}
              onClick={() => setFilter(c)}
              className={cn("rounded px-2.5 py-1", filter === c ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground")}
            >
              {c === "ALL" ? `Todos (${rows.length})` : `${CATEGORY_LABEL[c]} (${rows.filter((r) => r.category === c).length})`}
            </button>
          ))}
        </div>
        <label className="relative ml-auto">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            aria-label="Buscar recurso"
            placeholder="Buscar código o descripción"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 w-60 rounded-md border border-input bg-background pl-8 pr-2 text-sm"
          />
        </label>
      </div>

      {data.generateBlockedReason && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">{data.generateBlockedReason}</p>
      )}

      {/* Tabla */}
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full min-w-[1040px] text-sm">
          <thead className="bg-muted text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="w-9 px-2 py-2">
                {data.canGenerate && visibleSelectable.length > 0 && (
                  <input
                    type="checkbox"
                    aria-label="Seleccionar todos los pendientes visibles"
                    checked={allVisibleChosen}
                    onChange={() =>
                      setSelected((s) => {
                        const next = new Set(s);
                        for (const r of visibleSelectable) {
                          if (allVisibleChosen) next.delete(r.resourceId);
                          else next.add(r.resourceId);
                        }
                        return next;
                      })
                    }
                  />
                )}
              </th>
              <th className="px-2 py-2 text-left font-medium">Recurso</th>
              <th className="px-2 py-2 text-left font-medium">Und.</th>
              <th className="px-2 py-2 text-right font-medium" title="Σ metrado × cantidad del APU">Requerido</th>
              <th className="px-2 py-2 text-right font-medium" title="Valorizado a precios del APU (cuadra con el presupuesto)">Valor APU</th>
              <th className="px-2 py-2 text-right font-medium" title="Stock para el proyecto: físico − reservado para otras OT + ya entregado a esta OT">Stock</th>
              <th className="px-2 py-2 text-right font-medium" title="Ya incluido en SolPeds de esta revisión">Pedido</th>
              <th className="px-2 py-2 text-right font-medium">Por pedir</th>
              <th className="px-2 py-2 text-right font-medium" title="Por pedir × costo de compra (sin marginar)">Costo ref.</th>
              <th className="px-2 py-2 text-left font-medium">Abastecimiento</th>
            </tr>
          </thead>
          {RESOURCE_CATEGORIES.map((category) => {
            const group = visible.filter((r) => r.category === category);
            if (group.length === 0) return null;
            return (
              <tbody key={category} className="border-t">
                <tr className="bg-muted/40 text-xs font-semibold">
                  <td />
                  <td colSpan={3} className="px-2 py-1.5">
                    <span className={cn("mr-1.5 inline-block size-2 rounded-full", CATEGORY_DOT[category])} />
                    {CATEGORY_LABEL[category]}
                  </td>
                  <td className="px-2 text-right font-mono tabular-nums">{fmt.money(group.reduce((s, r) => s + r.budgetValue, 0))}</td>
                  <td colSpan={3} />
                  <td className="px-2 text-right font-mono tabular-nums">{fmt.money(group.reduce((s, r) => s + r.pendingCost, 0))}</td>
                  <td />
                </tr>
                {group.map((r) => (
                  <RowView
                    key={r.resourceId}
                    row={r}
                    canSelect={data.canGenerate && r.selectable}
                    checked={selected.has(r.resourceId)}
                    onCheck={() => setSelected((s) => toggle(s, r.resourceId))}
                    open={expanded.has(r.resourceId)}
                    onToggle={() => setExpanded((s) => toggle(s, r.resourceId))}
                  />
                ))}
              </tbody>
            );
          })}
          {visible.length === 0 && (
            <tbody>
              <tr>
                <td colSpan={10} className="p-8 text-center text-muted-foreground">
                  {rows.length === 0 ? "El presupuesto no tiene partidas con APU." : "Sin coincidencias."}
                </td>
              </tr>
            </tbody>
          )}
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        No incluye gastos generales (residente, SSOMA, fianzas). Las herramientas como % de MO se muestran en soles.
      </p>

      {/* Generar SolPed */}
      {data.canGenerate && selectableIds.length === 0 && (
        <p className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm">
          Todo lo que se gestiona por SolPed ya está pedido o cubierto por stock.
        </p>
      )}
      {data.canGenerate && selectableIds.length > 0 && (
        <section aria-label="Generar solicitud de pedido" className="sticky bottom-0 z-10 flex flex-wrap items-end gap-3 rounded-lg border bg-background/95 p-3 shadow-sm backdrop-blur">
          <div className="min-w-[12rem] flex-1 text-sm">
            <p className="font-medium">
              {chosen.length === 0 ? "Nada seleccionado" : `${chosen.length} ítem(s) seleccionados`}
            </p>
            <p className="text-xs text-muted-foreground">Costo de referencia {fmt.currency(chosenCost, quote.currency)} (sin IGV)</p>
          </div>
          <label className="space-y-0.5 text-xs">
            <span className="text-muted-foreground">Fecha requerida en obra</span>
            <input
              type="date"
              min={data.today}
              value={requiredDate}
              onChange={(e) => setRequiredDate(e.target.value)}
              className="block h-9 rounded-md border border-input bg-background px-2 text-sm"
            />
          </label>
          <label className="min-w-[14rem] flex-1 space-y-0.5 text-xs">
            <span className="text-muted-foreground">Observaciones</span>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={`Explosión de insumos ${quote.code} Rev ${quote.revision}`}
              maxLength={1000}
              className="block h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
            />
          </label>
          <Button onClick={generate} disabled={isPending || chosen.length === 0}>
            <PackagePlus /> {isPending ? "Generando…" : "Generar SolPed"}
          </Button>
        </section>
      )}

      <RequisitionList data={data} pending={isPending} onCancel={(requisitionId, reason) => run(() => cancelAction({ quoteId: quote.id, requisitionId, reason }))} />
    </div>
  );
}

// --- Fila --------------------------------------------------------------------------

function RowView({ row: r, canSelect, checked, onCheck, open, onToggle }: { row: SupplyRow; canSelect: boolean; checked: boolean; onCheck: () => void; open: boolean; onToggle: () => void }) {
  const viaRequisition = VIA_REQUISITION.includes(r.action);
  const stocked = r.category === "MATERIAL";
  const badge = viaRequisition && r.pending === 0 && r.requested > 0 ? { label: "Pedido", variant: "success" as const } : ACTION_BADGE[r.action];
  const dash = <span className="text-muted-foreground">—</span>;

  return (
    <>
      <tr className={cn("border-t border-dashed", checked && canSelect && "bg-primary/5")}>
        <td className="px-2 text-center">
          {canSelect && <input type="checkbox" aria-label={`Incluir ${r.code} en la SolPed`} checked={checked} onChange={onCheck} />}
        </td>
        <td className="px-2 py-1">
          <button type="button" onClick={onToggle} className="flex w-full items-start gap-1 text-left" aria-expanded={open} title="Ver partidas que lo usan">
            {open ? <ChevronDown className="mt-0.5 size-3.5 shrink-0" /> : <ChevronRight className="mt-0.5 size-3.5 shrink-0" />}
            <span className="min-w-0">
              <span className="block font-mono text-[10px] leading-tight text-muted-foreground">{r.code}</span>
              <span className="block leading-tight">{r.name}</span>
            </span>
          </button>
        </td>
        <td className="px-2 text-xs text-muted-foreground">{r.unit}</td>
        <td className="px-2 text-right font-mono tabular-nums">{r.isPercentage ? fmt.money(r.required) : qty(r.required)}</td>
        <td className="px-2 text-right font-mono tabular-nums" title={r.isPercentage ? undefined : `${fmt.money(r.unitPrice)} / ${r.unit}`}>
          {fmt.money(r.budgetValue)}
        </td>
        <td className="px-2 text-right font-mono tabular-nums">
          {stocked ? (
            <>
              {qty(r.stock)}
              {r.onOrder > 0 && <span className="block text-[10px] text-muted-foreground">+{qty(r.onOrder)} en tránsito</span>}
            </>
          ) : (
            dash
          )}
        </td>
        <td className="px-2 text-right font-mono tabular-nums">{viaRequisition ? qty(r.requested) : dash}</td>
        <td className="px-2 text-right font-mono font-semibold tabular-nums">
          {viaRequisition ? (
            qty(r.pending)
          ) : r.headcount != null ? (
            <span className="font-sans text-xs font-normal text-muted-foreground" title="Personal promedio = hh / (días hábiles × jornada)">
              ≈ {qty(r.headcount)} pers.
            </span>
          ) : (
            dash
          )}
        </td>
        <td className="px-2 text-right font-mono tabular-nums" title={viaRequisition ? `${fmt.money(r.costPrice)} / ${r.unit}` : undefined}>
          {viaRequisition ? fmt.money(r.pendingCost) : dash}
        </td>
        <td className="px-2">
          <Badge variant={badge.variant}>{badge.label}</Badge>
          {r.leadTimeDays != null && r.pending > 0 && <span className="ml-1 text-[10px] text-muted-foreground">entrega {r.leadTimeDays} d</span>}
        </td>
      </tr>
      {open && (
        <tr className="bg-muted/20">
          <td />
          <td colSpan={9} className="px-2 pb-2 pt-1">
            <ul className="space-y-0.5 text-xs">
              {r.sources.map((s) => (
                <li key={s.code} className="flex gap-3">
                  <span className="w-16 shrink-0 font-mono text-muted-foreground">{s.code}</span>
                  <span className="min-w-0 flex-1 truncate">{s.description}</span>
                  <span className="font-mono tabular-nums">
                    {r.isPercentage ? fmt.money(s.quantity) : `${qty(s.quantity)} ${r.unit}`}
                  </span>
                </li>
              ))}
            </ul>
          </td>
        </tr>
      )}
    </>
  );
}

// --- SolPeds emitidas ---------------------------------------------------------------

function RequisitionList({ data, pending, onCancel }: { data: InsumosPageData; pending: boolean; onCancel: (id: string, reason: string) => void }) {
  const [open, setOpen] = React.useState<string | null>(null);
  const [cancelling, setCancelling] = React.useState<string | null>(null);
  const [reason, setReason] = React.useState("");
  const { requisitions, quote } = data;

  return (
    <section aria-labelledby="solped-title" className="space-y-2 pt-2">
      <h2 id="solped-title" className="text-sm font-semibold">
        Solicitudes de pedido (SolPed) de esta revisión
      </h2>
      {requisitions.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aún no se generan SolPeds.</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {requisitions.map((p) => {
            const isOpen = open === p.id;
            const voided = p.status === "ANULADA";
            return (
              <li key={p.id} className={cn("text-sm", voided && "opacity-60")}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
                  <button type="button" onClick={() => setOpen(isOpen ? null : p.id)} className="flex items-center gap-1.5 font-mono font-medium" aria-expanded={isOpen}>
                    {isOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                    <FileText className="size-3.5" /> {p.number}
                  </button>
                  <Badge variant={voided ? "secondary" : "outline"}>{REQUISITION_STATUS_LABEL[p.status] ?? p.status}</Badge>
                  <span className="text-xs text-muted-foreground">
                    {fmt.dateTime(p.createdAt)} · {p.requestedBy}
                    {p.requiredDate && <> · requerida {p.requiredDate.split("-").reverse().join("/")}</>}
                  </span>
                  <span className="ml-auto font-mono tabular-nums">{fmt.currency(p.total, quote.currency)}</span>
                  {data.canCancel && CANCELLABLE.includes(p.status) && cancelling !== p.id && (
                    <Button variant="ghost" size="sm" className="text-destructive" disabled={pending} onClick={() => { setCancelling(p.id); setReason(""); }}>
                      <XCircle /> Anular
                    </Button>
                  )}
                </div>
                {cancelling === p.id && (
                  <form
                    className="flex flex-wrap items-center gap-2 px-3 pb-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (reason.trim()) {
                        onCancel(p.id, reason);
                        setCancelling(null);
                      }
                    }}
                  >
                    <input
                      autoFocus
                      aria-label={`Motivo de anulación de ${p.number}`}
                      placeholder="Motivo de la anulación"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      className="h-8 min-w-[16rem] flex-1 rounded-md border border-input bg-background px-2 text-sm"
                    />
                    <Button type="submit" size="sm" variant="destructive" disabled={pending || !reason.trim()}>
                      Anular SolPed
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setCancelling(null)}>
                      Cancelar
                    </Button>
                  </form>
                )}
                {isOpen && (
                  <div className="overflow-x-auto px-3 pb-3">
                    {p.notes && <p className="mb-1 text-xs text-muted-foreground">{p.notes}</p>}
                    <table className="w-full min-w-[640px] text-xs">
                      <thead className="text-muted-foreground">
                        <tr>
                          <th className="py-1 text-left font-medium">Recurso</th>
                          <th className="text-left font-medium">Und.</th>
                          <th className="text-right font-medium">Requerido</th>
                          <th className="text-right font-medium">Stock al pedir</th>
                          <th className="text-right font-medium">Cantidad</th>
                          <th className="text-right font-medium">Costo unit.</th>
                          <th className="text-right font-medium">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {p.lines.map((l) => (
                          <tr key={l.id} className="border-t border-dashed">
                            <td className="py-1">
                              <span className="font-mono text-muted-foreground">{l.code}</span> {l.name}
                            </td>
                            <td>{l.unit}</td>
                            <td className="text-right font-mono tabular-nums">{qty(l.requiredQty)}</td>
                            <td className="text-right font-mono tabular-nums">{l.category === "MATERIAL" ? qty(l.stockAvailable) : "—"}</td>
                            <td className="text-right font-mono font-semibold tabular-nums">{qty(l.quantity)}</td>
                            <td className="text-right font-mono tabular-nums">{fmt.money(l.unitPrice)}</td>
                            <td className="text-right font-mono tabular-nums">{fmt.money(l.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// --- Utilidades ------------------------------------------------------------------------

function SummaryCard({ title, value, dot, children }: { title: string; value: string; dot?: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {dot && <span className={cn("inline-block size-2 rounded-full", dot)} />}
        {title}
      </p>
      <p className="font-mono text-lg font-semibold tabular-nums">{value}</p>
      {children && <p className="text-xs text-muted-foreground">{children}</p>}
    </div>
  );
}

function fold(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** CSV con BOM (Excel abre bien tildes); separador coma y punto decimal (configuración es-PE). */
function downloadCsv(rows: SupplyRow[], fileName: string) {
  const header = ["Categoría", "Código", "Recurso", "Unidad", "Requerido", "Precio APU", "Valor APU", "Stock", "En tránsito", "Pedido", "Por pedir", "Costo unit. ref.", "Costo ref. por pedir", "Abastecimiento", "Partidas"];
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((r) =>
    [
      CATEGORY_LABEL[r.category], r.code, r.name, r.unit, r.required, r.unitPrice, r.budgetValue, r.stock, r.onOrder, r.requested, r.pending,
      r.costPrice, r.pendingCost, ACTION_BADGE[r.action].label, r.sources.map((s) => `${s.code}: ${s.quantity}`).join(" | "),
    ]
      .map(cell)
      .join(","),
  );
  const blob = new Blob(["﻿" + [header.map(cell).join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
