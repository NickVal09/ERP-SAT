"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { warehouseSchema, type WarehouseInput } from "@/lib/validation/operations";
import { actionError } from "@/server/action-error";
import { requirePermission } from "@/server/auth/rbac";
import { createWarehouse } from "@/server/inventory/stock.service";

export async function createWarehouseAction(input: WarehouseInput): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("inventory", "CREATE");
    const data = warehouseSchema.parse(input);
    const res = await createWarehouse(user, data);
    if (!res.ok) return res;
    revalidatePath("/almacen", "layout");
    return { ok: true, id: res.id, message: `Almacén ${data.code.toUpperCase()} creado.` };
  } catch (e) {
    return actionError(e);
  }
}
