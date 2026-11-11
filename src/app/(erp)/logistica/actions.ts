"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { purchaseOrderSchema, type PurchaseOrderInput } from "@/lib/validation/operations";
import { actionError } from "@/server/action-error";
import { requirePermission } from "@/server/auth/rbac";
import { approveRequisition, cancelRequisition } from "@/server/logistics/requisition.service";
import { cancelPurchaseOrder, createPurchaseOrder } from "@/server/purchasing/purchase-order.service";

const id = z.string().min(1).max(64);
const reason = z.string().trim().min(3, "Indique el motivo de la anulación (mínimo 3 caracteres).").max(500);

/** SolPed y OC repercuten en Logística, Almacén (recepciones), Operaciones, Dashboard y el plan de insumos de la cotización. */
function refresh() {
  revalidatePath("/logistica", "layout");
  revalidatePath("/almacen", "layout");
  revalidatePath("/operaciones", "layout");
  revalidatePath("/dashboard");
  revalidatePath("/cotizaciones", "layout");
}

export async function approveRequisitionAction(input: { requisitionId: string }): Promise<ActionResult> {
  try {
    const user = await requirePermission("requisition", "APPROVE");
    const { requisitionId } = z.object({ requisitionId: id }).parse(input);
    const res = await approveRequisition(requisitionId, user);
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: `SolPed ${res.number} aprobada: ya se pueden emitir órdenes de compra.` };
  } catch (e) {
    return actionError(e);
  }
}

export async function cancelRequisitionAction(input: { requisitionId: string; reason: string }): Promise<ActionResult> {
  try {
    const user = await requirePermission("requisition", "DELETE");
    const data = z.object({ requisitionId: id, reason }).parse(input);
    const res = await cancelRequisition(data.requisitionId, user, data.reason);
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: `SolPed ${res.number} anulada.` };
  } catch (e) {
    return actionError(e);
  }
}

export async function createPurchaseOrderAction(input: PurchaseOrderInput): Promise<ActionResult<{ id: string; number: string }>> {
  try {
    const user = await requirePermission("purchase_order", "CREATE");
    const data = purchaseOrderSchema.parse(input);
    const res = await createPurchaseOrder(user, data);
    if (!res.ok) return res;
    refresh();
    return { ok: true, id: res.id, number: res.number, message: `Orden de compra ${res.number} emitida.` };
  } catch (e) {
    return actionError(e);
  }
}

export async function cancelPurchaseOrderAction(input: { purchaseOrderId: string; reason: string }): Promise<ActionResult> {
  try {
    const user = await requirePermission("purchase_order", "UPDATE");
    const data = z.object({ purchaseOrderId: id, reason }).parse(input);
    const res = await cancelPurchaseOrder(user, data.purchaseOrderId, data.reason);
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: `Orden de compra ${res.number} anulada: sus cantidades vuelven a quedar por pedir en la SolPed.` };
  } catch (e) {
    return actionError(e);
  }
}
