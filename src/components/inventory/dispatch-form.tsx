"use client";

import * as React from "react";
import { PackageMinus, PackagePlus, Wand2 } from "lucide-react";
import { dispatchAction } from "@/app/(erp)/almacen/despachos/actions";
import { NUM, TABLE_HEAD, TD, TH, EmptyRow } from "@/components/erp/page-parts";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { Labeled, selectClass, TextField } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/tooltip";
import { dispatchZeroHelp } from "@/lib/ui/help-texts";
import { cn, fmt } from "@/lib/utils";
import type { DispatchFormData } from "@/server/inventory/inventory.queries";
import { QtyInput } from "./qty-input";

type Mode = "DESPACHO" | "DEVOLUCION";
const EPS = 1e-9;

/**
 * Vale de salida a obra / devolución contra el requerimiento de materiales de la OT.
 * Despacho: máximo = mín(pendiente de entrega, libre + reservado para la OT en el almacén).
 * Devolución: máximo = entregado neto a la OT.
 */
export function DispatchForm({ data, mayCreate }: { data: DispatchFormData; mayCreate: boolean }) {
  const { workOrder, warehouses, lines } = data;
  const [mode, setMode] = React.useState<Mode>(data.canDispatch ? "DESPACHO" : "DEVOLUCION");
  const [warehouseId, setWarehouseId] = React.useState(() => {
    // Por defecto, el almacén donde la OT tiene más reservado (o el primero)
    const own = new Map<string, number>();
    for (const l of lines) for (const [wid, s] of Object.entries(l.stock)) own.set(wid, (own.get(wid) ?? 0) + s.own);
    const best = [...own.entries()].sort((a, b) => b[1] - a[1])[0];
    return best && best[1] > 0 ? best[0] : (warehouses[0]?.id ?? "");
  });
  const [qty, setQty] = React.useState<Record<string, number>>({});
  const [wbs, setWbs] = React.useState<Record<string, string>>({});
  const [documentRef, setDocumentRef] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const { run, pending, message, clear } = useAction();

  const rows = lines
    .filter((l) => (mode === "DESPACHO" ? l.required > 0 : l.delivered > 0))
    .map((l) => {
      const s = l.stock[warehouseId] ?? { physical: 0, own: 0, others: 0 };
      const free = Math.max(0, s.physical - s.own - s.others);
      const forOt = Math.max(0, s.physical - s.others);
      const max = mode === "DESPACHO" ? Math.max(0, Math.min(l.pending, forOt)) : l.delivered;
      return { ...l, here: s, free, max, value: qty[l.resourceId] ?? 0 };
    });
  const chosen = rows.filter((r) => r.value > 0);
  const overLimit = chosen.filter((r) => r.value > r.max + EPS);
  const disabled = !mayCreate || pending || !warehouseId || chosen.length === 0 || overLimit.length > 0;

  const switchMode = (m: Mode) => {
    setMode(m);
    setQty({});
    clear();
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled) return;
    run(
      () =>
        dispatchAction({
          mode,
          workOrderId: workOrder.id,
          warehouseId,
          documentRef: documentRef.trim() || null,
          notes: notes.trim() || null,
          lines: chosen.map((r) => ({ resourceId: r.resourceId, quantity: r.value, wbsItemId: wbs[r.resourceId] || null })),
        }),
      {
        onOk: () => {
          setQty({});
          setDocumentRef("");
          setNotes("");
        },
      },
    );
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
        <div className="inline-flex rounded-md border p-0.5" role="radiogroup" aria-label="Tipo de documento">
          {(
            [
              ["DESPACHO", "Despacho a obra", PackageMinus, data.canDispatch],
              ["DEVOLUCION", "Devolución de obra", PackagePlus, data.canReturn],
            ] as const
          ).map(([m, label, Icon, enabled]) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              disabled={!enabled}
              onClick={() => switchMode(m)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-40",
                mode === m ? "bg-brand-navy text-white" : "hover:bg-accent",
              )}
            >
              <Icon className="size-4" aria-hidden /> {label}
            </button>
          ))}
        </div>
        <Labeled id="dispatch-wh" label={mode === "DESPACHO" ? "Almacén de salida" : "Almacén de reingreso"} className="min-w-56">
          <select id="dispatch-wh" className={selectClass} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} · {w.name}
              </option>
            ))}
          </select>
        </Labeled>
        {mode === "DESPACHO" && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
            disabled={!mayCreate}
            onClick={() => setQty(Object.fromEntries(rows.filter((r) => r.max > 0).map((r) => [r.resourceId, r.max])))}
          >
            <Wand2 /> Despachar todo lo disponible
          </Button>
        )}
      </div>

      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[1000px] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>Código</th>
              <th className={TH}>Material</th>
              <th className={TH}>Und</th>
              <th className={`${TH} text-right`}>Requerido</th>
              <th className={`${TH} text-right`}>Entregado</th>
              <th className={`${TH} text-right`}>Pendiente</th>
              <th className={`${TH} text-right`} title="Reservado para esta OT en el almacén elegido">
                Reservado OT
              </th>
              <th className={`${TH} text-right`} title="Stock sin reservar en el almacén elegido">
                Libre
              </th>
              <th className={`${TH} text-right`}>{mode === "DESPACHO" ? "A despachar" : "A devolver"}</th>
              <th className={TH}>Partida</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.resourceId} className={cn("border-t", r.value > 0 && "bg-brand-blue/5")}>
                <td className={`${TD} whitespace-nowrap font-mono text-xs`}>{r.code}</td>
                <td className={TD}>{r.name}</td>
                <td className={`${TD} text-muted-foreground`}>{r.unit}</td>
                <td className={NUM}>{fmt.qty(r.required)}</td>
                <td className={NUM}>{fmt.qty(r.delivered)}</td>
                <td className={cn(NUM, r.pending > 0 ? "font-semibold" : "text-muted-foreground")}>{fmt.qty(r.pending)}</td>
                <td className={cn(NUM, "text-muted-foreground")}>{r.here.own > 0 ? fmt.qty(r.here.own) : "—"}</td>
                <td className={cn(NUM, r.free <= 0 && "text-muted-foreground")}>{fmt.qty(r.free)}</td>
                <td className="px-3 py-1.5 text-right">
                  {mode === "DESPACHO" && r.max <= 0 ? (
                    // Casilla deshabilitada: el envoltorio enfocable explica por qué no admite cantidad
                    <Hint help={dispatchZeroHelp({ pending: r.pending, physical: r.here.physical, others: r.here.others })} side="left" className="cursor-not-allowed">
                      <QtyInput label={`Cantidad de ${r.code}`} value={r.value} max={r.max} disabled onChange={() => {}} className="pointer-events-none" />
                    </Hint>
                  ) : (
                    <QtyInput
                      label={`Cantidad de ${r.code}`}
                      value={r.value}
                      max={r.max}
                      disabled={!mayCreate || r.max <= 0}
                      onChange={(n) => setQty((q) => ({ ...q, [r.resourceId]: n }))}
                    />
                  )}
                  <p className="mt-0.5 text-[11px] text-muted-foreground">máx. {fmt.qty(r.max)}</p>
                </td>
                <td className="px-3 py-1.5">
                  {r.sources.length > 1 ? (
                    <select
                      aria-label={`Partida de ${r.code}`}
                      className={`${selectClass} h-8 min-w-44 text-xs`}
                      value={wbs[r.resourceId] ?? ""}
                      onChange={(e) => setWbs((w) => ({ ...w, [r.resourceId]: e.target.value }))}
                    >
                      <option value="">Sin imputar</option>
                      {r.sources.map((s) => (
                        <option key={s.wbsItemId} value={s.wbsItemId}>
                          {s.code} · {s.description.slice(0, 50)}
                        </option>
                      ))}
                    </select>
                  ) : r.sources.length === 1 ? (
                    <span className="text-xs text-muted-foreground" title={r.sources[0]!.description}>
                      {r.sources[0]!.code}
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <EmptyRow colSpan={10}>
                {mode === "DESPACHO" ? "La cotización de esta OT no tiene materiales en su requerimiento." : "Aún no se entregaron materiales a esta OT."}
              </EmptyRow>
            )}
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <TextField
          label="N° de documento (opcional)"
          value={documentRef}
          onChange={setDocumentRef}
          maxLength={60}
          mono
          hint={mode === "DESPACHO" ? "Vacío = numeración automática VS-…" : "Vacío = numeración automática DV-…"}
        />
        <TextField label="Notas" value={notes} onChange={setNotes} maxLength={500} className="sm:col-span-2" placeholder="Recibe en obra, frente de trabajo, observaciones…" />
      </div>

      {overLimit.length > 0 && (
        <p className="text-sm text-destructive" role="alert">
          {overLimit.map((r) => r.code).join(", ")}: la cantidad supera el máximo permitido.
        </p>
      )}
      <ActionMessage message={message} onClose={clear} />
      <div className="flex flex-wrap items-center justify-end gap-3">
        <span className="text-sm text-muted-foreground">{chosen.length} material(es) en el documento</span>
        <Button type="submit" variant="brand" disabled={disabled}>
          {pending ? "Registrando…" : mode === "DESPACHO" ? "Registrar vale de salida" : "Registrar devolución"}
        </Button>
      </div>
      {!mayCreate && <p className="text-xs text-muted-foreground">Su rol solo puede consultar: registrar despachos requiere permiso de creación en Almacén.</p>}
    </form>
  );
}
