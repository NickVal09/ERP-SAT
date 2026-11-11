"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { actionError } from "@/server/action-error";
import { requireRole } from "@/server/auth/rbac";
import { deleteProject, previewProjectDeletion, type ProjectDeletionPreview } from "@/server/quotes/delete-project.service";

const id = z.string().min(1).max(64);

/** Resumen de lo que se borraría (modal de confirmación). Solo ADMIN. */
export async function previewProjectDeletionAction(quoteId: string): Promise<ActionResult<{ preview: ProjectDeletionPreview }>> {
  try {
    await requireRole("ADMIN");
    return { ok: true, preview: await previewProjectDeletion(id.parse(quoteId)) };
  } catch (e) {
    if (e instanceof Error && e.name === "BusinessError") return { ok: false, error: e.message };
    return actionError(e);
  }
}

/** Elimina el proyecto completo (todas las revisiones, su OT, compras y partes). Solo ADMIN. */
export async function deleteProjectAction(quoteId: string, confirmCode: string): Promise<ActionResult<{ code: string }>> {
  try {
    const admin = await requireRole("ADMIN");
    const res = await deleteProject(admin, id.parse(quoteId), z.string().max(40).parse(confirmCode));
    if (!res.ok) return res;
    for (const p of ["/cotizaciones", "/operaciones", "/logistica", "/almacen", "/rrhh", "/ssoma"]) revalidatePath(p, "layout");
    revalidatePath("/dashboard");
    const kept = res.detachedMovements ? ` Se conservaron ${res.detachedMovements} movimiento(s) de kardex, ya sin enlace al proyecto.` : "";
    return { ok: true, code: res.code, message: `Proyecto ${res.code} eliminado con todas sus revisiones y registros vinculados.${kept}` };
  } catch (e) {
    return actionError(e);
  }
}
