"use client";

import * as React from "react";
import { GraduationCap, Loader2, Trash2 } from "lucide-react";
import { addTrainingAction, deleteTrainingAction } from "@/app/(erp)/rrhh/actions";
import { TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn, fmt } from "@/lib/utils";

type Training = { id: string; name: string; provider: string | null; hours: number | null; completedAt: string; expiresAt: string | null };

const SUGGESTED = ["Inducción SSOMA", "Trabajos en altura", "Trabajos en caliente", "Bloqueo y etiquetado (LOTO)", "Espacios confinados", "Riesgo eléctrico (NFPA 70E)", "Izaje de cargas / rigger", "Primeros auxilios", "Uso de extintores"];

export function TrainingList({ employeeId, trainings, today, canEdit }: { employeeId: string; trainings: Training[]; today: string; canEdit: boolean }) {
  const { run, pending, message, clear } = useAction();
  const [name, setName] = React.useState("");
  const [provider, setProvider] = React.useState("");
  const [hours, setHours] = React.useState("");
  const [completedAt, setCompletedAt] = React.useState(today);
  const [expiresAt, setExpiresAt] = React.useState("");

  return (
    <div className="space-y-3">
      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[640px] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>Capacitación</th>
              <th className={TH}>Entidad</th>
              <th className={cn(TH, "text-right")}>Horas</th>
              <th className={TH}>Realizada</th>
              <th className={TH}>Vigencia</th>
              <th className={TH}>
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {trainings.map((t) => {
              const expired = t.expiresAt && t.expiresAt < today;
              return (
                <tr key={t.id} className="border-t">
                  <td className={TD}>{t.name}</td>
                  <td className={cn(TD, "text-muted-foreground")}>{t.provider ?? "—"}</td>
                  <td className={cn(TD, "text-right font-mono")}>{t.hours ?? "—"}</td>
                  <td className={TD}>{fmt.date(t.completedAt)}</td>
                  <td className={TD}>{t.expiresAt ? expired ? <Badge variant="destructive">Vencida {fmt.date(t.expiresAt)}</Badge> : fmt.date(t.expiresAt) : "Sin vencimiento"}</td>
                  <td className="px-3 py-1.5 text-right">
                    {canEdit && (
                      <Button size="icon" variant="ghost" disabled={pending} aria-label={`Eliminar ${t.name}`} onClick={() => window.confirm(`¿Eliminar la capacitación «${t.name}»?`) && run(() => deleteTrainingAction(t.id))}>
                        <Trash2 className="text-destructive" />
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
            {trainings.length === 0 && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-muted-foreground">
                  Sin capacitaciones registradas.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <div className="flex flex-wrap items-end gap-2 rounded-md border bg-card p-3">
          <label className="space-y-1 text-xs font-medium">
            Capacitación
            <Input list="trainings-suggested" value={name} onChange={(e) => setName(e.target.value)} className="h-8 w-60" />
            <datalist id="trainings-suggested">
              {SUGGESTED.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </label>
          <label className="space-y-1 text-xs font-medium">
            Entidad
            <Input value={provider} onChange={(e) => setProvider(e.target.value)} className="h-8 w-40" />
          </label>
          <label className="space-y-1 text-xs font-medium">
            Horas
            <Input type="number" min={0} value={hours} onChange={(e) => setHours(e.target.value)} className="h-8 w-20 text-right" />
          </label>
          <label className="space-y-1 text-xs font-medium">
            Realizada
            <Input type="date" value={completedAt} onChange={(e) => setCompletedAt(e.target.value)} className="h-8 w-40" />
          </label>
          <label className="space-y-1 text-xs font-medium">
            Vence
            <Input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} className="h-8 w-40" />
          </label>
          <Button
            size="sm"
            variant="outline"
            disabled={pending || name.trim().length < 3}
            onClick={() =>
              run(() => addTrainingAction({ employeeId, name, provider: provider || null, hours: hours ? Number(hours) : null, completedAt, expiresAt: expiresAt || null }), {
                onOk: () => {
                  setName("");
                  setProvider("");
                  setHours("");
                  setExpiresAt("");
                },
              })
            }
          >
            {pending ? <Loader2 className="animate-spin" /> : <GraduationCap />} Agregar
          </Button>
        </div>
      )}
      <ActionMessage message={message} onClose={clear} />
    </div>
  );
}
