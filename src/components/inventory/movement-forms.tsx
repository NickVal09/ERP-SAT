"use client";

import * as React from "react";
import { ArrowLeftRight, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { stockMovementAction } from "@/app/(erp)/almacen/movimientos/actions";
import { NUM, TABLE_HEAD, TD, TH, EmptyRow } from "@/components/erp/page-parts";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { Labeled, selectClass, TextField } from "@/components/masters/form-parts";
import { NumberField } from "@/components/masters/number-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn, fmt } from "@/lib/utils";
import { QtyInput } from "./qty-input";

const EPS = 1e-9;

interface Warehouse {
  id: string;
  code: string;
  name: string;
}
interface Material {
  id: string;
  code: string;
  name: string;
  unit: string;
  baseCost: number;
}
interface StockCell {
  warehouseId: string;
  resourceId: string;
  physical: number;
  free: number;
  avgCost: number;
}

export interface MovementFormsProps {
  warehouses: Warehouse[];
  materials: Material[];
  stock: StockCell[];
  mayTransfer: boolean;
  mayAdjust: boolean;
}

/** Transferencias entre almacenes y ajustes de inventario (conteo físico, merma, hallazgo). */
export function MovementForms(props: MovementFormsProps) {
  const tabs = [
    props.mayTransfer && { key: "TRANSFERENCIA" as const, label: "Transferencia", icon: ArrowLeftRight },
    props.mayAdjust && { key: "AJUSTE" as const, label: "Ajuste de inventario", icon: SlidersHorizontal },
  ].filter((t): t is Exclude<typeof t, false> => Boolean(t));
  const [tab, setTab] = React.useState(tabs[0]?.key);
  if (!tab) return null;

  return (
    <div className="space-y-3 rounded-lg border bg-card p-3">
      <div className="flex flex-wrap gap-1" role="tablist">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn("inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm", tab === key ? "bg-brand-navy text-white" : "hover:bg-accent")}
          >
            <Icon className="size-4" aria-hidden /> {label}
          </button>
        ))}
      </div>
      {tab === "TRANSFERENCIA" ? <TransferForm {...props} /> : <AdjustForm {...props} />}
    </div>
  );
}

const stockOf = (stock: StockCell[], warehouseId: string, resourceId: string) => stock.find((s) => s.warehouseId === warehouseId && s.resourceId === resourceId);

