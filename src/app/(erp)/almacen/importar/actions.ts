"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import type { ImportPreview } from "@/lib/inventory/import-plan";
import { actionError } from "@/server/action-error";
import { hasPermission, requirePermission } from "@/server/auth/rbac";
import { confirmInventoryImport, MAX_IMPORT_BYTES, previewInventoryImport, type ImportResultSummary } from "@/server/inventory/import.service";
import { BusinessError } from "@/server/quotes/budget.service";

/**
 * Vista previa: lee el Excel (FormData `archivo`) y devuelve filas, coincidencias
 * con el maestro y stock por almacén. No escribe nada.
 */
export async function previewInventoryImportAction(form: FormData): Promise<ActionResult<{ preview: ImportPreview }>> {
  try {
    await requirePermission("inventory", "VIEW");
    const file = form.get("archivo");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Elija el archivo Excel del inventario." };
    const name = file.name.split(/[\\/]/).pop()?.trim().slice(0, 255) || "inventario.xlsx";
    if (!/\.xlsx$/i.test(name)) return { ok: false, error: "El archivo debe ser un Excel .xlsx (si es .xls, ábralo y guárdelo como .xlsx)." };
    if (file.size > MAX_IMPORT_BYTES) return { ok: false, error: "El archivo pasa de 30 MB." };
    const preview = await previewInventoryImport(name, Buffer.from(await file.arrayBuffer()));
    return { ok: true, preview };
  } catch (e) {
    if (e instanceof BusinessError) return { ok: false, error: e.message };
    return actionError(e);
  }
}

/**
 * Confirma la importación: filas revisadas (JSON con la categoría por fila),
 * huella y nombre del archivo. El servidor vuelve a validar y planificar todo.
 */
export async function confirmInventoryImportAction(payload: unknown): Promise<ActionResult<{ number: string; warehouseId: string; summary: ImportResultSummary }>> {
  try {
    const user = await requirePermission("inventory", "CREATE");
    const res = await confirmInventoryImport(user, payload, { canAdjust: hasPermission(user, "inventory", "UPDATE") });
    if (!res.ok) return res;
    revalidatePath("/almacen", "layout");
    revalidatePath("/maestros/recursos", "layout");
    const s = res.summary;
    const created = s.created.materials + s.created.equipment;
    return {
      ...res,
      message:
        `Importación ${res.number} registrada: ${created} ítem(s) nuevo(s) (${s.created.materials} material(es), ${s.created.equipment} equipo(s)), ` +
        `${s.movements} movimiento(s) de kardex${s.updatedEquipment ? ` y ${s.updatedEquipment} ficha(s) de equipo actualizada(s)` : ""}.`,
    };
  } catch (e) {
    if (e instanceof BusinessError) return { ok: false, error: e.message };
    return actionError(e);
  }
}
