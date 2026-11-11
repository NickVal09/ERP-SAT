"use client";

import * as React from "react";
import { Loader2, UserCog } from "lucide-react";
import { assignTeamAction } from "@/app/(erp)/operaciones/actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { selectClass } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";
import { ROLE_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";

type Member = { id: string; name: string; roles: string[] };

/** Residente (aprueba los partes) y supervisor de campo (los registra) de la OT. */
export function TeamAssign({ workOrderId, team, residentId, supervisorId }: { workOrderId: string; team: Member[]; residentId: string | null; supervisorId: string | null }) {
  const [resident, setResident] = React.useState(residentId ?? "");
  const [supervisor, setSupervisor] = React.useState(supervisorId ?? "");
  const { run, pending, message, clear } = useAction();
  const residents = team.filter((m) => m.roles.some((r) => r === "RESIDENTE" || r === "GERENTE_TECNICO" || r === "ADMIN"));
  const supervisors = team.filter((m) => m.roles.some((r) => r === "SUPERVISOR" || r === "RESIDENTE" || r === "ADMIN"));
  const label = (m: Member) => `${m.name} · ${m.roles.map((r) => ROLE_LABEL[r] ?? r).join(", ")}`;
  const dirty = resident !== (residentId ?? "") || supervisor !== (supervisorId ?? "");

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-xs font-medium">
          Residente (aprueba partes)
          <select className={cn(selectClass, "h-8 w-72")} value={resident} onChange={(e) => setResident(e.target.value)}>
            <option value="">— Sin asignar —</option>
            {residents.map((m) => (
              <option key={m.id} value={m.id}>
                {label(m)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium">
          Supervisor de campo (registra partes)
          <select className={cn(selectClass, "h-8 w-72")} value={supervisor} onChange={(e) => setSupervisor(e.target.value)}>
            <option value="">— Sin asignar —</option>
            {supervisors.map((m) => (
              <option key={m.id} value={m.id}>
                {label(m)}
              </option>
            ))}
          </select>
        </label>
        <Button size="sm" variant="outline" disabled={pending || !dirty} onClick={() => run(() => assignTeamAction({ workOrderId, residentId: resident || null, supervisorId: supervisor || null }))}>
          {pending ? <Loader2 className="animate-spin" /> : <UserCog />} Guardar equipo
        </Button>
      </div>
      <ActionMessage message={message} onClose={clear} />
    </div>
  );
}
