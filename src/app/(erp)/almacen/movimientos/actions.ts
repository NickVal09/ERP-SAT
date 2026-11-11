"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { stockMovementSchema, type StockMovementInput } from "@/lib/validation/operations";
import { actionError } from "@/server/action-error";
import { requirePermission } from "@/server/auth/rbac";
import { adjustStock, transferStock } from "@/server/inventory/stock.service";

/** Transferencia entre almacenes (inventory:CREATE) o ajuste de inventario (inventory:UPDATE). */
export async function stockMovementAction(input: StockMovementInput): Promise<ActionResult<{ documentRef: string }>> {
  try {
    const user = await requirePermission("inventory", input?.kind === "AJUSTE" ? "UPDATE" : "CREATE");
    const data = stockMovementSchema.parse(input);
    if (data.kind === "TRANSFERENCIA") {
      const { kind: _kind, ...rest } = data;
      const res = await transferStock(user, rest);
      if (!res.ok) return res;
      revalidatePath("/almacen", "layout");
      revalidatePath("/dashboard");
      return { ok: true, documentRef: res.documentRef, message: `Transferencia ${res.documentRef} registrada (${res.lines} material(es)).` };
    }
    const { kind: _kind, ...rest } = data;
    const res = await adjustStock(user, rest);
    if (!res.ok) return res;
    revalidatePath("/almacen", "layout");
    revalidatePath("/dashboard");
    return { ok: true, documentRef: res.documentRef, message: `Ajuste ${res.documentRef} registrado.` };
  } catch (e) {
    return actionError(e);
  }
}
