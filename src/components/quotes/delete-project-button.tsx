"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { deleteProjectAction, previewProjectDeletionAction } from "@/app/(erp)/cotizaciones/delete-actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Toast } from "@/components/ui/toast";
import { Hint } from "@/components/ui/tooltip";
import { STATUS_LABEL, WORK_ORDER_STATUS_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { ProjectDeletionPreview } from "@/server/quotes/delete-project.service";

const HELP = {
  title: "Eliminar proyecto",
  text: "Exclusivo del Administrador: borra todas las revisiones de esta cotización, en cualquier estado, con su OT, partes diarios, cronograma, reservas, SolPed, OC, firmas, TDR y visitas.",
  note: "El kardex de almacén se conserva (solo se desvincula). Pide doble confirmación y no se puede deshacer.",
};

/**
 * Botón «Eliminar proyecto» (ADMIN) con doble verificación: 1) leer el resumen y marcar que
 * entiende; 2) escribir el código de la cotización. `afterDelete`: "list" refresca el listado,
 * "detail" vuelve al listado de cotizaciones.
 */
export function DeleteProjectButton({ quoteId, code, compact = false, afterDelete }: { quoteId: string; code: string; compact?: boolean; afterDelete: "list" | "detail" }) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [open, setOpen] = React.useState(false);
  const [preview, setPreview] = React.useState<ProjectDeletionPreview | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [understood, setUnderstood] = React.useState(false);
  const [typed, setTyped] = React.useState("");
  const [toast, setToast] = React.useState<{ n: number; text: string } | null>(null);

  const start = () => {
    setPreview(null);
    setLoadError(null);
    setUnderstood(false);
    setTyped("");
    clear();
    setOpen(true);
    previewProjectDeletionAction(quoteId).then((r) => (r.ok ? setPreview(r.preview) : setLoadError(r.error)));
  };

  const confirmed = !!preview && understood && typed.trim().toUpperCase() === preview.code.toUpperCase();

  return (
    <>
      <Hint help={HELP} side="bottom" align="end" asChild>
        {compact ? (
          <Button size="icon" variant="ghost" className="text-destructive hover:text-destructive" aria-label={`Eliminar proyecto ${code}`} onClick={start}>
            <Trash2 />
          </Button>
        ) : (
          <Button size="sm" variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={start}>
            <Trash2 /> Eliminar proyecto
          </Button>
        )}
      </Hint>

      <Modal open={open} onClose={() => setOpen(false)} busy={pending} title={`Eliminar proyecto · ${code}`} description="Borrado definitivo de todas las revisiones y de lo vinculado. No se puede deshacer." className="w-[min(36rem,calc(100vw-1.5rem))]">
        <div className="space-y-4">
          {loadError ? (
            <ActionMessage message={{ kind: "error", text: loadError }} />
          ) : !preview ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Revisando qué está vinculado al proyecto…
            </p>
          ) : (
            <>
              <div className="space-y-1 text-sm">
                <p className="font-medium">{preview.title}</p>
                <p className="text-muted-foreground">{preview.client}</p>
                <p>
                  Revisiones:{" "}
                  {preview.revisions.map((r, i) => (
                    <span key={r.id}>
                      {i > 0 && ", "}
                      Rev {r.revision} <span className="text-muted-foreground">({STATUS_LABEL[r.status as keyof typeof STATUS_LABEL] ?? r.status})</span>
                    </span>
                  ))}
                </p>
                {preview.workOrders.length > 0 && (
                  <p>
                    Orden de trabajo:{" "}
                    {preview.workOrders.map((w) => (
                      <span key={w.id} className="font-mono">
                        {w.number} <span className="font-sans text-muted-foreground">({WORK_ORDER_STATUS_LABEL[w.status] ?? w.status}{w.invoiceRef ? `, factura ${w.invoiceRef}` : ""})</span>
                      </span>
                    ))}
                  </p>
                )}
              </div>
              <ul className="grid gap-x-4 gap-y-0.5 rounded-md border bg-muted/40 p-2.5 text-xs sm:grid-cols-2">
                {Object.entries(preview.counts).map(([label, n]) => (
                  <li key={label} className={cn("flex justify-between gap-2", n === 0 && "text-muted-foreground")}>
                    <span>{label}</span>
                    <span className="font-mono tabular-nums">{n}</span>
                  </li>
                ))}
              </ul>
              <label className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-2.5 text-sm">
                <input type="checkbox" className="mt-0.5 size-4" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
                <span className="flex gap-1.5">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                  Entiendo que se borrarán todas las revisiones, la OT, sus partes, compras, firmas, TDR y visitas, y que no se puede deshacer.
                </span>
              </label>
              <label className={cn("block space-y-1 text-sm font-medium", !understood && "opacity-50")}>
                Escriba el código <span className="font-mono">{preview.code}</span> para confirmar
                <Input value={typed} onChange={(e) => setTyped(e.target.value)} disabled={!understood} autoComplete="off" className="font-mono uppercase" />
              </label>
            </>
          )}

          <ActionMessage message={message?.kind === "error" ? message : null} onClose={clear} />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={pending || !confirmed}
              onClick={() =>
                run(() => deleteProjectAction(quoteId, typed), {
                  onOk: (r) => {
                    setOpen(false);
                    if (afterDelete === "detail") router.push(`/cotizaciones?eliminado=${encodeURIComponent(r.code)}`);
                    else {
                      setToast({ n: Date.now(), text: r.message ?? `Proyecto ${r.code} eliminado.` });
                      router.refresh();
                    }
                  },
                })
              }
            >
              {pending ? <Loader2 className="animate-spin" /> : <Trash2 />} Eliminar proyecto
            </Button>
          </div>
        </div>
      </Modal>
      {toast && <Toast key={toast.n} title="Proyecto eliminado" description={toast.text} />}
    </>
  );
}
