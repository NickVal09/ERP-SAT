"use client";

import * as React from "react";
import { CalendarCheck, Loader2 } from "lucide-react";
import { recordAttendanceAction } from "@/app/(erp)/rrhh/actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { selectClass } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ATTENDANCE_STATUS_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";

type Status = "PRESENTE" | "FALTA" | "DESCANSO_MEDICO" | "VACACIONES" | "PERMISO";

/** Registro manual en el tareo (lo normal es que llegue del parte diario aprobado). */
export function AttendanceForm({ employees, workOrders, defaultDate }: { employees: { id: string; label: string }[]; workOrders: { id: string; number: string; title: string }[]; defaultDate: string }) {
  const { run, pending, message, clear } = useAction();
  const [employeeId, setEmployeeId] = React.useState("");
  const [date, setDate] = React.useState(defaultDate);
  const [status, setStatus] = React.useState<Status>("FALTA");
  const [workOrderId, setWorkOrderId] = React.useState("");
  const [hn, setHn] = React.useState(8);
  const [h25, setH25] = React.useState(0);
  const [h35, setH35] = React.useState(0);
  const [notes, setNotes] = React.useState("");
  const present = status === "PRESENTE";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="space-y-1 text-xs font-medium">
          Colaborador
          <select className={cn(selectClass, "h-8 w-80")} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            <option value="">— Elija —</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium">
          Fecha
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-8 w-40" />
        </label>
        <label className="space-y-1 text-xs font-medium">
          Estado
          <select className={cn(selectClass, "h-8 w-44")} value={status} onChange={(e) => setStatus(e.target.value as Status)}>
            {Object.entries(ATTENDANCE_STATUS_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium">
          OT
          <select className={cn(selectClass, "h-8 w-48")} value={workOrderId} onChange={(e) => setWorkOrderId(e.target.value)}>
            <option value="">— Ninguna —</option>
            {workOrders.map((w) => (
              <option key={w.id} value={w.id}>
                {w.number}
              </option>
            ))}
          </select>
        </label>
        {present && (
          <>
            {(
              [
                ["HN", hn, setHn],
                ["H 25 %", h25, setH25],
                ["H 35 %", h35, setH35],
              ] as const
            ).map(([label, value, set]) => (
              <label key={label} className="space-y-1 text-xs font-medium">
                {label}
                <Input type="number" min={0} max={24} step="0.5" value={value} onChange={(e) => set(Math.max(0, Math.min(24, Number(e.target.value) || 0)))} className="h-8 w-20 text-right" />
              </label>
            ))}
          </>
        )}
        <label className="space-y-1 text-xs font-medium">
          Nota
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} placeholder="Certificado médico N°…" className="h-8 w-56" />
        </label>
        <Button
          size="sm"
          variant="outline"
          disabled={pending || !employeeId}
          onClick={() =>
            run(() =>
              recordAttendanceAction({
                employeeId,
                date,
                status,
                workOrderId: workOrderId || null,
                normalHours: present ? hn : 0,
                overtime25Hours: present ? h25 : 0,
                overtime35Hours: present ? h35 : 0,
                notes: notes || null,
              }),
            )
          }
        >
          {pending ? <Loader2 className="animate-spin" /> : <CalendarCheck />} Registrar
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Las horas de domingo o feriado se registran como dominical/feriado. Un día con horas de un parte aprobado no admite ausencia: corrija el parte.</p>
      <ActionMessage message={message} onClose={clear} />
    </div>
  );
}
