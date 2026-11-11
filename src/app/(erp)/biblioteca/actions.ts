"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { actionError } from "@/server/action-error";
import { requirePermission } from "@/server/auth/rbac";
import { setLibraryDocumentActive, uploadLibraryDocument } from "@/server/library/library.service";

/** Carga o reemplaza un documento (FormData: code, title, specialty, docType, version, description, file). */
export async function uploadLibraryDocumentAction(form: FormData): Promise<ActionResult<{ code: string }>> {
  try {
    const user = await requirePermission("library", "CREATE");
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Seleccione el archivo a cargar." };
    const text = (k: string) => {
      const v = form.get(k);
      return typeof v === "string" ? v : "";
    };
    const res = await uploadLibraryDocument(
      user,
      { code: text("code"), title: text("title"), specialty: text("specialty"), docType: text("docType") as "PETS", version: text("version") || "1", description: text("description") || null },
      { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) },
    );
    if (!res.ok) return res;
    revalidatePath("/biblioteca");
    return { ok: true, code: res.code, message: res.replaced ? `${res.code}: nueva versión cargada (reemplaza a la anterior).` : `${res.code} cargado a la biblioteca.` };
  } catch (e) {
    return actionError(e);
  }
}

export async function setLibraryDocumentActiveAction(input: { id: string; isActive: boolean }): Promise<ActionResult> {
  try {
    const user = await requirePermission("library", "UPDATE");
    const d = z.object({ id: z.string().min(1).max(64), isActive: z.boolean() }).parse(input);
    const res = await setLibraryDocumentActive(user, d.id, d.isActive);
    if (!res.ok) return res;
    revalidatePath("/biblioteca");
    return { ok: true, message: d.isActive ? "Documento vigente nuevamente." : "Documento marcado como obsoleto (deja de mostrarse al personal)." };
  } catch (e) {
    return actionError(e);
  }
}
