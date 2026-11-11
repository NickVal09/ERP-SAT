"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Loader2, ShieldAlert, ShieldCheck, UserMinus, UserPlus } from "lucide-react";
import { assignEmployeesAction, releaseAssignmentAction } from "@/app/(erp)/rrhh/actions";
import { NUM, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn, fmt } from "@/lib/utils";
import type { CrewPlan } from "@/server/hr/hr.queries";
import type { WorkOrderPanelData } from "@/server/operations/operations.queries";

type Crew = WorkOrderPanelData["crew"];

/** Alerta visual de habilitación (SCTR / EMO): bloqueado, por vencer o vigente. */
export function FitnessBadge({ fitness, compact = false }: { fitness: { ok: boolean; blocks: string[]; warnings: string[] }; compact?: boolean }) {
  if (!fitness.ok)
    return (
      <Badge variant="destructive" title={fitness.blocks.join(" · ")}>
        <ShieldAlert className="size-3" aria-hidden /> {compact ? "No habilitado" : fitness.blocks.join(" · ")}
      </Badge>
    );
  if (fitness.warnings.length)
    return (
      <Badge variant="warning" title={fitness.warnings.join(" · ")}>
        <AlertTriangle className="size-3" aria-hidden /> {compact ? "Por vencer" : fitness.warnings.join(" · ")}
      </Badge>
    );
  return (
    <Badge variant="success">
      <ShieldCheck className="size-3" aria-hidden /> Habilitado
    </Badge>
  );
}

