"use client";

import * as React from "react";
import { CalendarCog, Flag, Loader2, Wand2 } from "lucide-react";
import { initScheduleAction, rebaselineAction, replanScheduleAction } from "@/app/(erp)/operaciones/actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { selectClass, textareaClass } from "@/components/masters/form-parts";
import { TABLE_HEAD, TH } from "@/components/erp/page-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { SchedulePageData } from "@/server/operations/schedule.queries";

type Task = SchedulePageData["tasks"][number];

interface Row {
  taskId: string;
  code: string;
  description: string;
  dailyOutput: number | null;
  qty: number;
  unit: string;
  crews: number;
  durationDays: number;
  preds: string;
  type: "FS" | "SS";
  lagDays: number;
}

const toRow = (t: Task, codeOf: Map<string, string>): Row => ({
  taskId: t.id,
  code: t.code,
  description: t.description,
  dailyOutput: t.dailyOutput,
  qty: t.qty,
  unit: t.unit,
  crews: t.crews,
  durationDays: t.durationDays,
  preds: t.predecessors.map((p) => codeOf.get(p.id) ?? "").filter(Boolean).join(", "),
  type: t.predecessors[0]?.type ?? "FS",
  lagDays: t.predecessors[0]?.lagDays ?? 0,
});

/** Reprogramación: cuadrillas (o duración sin APU), predecesoras, tipo y desfase; y la fecha de inicio. */
export function ScheduleEditor({ workOrderId, tasks, start }: { workOrderId: string; tasks: Task[]; start: string }) {
  const codeOf = React.useMemo(() => new Map(tasks.map((t) => [t.id, t.code])), [tasks]);
  const idOf = React.useMemo(() => new Map(tasks.map((t) => [t.code.trim().toUpperCase(), t.id])), [tasks]);
  const [rows, setRows] = React.useState(() => tasks.map((t) => toRow(t, codeOf)));
  const [startDate, setStartDate] = React.useState(start);
  const { run, pending, message, clear, setMessage } = useAction();
  React.useEffect(() => setRows(tasks.map((t) => toRow(t, codeOf))), [tasks, codeOf]);

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const dur = (r: Row) => (r.dailyOutput ? Math.max(1, Math.ceil(r.qty / (r.dailyOutput * r.crews) - 1e-9)) : r.durationDays);

  const submit = () => {
    const out: { taskId: string; crews: number; durationDays: number; predecessorIds: string[]; lagDays: number; type: "FS" | "SS" }[] = [];
    for (const r of rows) {
      const codes = r.preds.split(/[,;\s]+/).map((c) => c.trim().toUpperCase()).filter(Boolean);
      const ids: string[] = [];
      for (const c of codes) {
        const id = idOf.get(c);
        if (!id) return setMessage({ kind: "error", text: `Partida ${r.code}: la predecesora «${c}» no existe en esta OT.` });
        if (id === r.taskId) return setMessage({ kind: "error", text: `Partida ${r.code}: no puede depender de sí misma.` });
        ids.push(id);
      }
      out.push({ taskId: r.taskId, crews: r.crews, durationDays: r.durationDays, predecessorIds: ids, lagDays: r.lagDays, type: r.type });
    }
    run(() => replanScheduleAction({ workOrderId, startDate, tasks: out }));
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-xs font-medium">
          Inicio de la obra
          <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-8 w-40" />
        </label>
        <p className="max-w-xl text-xs text-muted-foreground">
          Con rendimiento del APU la duración sale de <b>metrado ÷ (rendimiento × cuadrillas)</b>. Predecesoras: códigos de partida separados por coma. FS = fin-inicio, SS = inicio-inicio; el desfase
          es en días hábiles. La línea base no cambia al reprogramar.
        </p>
      </div>
      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[860px] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>Partida</th>
              <th className={cn(TH, "text-right")}>Rendimiento</th>
              <th className={cn(TH, "text-right")}>Cuadrillas</th>
              <th className={cn(TH, "text-right")}>Días háb.</th>
              <th className={TH}>Predecesoras</th>
              <th className={TH}>Tipo</th>
              <th className={cn(TH, "text-right")}>Desfase</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.taskId} className="border-t">
                <td className="px-3 py-1.5">
                  <span className="font-mono text-xs">{r.code}</span> <span className="text-xs text-muted-foreground">{r.description}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono text-xs tabular-nums">{r.dailyOutput ? `${r.dailyOutput.toLocaleString("es-PE", { maximumFractionDigits: 2 })} ${r.unit}/d` : "—"}</td>
                <td className="px-3 py-1.5 text-right">
                  <Input type="number" min={1} max={50} value={r.crews} onChange={(e) => set(i, { crews: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })} className="ml-auto h-8 w-16 text-right" aria-label={`Cuadrillas de ${r.code}`} disabled={!r.dailyOutput} />
                </td>
                <td className="px-3 py-1.5 text-right">
                  {r.dailyOutput ? (
                    <span className="font-mono tabular-nums">{dur(r)}</span>
                  ) : (
                    <Input type="number" min={1} max={2000} value={r.durationDays} onChange={(e) => set(i, { durationDays: Math.max(1, Number(e.target.value) || 1) })} className="ml-auto h-8 w-20 text-right" aria-label={`Duración de ${r.code}`} />
                  )}
                </td>
                <td className="px-3 py-1.5">
                  <Input value={r.preds} onChange={(e) => set(i, { preds: e.target.value })} placeholder="—" className="h-8 w-40 font-mono text-xs" aria-label={`Predecesoras de ${r.code}`} />
                </td>
                <td className="px-3 py-1.5">
                  <select className={cn(selectClass, "h-8 w-20")} value={r.type} onChange={(e) => set(i, { type: e.target.value as "FS" | "SS" })} aria-label={`Tipo de dependencia de ${r.code}`}>
                    <option value="FS">FS</option>
                    <option value="SS">SS</option>
                  </select>
                </td>
                <td className="px-3 py-1.5 text-right">
                  <Input type="number" min={-365} max={365} value={r.lagDays} onChange={(e) => set(i, { lagDays: Math.trunc(Number(e.target.value) || 0) })} className="ml-auto h-8 w-16 text-right" aria-label={`Desfase de ${r.code}`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="brand" size="sm" disabled={pending} onClick={submit}>
          {pending ? <Loader2 className="animate-spin" /> : <CalendarCog />} Reprogramar
        </Button>
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => setRows(tasks.map((t) => toRow(t, codeOf)))}>
          Descartar cambios
        </Button>
      </div>
      <ActionMessage message={message} onClose={clear} />
    </div>
  );
}

