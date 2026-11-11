"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ForbiddenError, requirePermission } from "@/server/auth/rbac";
import { cancelRequisition, generateRequisition } from "@/server/logistics/requisition.service";

type ActionResult = { ok: true; message: string } | { ok: false; error: string };

const generateSchema = z.object({
  quoteId: z.string().min(1),
  resourceIds: z.array(z.string().min(1)).min(1, "Seleccione al menos un recurso.").max(5000),
  requiredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export async function generateRequisitionAction(input: z.input<typeof generateSchema>): Promise<ActionResult> {
  try {
    const user = await requirePermission("requisition", "CREATE");
    const parsed = generateSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Solicitud inválida." };
    const { quoteId, ...opts } = parsed.data;
    const res = await generateRequisition(quoteId, user, opts);
    if (!res.ok) return res;
    revalidatePath(`/cotizaciones/${quoteId}/insumos`);
    return { ok: true, message: `SolPed ${res.number} generada con ${res.lines} ítem(s). Queda en borrador para Logística.` };
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, error: e.message };
    throw e;
  }
}

const cancelSchema = z.object({ quoteId: z.string().min(1), requisitionId: z.string().min(1), reason: z.string().max(500) });

export async function cancelRequisitionAction(input: z.input<typeof cancelSchema>): Promise<ActionResult> {
  try {
    const user = await requirePermission("requisition", "UPDATE");
    const parsed = cancelSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Solicitud inválida." };
    const res = await cancelRequisition(parsed.data.requisitionId, user, parsed.data.reason);
    if (!res.ok) return res;
    revalidatePath(`/cotizaciones/${parsed.data.quoteId}/insumos`);
    return { ok: true, message: `SolPed ${res.number} anulada; sus cantidades vuelven a quedar pendientes.` };
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, error: e.message };
    throw e;
  }
}
