"use client";

import * as React from "react";
import { AlertTriangle, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { EmployeeOption } from "@/server/ssoma/ssoma.queries";

/**
 * Selección de trabajadores con su habilitación (SCTR / EMO) en la fecha. Los no
 * habilitados no se pueden marcar cuando `requireFit` (PETAR, ATS). La cuadrilla
 * de la OT (personal con partes en la OT) aparece primero.
 */
export function WorkerPicker({
  employees,
  workOrderId,
  value,
  onChange,
  requireFit = true,
  max,
}: {
  employees: EmployeeOption[];
  workOrderId?: string;
  value: string[];
  onChange: (ids: string[]) => void;
  requireFit?: boolean;
  max?: number;
}) {
  const [q, setQ] = React.useState("");
  const selected = new Set(value);
  const crew = (e: EmployeeOption) => !!workOrderId && e.workOrderIds.includes(workOrderId);
  const list = React.useMemo(() => {
    const term = q.trim().toLowerCase();
    return employees
      .filter((e) => !term || `${e.name} ${e.dni} ${e.jobTitle}`.toLowerCase().includes(term))
      .sort((a, b) => Number(crew(b)) - Number(crew(a)) || a.name.localeCompare(b.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employees, q, workOrderId]);
  const toggle = (id: string) => onChange(selected.has(id) ? value.filter((v) => v !== id) : max === 1 ? [id] : [...value, id]);
  const crewIds = employees.filter((e) => crew(e) && (!requireFit || e.fitOk)).map((e) => e.id);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <Search className="absolute left-2 top-2.5 size-4 text-muted-foreground" aria-hidden />
          <Input className="pl-8" placeholder="Buscar por nombre, DNI o cargo" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar trabajador" />
        </div>
        {max !== 1 && crewIds.length > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={() => onChange([...new Set([...value, ...crewIds])])}>
            <Users /> Cuadrilla de la OT ({crewIds.length})
          </Button>
        )}
        <span className="text-xs text-muted-foreground">{value.length} seleccionado(s)</span>
      </div>
      <ul className="max-h-72 divide-y overflow-auto rounded-md border">
        {list.length === 0 && <li className="p-4 text-center text-sm text-muted-foreground">Sin trabajadores activos que coincidan.</li>}
        {list.map((e) => {
          const blocked = requireFit && !e.fitOk;
          return (
            <li key={e.id}>
              <label className={cn("flex items-start gap-2 px-3 py-2 text-sm", blocked ? "cursor-not-allowed opacity-70" : "cursor-pointer hover:bg-muted/50")}>
                <input
                  type={max === 1 ? "radio" : "checkbox"}
                  className="mt-1 size-4"
                  checked={selected.has(e.id)}
                  disabled={blocked && !selected.has(e.id)}
                  onChange={() => toggle(e.id)}
                />
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{e.name}</span> <span className="text-xs text-muted-foreground">· DNI {e.dni} · {e.jobTitle}</span>
                  {crew(e) && <span className="ml-1 rounded bg-brand-blue/10 px-1 text-[10px] font-medium uppercase text-brand-blue">cuadrilla</span>}
                  {!e.fitOk && (
                    <span className="mt-0.5 flex items-center gap-1 text-xs text-destructive">
                      <AlertTriangle className="size-3" aria-hidden /> No habilitado: {e.fitBlocks.join(", ")}
                    </span>
                  )}
                  {e.fitOk && e.fitWarnings.length > 0 && <span className="mt-0.5 block text-xs text-amber-700 dark:text-amber-300">{e.fitWarnings.join(", ")}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
