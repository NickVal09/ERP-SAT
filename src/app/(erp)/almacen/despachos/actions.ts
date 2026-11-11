"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { fmt } from "@/lib/utils";
import { dispatchSchema, type DispatchFormInput } from "@/lib/validation/operations";
import { actionError } from "@/server/action-error";
import { requirePermission } from "@/server/auth/rbac";
import { dispatchToWorkOrder, returnFromWorkOrder } from "@/server/inventory/stock.service";

/** Vale de salida a obra (DESPACHO) o devolución de obra (DEVOLUCION) contra el requerimiento de la OT. */
export async function dispatchAction(input: DispatchFormInput): Promise<ActionResult<{ documentRef: string }>> {
  try {
    const user = await requirePermission("inventory", "CREATE");
    const { mode, ...data } = dispatchSchema.parse(input);
    let result: { documentRef: string; message: string };
    if (mode === "DESPACHO") {
      const res = await dispatchToWorkOrder(user, data);
      if (!res.ok) return res;
      result = { documentRef: res.documentRef, message: `Vale ${res.documentRef} registrado: ${res.lines} material(es), costo cargado a la OT ${fmt.currency(res.total)}.` };
    } else {
      const res = await returnFromWorkOrder(user, data);
      if (!res.ok) return res;
      result = { documentRef: res.documentRef, message: `Devolución ${res.documentRef} registrada: ${res.lines} material(es) reingresados al almacén.` };
    }
    revalidatePath("/almacen", "layout");
    revalidatePath(`/operaciones/${data.workOrderId}`);
    revalidatePath("/operaciones");
    revalidatePath("/dashboard");
    return { ok: true, ...result };
  } catch (e) {
    return actionError(e);
  }
}