export function CrewPanel({ workOrderId, crew, plan, canAssign, today, plannedStart }: { workOrderId: string; crew: Crew; plan: CrewPlan | null; canAssign: boolean; today: string; plannedStart: string | null }) {
  const { run, pending, message, clear } = useAction();
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [filter, setFilter] = React.useState("");
  const [start, setStart] = React.useState(plannedStart && plannedStart > today ? plannedStart : today);
  const [hours, setHours] = React.useState(0);
  const blocked = crew.filter((c) => !c.fitness.ok).length;
  const toggle = (id: string) => setSelected((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const candidates = (plan?.candidates ?? []).filter((c) => !filter || `${c.name} ${c.dni} ${c.jobTitle}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="space-y-4">
      {blocked > 0 && (
        <p role="alert" className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <ShieldAlert className="size-4 shrink-0" aria-hidden /> {blocked} colaborador(es) asignado(s) sin habilitación vigente (SCTR / EMO): no deben ingresar a campo hasta regularizar.
        </p>
      )}

      {plan && plan.requirements.length > 0 && (
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[760px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Req. Personal (HH del presupuesto)</th>
                <th className={TH}>Cargos vinculados</th>
                <th className={cn(TH, "text-right")}>HH presup.</th>
                <th className={cn(TH, "text-right")}>HH asignadas</th>
                <th className={cn(TH, "text-right")}>Personas</th>
                <th className={cn(TH, "text-right")}>HH trabajadas</th>
              </tr>
            </thead>
            <tbody>
              {plan.requirements.map((r) => {
                const short = r.assignedHours < r.budgetHours * 0.9;
                return (
                  <tr key={r.resourceId} className="border-t">
                    <td className={TD}>
                      <span className="font-mono text-xs text-muted-foreground">{r.code}</span> {r.name}
                    </td>
                    <td className={cn(TD, "text-xs text-muted-foreground")}>{r.jobTitles.join(", ") || "Sin cargo vinculado"}</td>
                    <td className={NUM}>{fmt.money(r.budgetHours)}</td>
                    <td className={cn(NUM, short ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300")}>{fmt.money(r.assignedHours)}</td>
                    <td className={NUM}>{r.people}</td>
                    <td className={cn(NUM, r.workedHours > r.budgetHours && "text-destructive")}>{fmt.money(r.workedHours)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[820px] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>Colaborador</th>
              <th className={TH}>Cargo</th>
              <th className={TH}>Desde</th>
              <th className={cn(TH, "text-right")}>HH previstas</th>
              <th className={cn(TH, "text-right")}>HH trabajadas</th>
              <th className={TH}>SCTR / EMO</th>
              <th className={TH}>
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {crew.map((c) => (
              <tr key={c.id} className={cn("border-t", !c.fitness.ok && "bg-destructive/5")}>
                <td className={TD}>
                  <Link className="hover:underline" href={`/rrhh/personal/${c.employeeId}`}>
                    {c.name}
                  </Link>
                  <p className="font-mono text-xs text-muted-foreground">DNI {c.dni}</p>
                </td>
                <td className={cn(TD, "text-muted-foreground")}>{c.jobTitle}</td>
                <td className={cn(TD, "whitespace-nowrap")}>
                  {fmt.date(c.startDate)}
                  {c.endDate && <span className="text-xs text-muted-foreground"> → {fmt.date(c.endDate)}</span>}
                </td>
                <td className={NUM}>{fmt.money(c.plannedHours)}</td>
                <td className={NUM}>{fmt.money(c.workedHours)}</td>
                <td className={TD}>
                  <FitnessBadge fitness={c.fitness} />
                </td>
                <td className="px-3 py-1.5 text-right">
                  {canAssign && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      title="Liberar de la OT"
                      onClick={() => window.confirm(`¿Liberar a ${c.name} de esta OT?`) && run(() => releaseAssignmentAction(c.id))}
                    >
                      <UserMinus /> Liberar
                    </Button>
                  )}
                </td>
              </tr>
            ))}
            {crew.length === 0 && (
              <tr>
                <td colSpan={7} className="p-6 text-center text-muted-foreground">
                  Sin personal asignado. El supervisor puede cargar la cuadrilla asignada en el parte diario.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {canAssign && plan && (
        <details className="rounded-md border bg-card">
          <summary className="cursor-pointer select-none px-4 py-2.5 text-sm font-medium">
            <UserPlus className="mr-1 inline size-4 align-text-bottom" aria-hidden /> Asignar personal ({plan.candidates.length} disponibles)
          </summary>
          <div className="space-y-3 border-t p-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="space-y-1 text-xs font-medium">
                Buscar
                <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Nombre, DNI o cargo" className="h-8 w-56" />
              </label>
              <label className="space-y-1 text-xs font-medium">
                Desde
                <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="h-8 w-40" />
              </label>
              <label className="space-y-1 text-xs font-medium">
                HH previstas por persona
                <Input type="number" min={0} value={hours} onChange={(e) => setHours(Math.max(0, Number(e.target.value) || 0))} className="h-8 w-28 text-right" />
              </label>
              <Button
                size="sm"
                variant="brand"
                disabled={pending || selected.size === 0}
                onClick={() =>
                  run(() => assignEmployeesAction({ workOrderId, employeeIds: [...selected], startDate: start, plannedHours: hours }), {
                    onOk: () => setSelected(new Set()),
                  })
                }
              >
                {pending ? <Loader2 className="animate-spin" /> : <UserPlus />} Asignar {selected.size || ""}
              </Button>
            </div>
            <ul className="grid max-h-80 gap-1 overflow-auto sm:grid-cols-2">
              {candidates.map((c) => (
                <li key={c.id}>
                  <label className={cn("flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm", !c.fitness.ok && "cursor-not-allowed opacity-70", selected.has(c.id) && "border-brand-blue bg-accent")}>
                    <input type="checkbox" className="mt-1" disabled={!c.fitness.ok} checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{c.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {c.jobTitle} · DNI {c.dni}
                        {c.busyIn.length > 0 && ` · también en ${c.busyIn.join(", ")}`}
                      </span>
                      <span className="mt-1 block">
                        <FitnessBadge fitness={c.fitness} compact={c.fitness.ok} />
                      </span>
                    </span>
                  </label>
                </li>
              ))}
              {candidates.length === 0 && <li className="p-3 text-sm text-muted-foreground">No hay colaboradores disponibles con ese filtro.</li>}
            </ul>
            <p className="text-xs text-muted-foreground">Quien tenga el SCTR o el EMO vencido, pendiente de documento o «no apto» no se puede asignar: regularice primero su ficha en RR. HH.</p>
          </div>
        </details>
      )}
      <ActionMessage message={message} onClose={clear} />
    </div>
  );
}
