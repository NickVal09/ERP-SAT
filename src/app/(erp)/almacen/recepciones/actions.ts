"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { PO_STATUS_LABEL } from "@/lib/labels";
import { receiptSchema, type ReceiptInput } from "@/lib/validation/operations";
import { actionError } from "@/server/action-error";
import { requirePermission } from "@/server/auth/rbac";
import { receivePurchaseOrder } from "@/server/purchasing/purchase-order.service";

const qty = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });

/** Recepción de mercadería verificada contra la OC (nota de ingreso + guía de remisión). */
export async function receiveAction(input: ReceiptInput): Promise<ActionResult<{ documentRef: string }>> {
  try {
    const user = await requirePermission("inventory", "CREATE");
    const data = receiptSchema.parse(input);
    const res = await receivePurchaseOrder(user, data);
    if (!res.ok) return res;
    revalidatePath("/almacen", "layout");
    revalidatePath("/logistica", "layout");
    revalidatePath("/operaciones", "layout");
    revalidatePath("/dashboard");
    const reserved = res.reserved > 0 ? ` Se reservaron ${qty.format(res.reserved)} unidad(es) para la OT de la compra.` : "";
    return { ok: true, documentRef: res.documentRef, message: `Ingreso ${res.documentRef} registrado. OC ${PO_STATUS_LABEL[res.status]?.toLowerCase() ?? res.status}.${reserved}` };
  } catch (e) {
    return actionError(e);
  }
}