function TransferForm({ warehouses, materials, stock }: MovementFormsProps) {
  const [from, setFrom] = React.useState(warehouses[0]?.id ?? "");
  const [to, setTo] = React.useState(warehouses[1]?.id ?? "");
  const [lines, setLines] = React.useState<{ resourceId: string; quantity: number }[]>([]);
  const [pick, setPick] = React.useState("");
  const [documentRef, setDocumentRef] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const { run, pending, message, clear } = useAction();

  const byId = new Map(materials.map((m) => [m.id, m]));
  const available = stock.filter((s) => s.warehouseId === from && s.free > 0 && !lines.some((l) => l.resourceId === s.resourceId));
  const rows = lines.map((l) => ({ ...l, mat: byId.get(l.resourceId), free: stockOf(stock, from, l.resourceId)?.free ?? 0 }));
  const over = rows.filter((r) => r.quantity > r.free + EPS);
  const chosen = rows.filter((r) => r.quantity > 0);
  const disabled = pending || !from || !to || from === to || chosen.length === 0 || over.length > 0;

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (disabled) return;
        run(
          () =>
            stockMovementAction({
              kind: "TRANSFERENCIA",
              fromWarehouseId: from,
              toWarehouseId: to,
              lines: chosen.map((r) => ({ resourceId: r.resourceId, quantity: r.quantity })),
              documentRef: documentRef.trim() || null,
              notes: notes.trim() || null,
            }),
          {
            onOk: () => {
              setLines([]);
              setDocumentRef("");
              setNotes("");
            },
          },
        );
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Labeled id="tr-from" label="Almacén de origen">
          <select
            id="tr-from"
            className={selectClass}
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setLines([]);
            }}
          >
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} · {w.name}
              </option>
            ))}
          </select>
        </Labeled>
        <Labeled id="tr-to" label="Almacén de destino" error={from && from === to ? "Debe ser distinto del origen" : null}>
          <select id="tr-to" className={selectClass} value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Elegir…</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} · {w.name}
              </option>
            ))}
          </select>
        </Labeled>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <Labeled id="tr-pick" label="Agregar material con stock libre en el origen" className="min-w-64 flex-1">
          <select id="tr-pick" className={selectClass} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">{available.length ? "Elegir material…" : "Sin stock libre en el almacén de origen"}</option>
            {available.map((s) => {
              const m = byId.get(s.resourceId);
              return (
                <option key={s.resourceId} value={s.resourceId}>
                  {m?.code} · {m?.name} — libre {fmt.qty(s.free)} {m?.unit}
                </option>
              );
            })}
          </select>
        </Labeled>
        <Button
          type="button"
          variant="outline"
          className="h-9"
          disabled={!pick}
          onClick={() => {
            setLines((ls) => [...ls, { resourceId: pick, quantity: 0 }]);
            setPick("");
          }}
        >
          <Plus /> Agregar
        </Button>
      </div>

      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[620px] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>Código</th>
              <th className={TH}>Material</th>
              <th className={TH}>Und</th>
              <th className={`${TH} text-right`}>Libre en origen</th>
              <th className={`${TH} text-right`}>A transferir</th>
              <th className={TH}>
                <span className="sr-only">Quitar</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.resourceId} className="border-t">
                <td className={`${TD} font-mono text-xs`}>{r.mat?.code}</td>
                <td className={TD}>{r.mat?.name}</td>
                <td className={`${TD} text-muted-foreground`}>{r.mat?.unit}</td>
                <td className={NUM}>{fmt.qty(r.free)}</td>
                <td className="px-3 py-1.5 text-right">
                  <QtyInput label={`Cantidad de ${r.mat?.code}`} value={r.quantity} max={r.free} onChange={(n) => setLines((ls) => ls.map((l) => (l.resourceId === r.resourceId ? { ...l, quantity: n } : l)))} />
                </td>
                <td className="px-3 py-1.5 text-right">
                  <Button type="button" variant="ghost" size="icon" aria-label={`Quitar ${r.mat?.code}`} onClick={() => setLines((ls) => ls.filter((l) => l.resourceId !== r.resourceId))}>
                    <Trash2 />
                  </Button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <EmptyRow colSpan={6}>Agregue los materiales a transferir.</EmptyRow>}
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="N° de guía interna (opcional)" value={documentRef} onChange={setDocumentRef} maxLength={60} mono hint="Vacío = numeración automática TR-…" />
        <TextField label="Notas" value={notes} onChange={setNotes} maxLength={500} className="sm:col-span-2" />
      </div>
      {over.length > 0 && (
        <p className="text-sm text-destructive" role="alert">
          {over.map((r) => r.mat?.code).join(", ")}: supera el stock libre del almacén de origen.
        </p>
      )}
      <ActionMessage message={message} onClose={clear} />
      <div className="flex justify-end">
        <Button type="submit" variant="brand" disabled={disabled}>
          {pending ? "Registrando…" : "Registrar transferencia"}
        </Button>
      </div>
    </form>
  );
}

