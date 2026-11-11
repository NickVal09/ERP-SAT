"use client";

import * as React from "react";
import { Loader2, Pencil, Plus, Save, X } from "lucide-react";
import { saveJobTitleAction } from "@/app/(erp)/rrhh/actions";
import { TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { selectClass } from "@/components/masters/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type JobTitle = { id: string; code: string; name: string; specialty: string | null; isActive: boolean; laborResourceId: string | null; laborResource: string | null; employees: number };
type Draft = { id: string | null; code: string; name: string; specialty: string; laborResourceId: string; isActive: boolean };

const blank: Draft = { id: null, code: "", name: "", specialty: "", laborResourceId: "", isActive: true };

/** Cargos / especialidades. El recurso de mano de obra vincula el cargo con el APU (tarifa y Req. Personal HH). */
export function JobTitleEditor({ jobTitles, laborResources, canEdit }: { jobTitles: JobTitle[]; laborResources: { id: string; label: string }[]; canEdit: boolean }) {
  const { run, pending, message, clear } = useAction();
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const form = draft && (
    <tr className="border-t bg-accent/40">
      <td className="px-2 py-1.5">
        <Input value={draft.code} onChange={(e) => set({ code: e.target.value })} className="h-8 w-24 font-mono" placeholder="ELE-OF" aria-label="Código" />
      </td>
      <td className="px-2 py-1.5">
        <Input value={draft.name} onChange={(e) => set({ name: e.target.value })} className="h-8" placeholder="Oficial electricista" aria-label="Nombre del cargo" />
      </td>
      <td className="px-2 py-1.5">
        <Input value={draft.specialty} onChange={(e) => set({ specialty: e.target.value })} className="h-8" placeholder="Electricidad" aria-label="Especialidad" />
      </td>
      <td className="px-2 py-1.5">
        <select className={cn(selectClass, "h-8")} value={draft.laborResourceId} onChange={(e) => set({ laborResourceId: e.target.value })} aria-label="Recurso de mano de obra">
          <option value="">— Sin vincular —</option>
          {laborResources.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
      </td>
      <td className="px-2 py-1.5 text-center">
        <input type="checkbox" checked={draft.isActive} onChange={(e) => set({ isActive: e.target.checked })} aria-label="Activo" />
      </td>
      <td className="px-2 py-1.5 text-right" colSpan={2}>
        <div className="flex justify-end gap-1">
          <Button
            size="sm"
            variant="brand"
            disabled={pending || draft.code.trim().length < 2 || draft.name.trim().length < 3}
            onClick={() =>
              run(() => saveJobTitleAction({ id: draft.id, code: draft.code, name: draft.name, specialty: draft.specialty || null, laborResourceId: draft.laborResourceId || null, isActive: draft.isActive }), {
                onOk: () => setDraft(null),
              })
            }
          >
            {pending ? <Loader2 className="animate-spin" /> : <Save />} Guardar
          </Button>
          <Button size="icon" variant="ghost" onClick={() => setDraft(null)} aria-label="Cancelar">
            <X />
          </Button>
        </div>
      </td>
    </tr>
  );

  return (
    <div className="space-y-3">
      {canEdit && !draft && (
        <Button size="sm" variant="brand" onClick={() => setDraft(blank)}>
          <Plus /> Nuevo cargo
        </Button>
      )}
      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[900px] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>Código</th>
              <th className={TH}>Cargo</th>
              <th className={TH}>Especialidad</th>
              <th className={TH}>Recurso MO del APU (tarifa)</th>
              <th className={cn(TH, "text-center")}>Activo</th>
              <th className={cn(TH, "text-right")}>Personal</th>
              <th className={TH}>
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {draft && !draft.id && form}
            {jobTitles.map((j) =>
              draft?.id === j.id ? (
                <React.Fragment key={j.id}>{form}</React.Fragment>
              ) : (
                <tr key={j.id} className="border-t">
                  <td className={cn(TD, "font-mono text-xs")}>{j.code}</td>
                  <td className={TD}>{j.name}</td>
                  <td className={cn(TD, "text-muted-foreground")}>{j.specialty ?? "—"}</td>
                  <td className={cn(TD, "text-xs")}>{j.laborResource ?? <span className="text-amber-700 dark:text-amber-300">Sin vincular: el parte usará el recurso que elija el supervisor</span>}</td>
                  <td className={cn(TD, "text-center")}>{j.isActive ? <Badge variant="success">Sí</Badge> : <Badge variant="secondary">No</Badge>}</td>
                  <td className={cn(TD, "text-right font-mono")}>{j.employees}</td>
                  <td className="px-3 py-1.5 text-right">
                    {canEdit && (
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Editar ${j.name}`}
                        onClick={() => setDraft({ id: j.id, code: j.code, name: j.name, specialty: j.specialty ?? "", laborResourceId: j.laborResourceId ?? "", isActive: j.isActive })}
                      >
                        <Pencil />
                      </Button>
                    )}
                  </td>
                </tr>
              ),
            )}
            {jobTitles.length === 0 && !draft && (
              <tr>
                <td colSpan={7} className="p-6 text-center text-muted-foreground">
                  Sin cargos registrados.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <ActionMessage message={message} onClose={clear} />
    </div>
  );
}
