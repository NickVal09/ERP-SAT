"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { EQUIPMENT_PHOTO_KINDS, EQUIPMENT_PHOTO_LABEL, type EquipmentPhotoKind } from "@/lib/inventory/equipment";
import { actionError } from "@/server/action-error";
import { requirePermission } from "@/server/auth/rbac";
import { dispatchEquipment, saveEquipmentField } from "@/server/inventory/equipment.service";
import { preparePhoto, type PreparedPhoto } from "@/server/operations/evidence";
import { BusinessError } from "@/server/quotes/budget.service";

/**
 * Guarda la ficha de almacén de un equipo. El FormData lleva `payload` (JSON de
 * la ficha) y, si hay fotos nuevas, `foto_principal` y/o `foto_placa` (JPEG ya
 * comprimido en el navegador).
 */
export async function saveEquipmentFieldAction(form: FormData): Promise<ActionResult<{ code: string }>> {
  try {
    const user = await requirePermission("inventory", "UPDATE");
    const raw = form.get("payload");
    if (typeof raw !== "string") return { ok: false, error: "Solicitud inválida." };
    const uploads: Partial<Record<EquipmentPhotoKind, PreparedPhoto>> = {};
    for (const kind of EQUIPMENT_PHOTO_KINDS) {
      const file = form.get(`foto_${kind}`);
      if (file instanceof File && file.size > 0) uploads[kind] = preparePhoto(Buffer.from(await file.arrayBuffer()), EQUIPMENT_PHOTO_LABEL[kind]);
    }
    const res = await saveEquipmentField(user, JSON.parse(raw), uploads);
    revalidatePath("/almacen/equipos", "layout");
    revalidatePath("/maestros/recursos", "layout");
    return { ok: true, code: res.code, message: `Ficha del equipo ${res.code} guardada.` };
  } catch (e) {
    if (e instanceof BusinessError) return { ok: false, error: e.message };
    return actionError(e);
  }
}

/** Despacho del equipo a una OT (workOrderId) o retorno al almacén (null). */
export async function dispatchEquipmentAction(input: { resourceId: string; workOrderId: string | null }): Promise<ActionResult> {
  try {
    const user = await requirePermission("inventory", "UPDATE");
    const res = await dispatchEquipment(user, input);
    if (!res.ok) return res;
    revalidatePath("/almacen/equipos", "layout");
    revalidatePath("/ssoma", "layout");
    return { ok: true, message: res.workOrder ? `Equipo despachado a la ${res.workOrder}.` : "Equipo devuelto al almacén (operativo)." };
  } catch (e) {
    return actionError(e);
  }
}