function AdjustForm({ warehouses, materials, stock }: MovementFormsProps) {
  const [warehouseId, setWarehouseId] = React.useState(warehouses[0]?.id ?? "");
  const [filter, setFilter] = React.useState("");
  const [resourceId, setResourceId] = React.useState("");
  const [direction, setDirection] = React.useState<"POSITIVO" | "NEGATIVO">("POSITIVO");
  const [quantity, setQuantity] = React.useState(0);
  const [unitCost, setUnitCost] = React.useState<number | null>(null);
  const [reason, setReason] = React.useState("");
  const { run, pending, message, clear } = useAction();

  const text = filter.trim().toLowerCase();
  const options = (text ? materials.filter((m) => m.code.toLowerCase().includes(text) || m.name.toLowerCase().includes(text)) : materials).slice(0, 300);
  const mat = materials.find((m) => m.id === resourceId);
  const cell = resourceId ? stockOf(stock, warehouseId, resourceId) : undefined;
  const free = cell?.free ?? 0;
  const over = direction === "NEGATIVO" && quantity > free + EPS;
  const defaultCost = cell && cell.avgCost > 0 ? cell.avgCost : (mat?.baseCost ?? 0);
  const disabled = pending || !warehouseId || !resourceId || !(quantity > 0) || over || reason.trim().length < 3;

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (disabled) return;
        run(
          () =>
            stockMovementAction({
              kind: "AJUSTE",
              warehouseId,
              resourceId,
              direction,
              quantity,
              unitCost: direction === "POSITIVO" ? unitCost : null,
              reason: reason.trim(),
            }),
          {
            onOk: () => {
              setQuantity(0);
              setUnitCost(null);
              setReason("");
            },
          },
        );
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Labeled id="aj-wh" label="Almacén">
          <select id="aj-wh" className={selectClass} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} · {w.name}
              </option>
            ))}
          </select>
        </Labeled>
        <Labeled id="aj-filter" label="Buscar material">
          <Input id="aj-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Código o descripción" />
        </Labeled>
        <Labeled id="aj-mat" label="Material">
          <select id="aj-mat" className={selectClass} value={resourceId} onChange={(e) => setResourceId(e.target.value)}>
            <option value="">Elegir…</option>
            {mat && !options.includes(mat) && (
              <option value={mat.id}>
                {mat.code} · {mat.name}
              </option>
            )}
            {options.map((m) => (
              <option key={m.id} value={m.id}>
                {m.code} · {m.name}
              </option>
            ))}
          </select>
        </Labeled>
      </div>

      {mat && (
        <p className="text-sm text-muted-foreground">
          Saldo en el almacén: <span className="font-mono">{fmt.qty(cell?.physical ?? 0)}</span> {mat.unit} · libre <span className="font-mono">{fmt.qty(free)}</span> · costo promedio{" "}
          <span className="font-mono">{fmt.money(cell?.avgCost ?? 0)}</span>
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-4">
        <Labeled id="aj-dir" label="Tipo de ajuste">
          <select id="aj-dir" className={selectClass} value={direction} onChange={(e) => setDirection(e.target.value as "POSITIVO" | "NEGATIVO")}>
            <option value="POSITIVO">Positivo (+): sobrante, hallazgo</option>
            <option value="NEGATIVO">Negativo (−): faltante, merma</option>
          </select>
        </Labeled>
        <NumberField label={`Cantidad${mat ? ` (${mat.unit})` : ""}`} value={quantity} onChange={(v) => setQuantity(v ?? 0)} decimals={4} hint={direction === "NEGATIVO" ? `Máximo ${fmt.qty(free)} (stock libre)` : undefined} />
        {direction === "POSITIVO" && (
          <NumberField label="Costo unitario (S/)" value={unitCost} onChange={setUnitCost} nullable decimals={4} placeholder={fmt.money(defaultCost)} hint="Vacío = costo promedio vigente o de lista" />
        )}
      </div>
      <TextField label="Motivo del ajuste" value={reason} onChange={setReason} maxLength={500} placeholder="Conteo físico del 08/11, merma por manipulación…" error={reason.length > 0 && reason.trim().length < 3 ? "Describa el motivo" : null} />
      {over && (
        <p className="text-sm text-destructive" role="alert">
          No se puede rebajar más que el stock libre ({fmt.qty(free)}); lo reservado para OTs no se ajusta.
        </p>
      )}
      <ActionMessage message={message} onClose={clear} />
      <div className="flex justify-end">
        <Button type="submit" variant="brand" disabled={disabled}>
          {pending ? "Registrando…" : "Registrar ajuste"}
        </Button>
      </div>
    </form>
  );
}
