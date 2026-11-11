"use client";

import { useRouter } from "next/navigation";
import { Hammer, Loader2 } from "lucide-react";
import { generateWorkOrderAction } from "@/app/(erp)/operaciones/actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { Button } from "@/components/ui/button";

/** Genera la OT de una cotización adjudicada que aún no la tiene (reservas + SolPed de faltantes). */
export function GenerateWorkOrderButton({ quoteId, label }: { quoteId: string; label: string }) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant="brand"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(`¿Generar la orden de trabajo de ${label}? Se reservará el stock disponible y se emitirá una SolPed con los materiales faltantes.`)) return;
          run(() => generateWorkOrderAction(quoteId), { onOk: (r) => router.push(`/operaciones/${r.workOrderId}`) });
        }}
      >
        {pending ? <Loader2 className="animate-spin" /> : <Hammer />} Generar OT
      </Button>
      <ActionMessage message={message} onClose={clear} className="max-w-sm text-xs" />
    </div>
  );
}
