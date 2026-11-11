"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ForbiddenError, requirePermission } from "@/server/auth/rbac";
import { decideApproval, transitionQuoteStatus } from "@/server/quotes/approval.service";

type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

const refresh = (quoteId: string) => {
  revalidatePath(`/cotizaciones/${quoteId}`, "layout");
  revalidatePath("/cotizaciones");
};

const transitionSchema = z.object({
  quoteId: z.string().min(1),
  to: z.enum(["EN_REVISION", "BORRADOR", "ENVIADA", "ADJUDICADA", "NO_ADJUDICADA"]),
  note: z.string().max(1000).optional(),
});

export async function transitionAction(input: z.input<typeof transitionSchema>): Promise<ActionResult> {
  try {
    const user = await requirePermission("quote", "UPDATE");
    const { quoteId, to, note } = transitionSchema.parse(input);
    const res = await transitionQuoteStatus(quoteId, to, user, { note });
    if (!res.ok) return res;
    refresh(quoteId);
    const wo = res.workOrder;
    if (!wo) return { ok: true };
    revalidatePath("/operaciones");
    revalidatePath("/almacen");
    revalidatePath("/dashboard");
    const extra = [
      wo.reservations > 0 ? `${wo.reservations} reserva(s) de stock` : "sin stock que reservar",
      wo.requisition ? `SolPed ${wo.requisition} con los materiales faltantes` : null,
    ]
      .filter(Boolean)
      .join(" y ");
    return { ok: true, message: `Cotización adjudicada. Se generó la orden de trabajo ${wo.number} (${wo.tasks} partidas), ${extra}.` };
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: "Solicitud inválida." };
    throw e;
  }
}

const signSchema = z.object({
  quoteId: z.string().min(1),
  stage: z.enum(["COMERCIAL", "GERENCIA_TECNICA", "FINANZAS"]),
  decision: z.enum(["APROBADO", "RECHAZADO"]),
  comments: z.string().max(2000).optional(),
});

export async function signAction(input: z.input<typeof signSchema>): Promise<ActionResult> {
  try {
    const user = await requirePermission("quote", "APPROVE");
    const { quoteId, stage, decision, comments } = signSchema.parse(input);
    const res = await decideApproval(quoteId, stage, decision, user, comments);
    if (!res.ok) return res;
    refresh(quoteId);
    const message =
      res.outcome === "APROBADA"
        ? "Firma registrada. La cotización quedó APROBADA y bloqueada."
        : res.outcome === "RECHAZADA"
          ? "Rechazo registrado. La cotización volvió al equipo comercial."
          : "Firma registrada. Pasa a la siguiente etapa.";
    return { ok: true, message };
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: "Solicitud inválida." };
    throw e;
  }
}
