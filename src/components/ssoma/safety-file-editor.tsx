"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Plus, RefreshCw, Save, Trash2, X } from "lucide-react";
import { deleteIpercRowAction, recompileSafetyFileAction, saveIpercRowAction, setTaskProceduresAction } from "@/app/(erp)/ssoma/actions";
import { EmptyRow, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { selectClass, textareaClass } from "@/components/masters/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IPERC_INDEX, PETAR_SHORT, RISK_CLASS, RISK_LABEL, riskLevel, probabilityIndex, type PetarType } from "@/lib/ssoma/catalog";
import { cn } from "@/lib/utils";
import type { SafetyFileData } from "@/server/ssoma/ssoma.queries";

type Task = SafetyFileData["tasks"][number];
type Row = SafetyFileData["iperc"][number];
type Option = SafetyFileData["procedureOptions"][number];

const SOURCE_LABEL: Record<string, string> = { MANUAL: "Elegido", AUTO: "Automático", SUGERIDO: "Sugerido" };

function PetarBadges({ types }: { types: PetarType[] }) {
  if (types.length === 0) return <span className="text-xs text-muted-foreground">No exige</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {types.map((t) => (
        <Badge key={t} variant="warning">
          PETAR {PETAR_SHORT[t]}
        </Badge>
      ))}
    </span>
  );
}

export function RiskChip({ score, level }: { score: number; level: keyof typeof RISK_LABEL }) {
  return (
    <span className={cn("inline-flex whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-medium", RISK_CLASS[level])}>
      {score} · {RISK_LABEL[level]}
    </span>
  );
}

/** Recompilar el legajo (conserva la IPERC editada) o rehacer la IPERC desde los PETS. */
export function RecompileButtons({ workOrderId }: { workOrderId: string }) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => recompileSafetyFileAction(workOrderId, false), { onOk: () => router.refresh() })}>
          {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />} Actualizar legajo
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            if (confirm("¿Rehacer la matriz IPERC desde los PETS? Se pierden los ajustes hechos a mano.")) run(() => recompileSafetyFileAction(workOrderId, true), { onOk: () => router.refresh() });
          }}
        >
          Rehacer IPERC
        </Button>
      </div>
      <ActionMessage message={message} onClose={clear} />
    </div>
  );
}

// -----------------------------------------------------------------------------
//  PETS por partida
// -----------------------------------------------------------------------------

