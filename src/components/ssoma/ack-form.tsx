"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Users } from "lucide-react";
import { createAcksAction } from "@/app/(erp)/ssoma/actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { selectClass } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { EmployeeOption, WorkOrderOption } from "@/server/ssoma/ssoma.queries";
import { SignaturePad } from "./signature-pad";
import { WorkerPicker } from "./worker-picker";

/**
 * Difusión de un PETS: el instructor elige a los trabajadores y cada uno firma en
 * la pantalla (tableta o celular) que leyó y entendió el procedimiento.
 */
export function AckForm({
  procedureCode,
  version,
  workOrders,
  employees,
  signedIds,
  today,
  defaultWorkOrderId,
}: {
  procedureCode: string;
  version: string;
  workOrders: WorkOrderOption[];
  employees: EmployeeOption[];
  /** Ya firmaron la versión vigente */
  signedIds: string[];
  today: string;
  defaultWorkOrderId?: string;
}) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [workOrderId, setWorkOrderId] = React.useState(defaultWorkOrderId ?? "");
  const [ackDate, setDate] = React.useState(today);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [sigs, setSigs] = React.useState<Record<string, string | null>>({});
  const [round, setRound] = React.useState(0);
  const pendingWorkers = employees.filter((e) => !signedIds.includes(e.id));
  const chosen = selected.map((id) => employees.find((e) => e.id === id)!).filter(Boolean);
  const ready = chosen.length > 0 && chosen.every((e) => sigs[e.id]);

  return (
    <div className="space-y-3 rounded-md border bg-card p-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          Obra (opcional)
          <select className={selectClass} value={workOrderId} onChange={(e) => setWorkOrderId(e.target.value)}>
            <option value="">— Difusión general —</option>
            {workOrders.map((w) => (
              <option key={w.id} value={w.id}>
                {w.number} · {w.title}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          Fecha
          <Input type="date" value={ackDate} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      <p className="text-xs font-medium text-muted-foreground">
        Trabajadores que reciben la difusión (versión {version}) · {pendingWorkers.length} activo(s) aún no firman
      </p>
      <WorkerPicker employees={pendingWorkers} workOrderId={workOrderId || undefined} value={selected} onChange={setSelected} requireFit={false} />
      {chosen.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {chosen.map((e) => (
            <SignaturePad key={`${e.id}-${round}`} label={`${e.name} · DNI ${e.dni}`} height={120} onChange={(v) => setSigs((s) => ({ ...s, [e.id]: v }))} />
          ))}
        </div>
      )}
      <ActionMessage message={message} onClose={clear} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto text-xs text-muted-foreground">
          {chosen.filter((e) => sigs[e.id]).length}/{chosen.length} firma(s) capturadas
        </span>
        <Button
          type="button"
          variant="brand"
          disabled={pending || !ready}
          onClick={() =>
            run(
              () =>
                createAcksAction({
                  procedureCode,
                  workOrderId: workOrderId || null,
                  ackDate,
                  signatures: chosen.map((e) => ({ employeeId: e.id, dataUrl: sigs[e.id] })),
                }),
              {
                onOk: () => {
                  setSelected([]);
                  setSigs({});
                  setRound((r) => r + 1);
                  router.refresh();
                },
              },
            )
          }
        >
          {pending ? <Loader2 className="animate-spin" /> : <Users />} Registrar difusión
        </Button>
      </div>
    </div>
  );
}
