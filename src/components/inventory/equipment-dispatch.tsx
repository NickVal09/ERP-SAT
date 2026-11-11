"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClipboardCheck, Loader2, Truck, Undo2 } from "lucide-react";
import { dispatchEquipmentAction } from "@/app/(erp)/almacen/equipos/actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { selectClass } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";
import { cn, fmt } from "@/lib/utils";

export interface EquipmentDispatchData {
  resourceId: string;
  status: string;
  workOrder: { id: string; number: string; title: string } | null;
  current: { result: "APTO" | "NO_APTO"; color: string; date: string } | null;
  monthColor: { name: string; hex: string };
  monthLabel: string;
  workOrders: { id: string; number: string; title: string }[];
}

/** Despacho a OT con la regla SSOMA: solo con inspección pre-uso APTA del mes. */
export function EquipmentDispatch({ data, canDispatch, canInspect }: { data: EquipmentDispatchData; canDispatch: boolean; canInspect: boolean }) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [workOrderId, setWorkOrderId] = React.useState(data.workOrders[0]?.id ?? "");
  const apto = data.current?.result === "APTO";
  const blocked =
    data.status === "BAJA"
      ? "Equipo dado de baja."
      : data.status === "EN_MANTENIMIENTO"
        ? "En mantenimiento: repárelo y apruebe una nueva inspección pre-uso."
        : !data.current
          ? `Sin inspección pre-uso de ${data.monthLabel}: inspecciónelo y coloque la cinta ${data.monthColor.name.toLowerCase()}.`
          : !apto
            ? "Última inspección NO APTA: no se despacha."
            : null;

  const send = (target: string | null) => run(() => dispatchEquipmentAction({ resourceId: data.resourceId, workOrderId: target }), { onOk: () => router.refresh() });

  return (
    <div className="space-y-3 rounded-md border bg-card p-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="inline-flex items-center gap-2">
          <span className="size-4 rounded-sm border" style={{ backgroundColor: data.monthColor.hex }} aria-hidden />
          Cinta de {data.monthLabel}: <strong>{data.monthColor.name}</strong>
        </span>
        <span className={cn("rounded-full border px-2 py-0.5 text-xs font-medium", apto ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "border-destructive/40 bg-destructive/10 text-destructive")}>
          {data.current ? `${data.current.result === "APTO" ? "APTO" : "NO APTO"} · ${fmt.date(data.current.date)}` : "Sin inspección del mes"}
        </span>
        {data.workOrder && (
          <span>
            En obra:{" "}
            <Link className="font-mono text-brand-blue hover:underline" href={`/operaciones/${data.workOrder.id}`}>
              {data.workOrder.number}
            </Link>{" "}
            <span className="text-muted-foreground">{data.workOrder.title}</span>
          </span>
        )}
        {canInspect && (
          <Button asChild size="sm" variant="outline" className="ml-auto">
            <Link href={`/ssoma/inspecciones?equipo=${data.resourceId}`}>
              <ClipboardCheck /> Inspección pre-uso
            </Link>
          </Button>
        )}
      </div>
      {canDispatch && (
        <div className="flex flex-wrap items-end gap-2">
          {data.status === "EN_OBRA" ? (
            <Button type="button" variant="outline" disabled={pending} onClick={() => send(null)}>
              {pending ? <Loader2 className="animate-spin" /> : <Undo2 />} Retornar al almacén
            </Button>
          ) : (
            <>
              <label className="min-w-64 flex-1 space-y-1 text-xs font-medium text-muted-foreground">
                Orden de trabajo de destino
                <select className={selectClass} value={workOrderId} onChange={(e) => setWorkOrderId(e.target.value)} disabled={!!blocked || data.workOrders.length === 0}>
                  {data.workOrders.length === 0 && <option value="">No hay OT abiertas</option>}
                  {data.workOrders.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.number} · {w.title}
                    </option>
                  ))}
                </select>
              </label>
              <Button type="button" variant="brand" disabled={pending || !!blocked || !workOrderId} title={blocked ?? undefined} onClick={() => send(workOrderId)}>
                {pending ? <Loader2 className="animate-spin" /> : <Truck />} Despachar a OT
              </Button>
            </>
          )}
        </div>
      )}
      {blocked && data.status !== "EN_OBRA" && <p className="text-xs text-destructive">Despacho bloqueado: {blocked}</p>}
      <ActionMessage message={message} onClose={clear} />
    </div>
  );
}