export function TaskProcedures({ workOrderId, tasks, options, canEdit }: { workOrderId: string; tasks: Task[]; options: Option[]; canEdit: boolean }) {
  const [editing, setEditing] = React.useState<string | null>(null);
  return (
    <div className="overflow-auto rounded-md border">
      <table className="w-full min-w-[820px] text-sm">
        <thead className={TABLE_HEAD}>
          <tr>
            <th className={TH}>Partida</th>
            <th className={TH}>PETS / instructivos</th>
            <th className={TH}>Permisos</th>
            <th className={TH}>Origen</th>
            <th className={TH} />
          </tr>
        </thead>
        <tbody className="divide-y">
          {tasks.length === 0 && <EmptyRow colSpan={5}>La OT no tiene partidas.</EmptyRow>}
          {tasks.map((t) => (
            <React.Fragment key={t.wbsItemId}>
              <tr className="align-top">
                <td className={TD}>
                  <span className="font-mono text-xs">{t.code}</span> {t.description}
                </td>
                <td className={TD}>
                  {t.procedureCodes.length === 0 ? (
                    <span className="text-xs text-muted-foreground">Sin PETS</span>
                  ) : (
                    <span className="flex flex-wrap gap-1">
                      {t.procedureCodes.map((c) => (
                        <Link key={c} href={`/biblioteca/${c}`} className="rounded border px-1.5 font-mono text-xs hover:bg-accent">
                          {c}
                        </Link>
                      ))}
                    </span>
                  )}
                </td>
                <td className={TD}>
                  <PetarBadges types={t.petar} />
                </td>
                <td className={cn(TD, "text-xs text-muted-foreground")}>{SOURCE_LABEL[t.source] ?? t.source}</td>
                <td className={cn(TD, "text-right")}>
                  {canEdit && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(editing === t.wbsItemId ? null : t.wbsItemId)} aria-label={`Editar PETS de ${t.code}`}>
                      <Pencil />
                    </Button>
                  )}
                </td>
              </tr>
              {editing === t.wbsItemId && (
                <tr>
                  <td colSpan={5} className="bg-muted/30 p-3">
                    <ProcedurePicker workOrderId={workOrderId} task={t} options={options} onDone={() => setEditing(null)} />
                  </td>
                </tr>
              )}
            </React.Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProcedurePicker({ workOrderId, task, options, onDone }: { workOrderId: string; task: Task; options: Option[]; onDone: () => void }) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [codes, setCodes] = React.useState<string[]>(task.procedureCodes);
  const [q, setQ] = React.useState("");
  const term = q.trim().toLowerCase();
  const list = options.filter((o) => !term || `${o.code} ${o.title}`.toLowerCase().includes(term));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-medium">
          PETS de {task.code} {task.description}
        </p>
        <Input className="ml-auto h-8 max-w-64" placeholder="Filtrar" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filtrar procedimientos" />
      </div>
      <ul className="grid max-h-64 gap-1 overflow-auto rounded-md border bg-background p-2 sm:grid-cols-2">
        {list.map((o) => (
          <li key={o.code}>
            <label className="flex cursor-pointer items-start gap-2 rounded px-1 py-0.5 text-sm hover:bg-muted/50">
              <input
                type="checkbox"
                className="mt-1"
                checked={codes.includes(o.code)}
                onChange={(e) => setCodes((c) => (e.target.checked ? [...c, o.code] : c.filter((x) => x !== o.code)))}
              />
              <span>
                <span className="font-mono text-xs">{o.code}</span> {o.title}
                {o.petar.length > 0 && <span className="ml-1 text-xs text-amber-700 dark:text-amber-300">(PETAR {o.petar.map((p) => PETAR_SHORT[p]).join(", ")})</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="brand"
          disabled={pending}
          onClick={() =>
            run(() => setTaskProceduresAction({ workOrderId, wbsItemId: task.wbsItemId, codes }), {
              onOk: () => {
                onDone();
                router.refresh();
              },
            })
          }
        >
          {pending ? <Loader2 className="animate-spin" /> : <Save />} Guardar PETS de la partida
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancelar
        </Button>
        <span className="text-xs text-muted-foreground">Al guardar se actualizan los PETAR exigidos y la matriz IPERC.</span>
      </div>
      <ActionMessage message={message} onClose={clear} />
    </div>
  );
}

// -----------------------------------------------------------------------------
//  Matriz IPERC
// -----------------------------------------------------------------------------

type Draft = Omit<Row, "id" | "procedureCode"> & { id: string | null };

const blank = (): Draft => ({
  id: null,
  wbsItemId: null,
  activity: "",
  task: null,
  hazard: "",
  risk: "",
  peopleIdx: 2,
  procedureIdx: 1,
  trainingIdx: 2,
  exposureIdx: 2,
  severity: 2,
  controls: "",
  residualProb: 5,
  residualSeverity: 2,
  responsible: null,
});

function levels(r: Pick<Row, "peopleIdx" | "procedureIdx" | "trainingIdx" | "exposureIdx" | "severity" | "residualProb" | "residualSeverity">) {
  const p = probabilityIndex(r);
  return { p, initial: riskLevel(p, r.severity), residual: r.residualProb != null && r.residualSeverity != null ? riskLevel(r.residualProb, r.residualSeverity) : null };
}

export function IpercMatrix({ workOrderId, rows, tasks, canEdit }: { workOrderId: string; rows: Row[]; tasks: Task[]; canEdit: boolean }) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const significant = rows.filter((r) => (levels(r).residual ?? levels(r).initial).significant).length;

  const save = () =>
    draft &&
    run(() => saveIpercRowAction({ ...draft, workOrderId }), {
      onOk: () => {
        setDraft(null);
        router.refresh();
      },
    });
  const remove = (id: string) => {
    if (confirm("¿Eliminar esta fila de la matriz IPERC?")) run(() => deleteIpercRowAction(id), { onOk: () => router.refresh() });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>
          {rows.length} peligro(s) · <strong className={significant ? "text-destructive" : ""}>{significant} riesgo(s) significativo(s)</strong> tras los controles. Probabilidad = A + B + C + D
          (personas expuestas, procedimientos, capacitación, exposición); nivel = probabilidad × severidad.
        </span>
        {canEdit && (
          <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={() => setDraft(blank())}>
            <Plus /> Agregar peligro
          </Button>
        )}
      </div>
      {draft && !draft.id && <IpercForm draft={draft} setDraft={setDraft} tasks={tasks} onSave={save} pending={pending} />}
      <ActionMessage message={message} onClose={clear} />
      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[1200px] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>Actividad / tarea</th>
              <th className={TH}>Peligro</th>
              <th className={TH}>Riesgo</th>
              <th className={cn(TH, "text-center")} title="A personas · B procedimientos · C capacitación · D exposición">
                A B C D
              </th>
              <th className={cn(TH, "text-center")}>S</th>
              <th className={TH}>Nivel inicial</th>
              <th className={TH}>Medidas de control</th>
              <th className={TH}>Residual</th>
              <th className={TH} />
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.length === 0 && <EmptyRow colSpan={9}>Sin filas: vincule PETS a las partidas o agregue peligros a mano.</EmptyRow>}
            {rows.map((r) => {
              const l = levels(r);
              return (
                <React.Fragment key={r.id}>
                  <tr className="align-top">
                    <td className={cn(TD, "max-w-56")}>
                      <span className="line-clamp-2">{r.activity}</span>
                      {r.task && <span className="block text-xs text-muted-foreground">{r.task}</span>}
                    </td>
                    <td className={cn(TD, "max-w-48")}>{r.hazard}</td>
                    <td className={cn(TD, "max-w-48")}>{r.risk}</td>
                    <td className={cn(TD, "whitespace-nowrap text-center font-mono text-xs")}>
                      {r.peopleIdx} {r.procedureIdx} {r.trainingIdx} {r.exposureIdx}
                      <span className="block text-muted-foreground">IP {l.p}</span>
                    </td>
                    <td className={cn(TD, "text-center font-mono")}>{r.severity}</td>
                    <td className={TD}>
                      <RiskChip score={l.initial.score} level={l.initial.level} />
                    </td>
                    <td className={cn(TD, "max-w-80 text-xs")}>
                      {r.controls}
                      {r.responsible && <span className="block text-muted-foreground">Resp.: {r.responsible}</span>}
                    </td>
                    <td className={TD}>{l.residual ? <RiskChip score={l.residual.score} level={l.residual.level} /> : "—"}</td>
                    <td className={cn(TD, "whitespace-nowrap text-right")}>
                      {canEdit && (
                        <>
                          <Button type="button" size="icon" variant="ghost" aria-label="Editar fila" onClick={() => setDraft({ ...r })}>
                            <Pencil />
                          </Button>
                          <Button type="button" size="icon" variant="ghost" aria-label="Eliminar fila" disabled={pending} onClick={() => remove(r.id)}>
                            <Trash2 />
                          </Button>
                        </>
                      )}
                    </td>
                  </tr>
                  {draft?.id === r.id && (
                    <tr>
                      <td colSpan={9} className="bg-muted/30 p-3">
                        <IpercForm draft={draft} setDraft={setDraft} tasks={tasks} onSave={save} pending={pending} />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function IdxSelect({ label, value, options, onChange }: { label: string; value: number; options: readonly string[]; onChange: (v: number) => void }) {
  return (
    <label className="space-y-1 text-xs font-medium text-muted-foreground">
      {label}
      <select className={selectClass} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options.map((o, i) => (
          <option key={o} value={i + 1}>
            {i + 1} · {o}
          </option>
        ))}
      </select>
    </label>
  );
}

function IpercForm({ draft, setDraft, tasks, onSave, pending }: { draft: Draft; setDraft: (d: Draft | null) => void; tasks: Task[]; onSave: () => void; pending: boolean }) {
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const l = levels(draft);
  const lbl = "space-y-1 text-xs font-medium text-muted-foreground";
  return (
    <div className="space-y-3 rounded-md border bg-card p-3">
      <div className="grid gap-3 md:grid-cols-3">
        <label className={lbl}>
          Partida
          <select
            className={selectClass}
            value={draft.wbsItemId ?? ""}
            onChange={(e) => {
              const t = tasks.find((x) => x.wbsItemId === e.target.value);
              set({ wbsItemId: e.target.value || null, ...(t && !draft.activity ? { activity: `${t.code} ${t.description}` } : {}) });
            }}
          >
            <option value="">— General de la obra —</option>
            {tasks.map((t) => (
              <option key={t.wbsItemId} value={t.wbsItemId}>
                {t.code} · {t.description}
              </option>
            ))}
          </select>
        </label>
        <label className={lbl}>
          Actividad *
          <Input value={draft.activity} maxLength={300} onChange={(e) => set({ activity: e.target.value })} />
        </label>
        <label className={lbl}>
          Tarea
          <Input value={draft.task ?? ""} maxLength={300} onChange={(e) => set({ task: e.target.value || null })} />
        </label>
        <label className={lbl}>
          Peligro *
          <Input value={draft.hazard} maxLength={300} onChange={(e) => set({ hazard: e.target.value })} />
        </label>
        <label className={lbl}>
          Riesgo *
          <Input value={draft.risk} maxLength={300} onChange={(e) => set({ risk: e.target.value })} />
        </label>
        <label className={lbl}>
          Responsable
          <Input value={draft.responsible ?? ""} maxLength={120} onChange={(e) => set({ responsible: e.target.value || null })} />
        </label>
      </div>
      <div className="grid gap-3 md:grid-cols-5">
        <IdxSelect label="A · Personas expuestas" value={draft.peopleIdx} options={IPERC_INDEX.people} onChange={(v) => set({ peopleIdx: v })} />
        <IdxSelect label="B · Procedimientos" value={draft.procedureIdx} options={IPERC_INDEX.procedure} onChange={(v) => set({ procedureIdx: v })} />
        <IdxSelect label="C · Capacitación" value={draft.trainingIdx} options={IPERC_INDEX.training} onChange={(v) => set({ trainingIdx: v })} />
        <IdxSelect label="D · Exposición" value={draft.exposureIdx} options={IPERC_INDEX.exposure} onChange={(v) => set({ exposureIdx: v })} />
        <IdxSelect label="S · Severidad" value={draft.severity} options={IPERC_INDEX.severity} onChange={(v) => set({ severity: v })} />
      </div>
      <label className={cn(lbl, "block")}>
        Medidas de control (eliminación, sustitución, ingeniería, administrativas, EPP) *
        <textarea className={textareaClass} rows={3} maxLength={2000} value={draft.controls} onChange={(e) => set({ controls: e.target.value })} />
      </label>
      <div className="flex flex-wrap items-end gap-3">
        <span className="text-xs">
          Inicial: <RiskChip score={l.initial.score} level={l.initial.level} />
        </span>
        <label className={lbl}>
          Probabilidad residual (4–12)
          <Input type="number" min={4} max={12} className="w-28" value={draft.residualProb ?? ""} onChange={(e) => set({ residualProb: e.target.value ? Number(e.target.value) : null })} />
        </label>
        <IdxSelect label="Severidad residual" value={draft.residualSeverity ?? draft.severity} options={IPERC_INDEX.severity} onChange={(v) => set({ residualSeverity: v })} />
        {l.residual && (
          <span className="text-xs">
            Residual: <RiskChip score={l.residual.score} level={l.residual.level} />
          </span>
        )}
        <div className="ml-auto flex gap-2">
          <Button type="button" size="sm" variant="brand" disabled={pending} onClick={onSave}>
            {pending ? <Loader2 className="animate-spin" /> : <Save />} Guardar fila
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>
            <X /> Cancelar
          </Button>
        </div>
      </div>
    </div>
  );
}