/** Nueva versión de la línea base (gerencia): exige el motivo. */
export function RebaselineButton({ workOrderId, nextVersion }: { workOrderId: string; nextVersion: number }) {
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const { run, pending, message, clear } = useAction();
  return (
    <div className="space-y-2">
      <Button size="sm" variant="outline" onClick={() => setOpen((v) => !v)}>
        <Flag /> Fijar línea base v{nextVersion}
      </Button>
      {open && (
        <div className="max-w-lg space-y-1.5 rounded-md border bg-card p-3">
          <p className="text-xs text-muted-foreground">La línea base vigente pasa a ser la programación actual. Las versiones anteriores se conservan sin cambios (la contractual es la v1).</p>
          <textarea className={textareaClass} rows={2} maxLength={500} placeholder="Motivo: p. ej. ampliación de plazo aprobada por el cliente (carta N°…)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Motivo de la nueva línea base" />
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" variant="brand" disabled={pending || reason.trim().length < 5} onClick={() => run(() => rebaselineAction({ workOrderId, reason }), { onOk: () => setOpen(false) })}>
              {pending && <Loader2 className="animate-spin" />} Fijar línea base
            </Button>
          </div>
        </div>
      )}
      <ActionMessage message={message} onClose={clear} />
    </div>
  );
}

/** Para OT anteriores al módulo: genera el cronograma desde el APU y fija la línea base contractual. */
export function InitScheduleButton({ workOrderId }: { workOrderId: string }) {
  const { run, pending, message, clear } = useAction();
  return (
    <div className="space-y-2">
      <Button variant="brand" size="sm" disabled={pending} onClick={() => run(() => initScheduleAction(workOrderId))}>
        {pending ? <Loader2 className="animate-spin" /> : <Wand2 />} Generar cronograma desde el APU
      </Button>
      <ActionMessage message={message} onClose={clear} />
    </div>
  );
}
