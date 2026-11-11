"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { MAX_VISIT_PHOTOS } from "@/lib/validation/tdr";
import { actionError } from "@/server/action-error";
import { requirePermission } from "@/server/auth/rbac";
import { preparePhoto, type PreparedPhoto } from "@/server/operations/evidence";
import { BusinessError } from "@/server/quotes/budget.service";
import { deleteFieldVisit, saveFieldVisit } from "@/server/quotes/field-visit.service";
import { deleteTdr, saveTdrAnalysis, uploadTdr } from "@/server/quotes/tdr.service";

/**
 * TDR y visita técnica: ver con quote:VIEW (la página), registrar, corregir y
 * eliminar con quote:UPDATE. Los antecedentes se comparten entre revisiones,
 * así que se refresca toda la cotización (presupuesto incluido).
 */

const id = z.string().min(1).max(64);
const refresh = (quoteId: string) => revalidatePath(`/cotizaciones/${quoteId}`, "layout");

/** FormData: quoteId, file. */
export async function uploadTdrAction(form: FormData): Promise<ActionResult<{ status: string }>> {
  try {
    const user = await requirePermission("quote", "UPDATE");
    const quoteId = id.parse(form.get("quoteId"));
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Seleccione el TDR (PDF, Word o Excel)." };
    const res = await uploadTdr(user, quoteId, { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) });
    if (!res.ok) return res;
    refresh(quoteId);
    const prefix = res.status === "PROCESADO" ? "TDR cargado: " : res.status === "SIN_TEXTO" ? "TDR guardado sin texto. " : "TDR guardado, pero no se pudo leer. ";
    return { ok: true, status: res.status, message: prefix + res.message };
  } catch (e) {
    return actionError(e);
  }
}

const analysisInput = z.object({ quoteId: id, tdrId: id, analysis: z.unknown() });

export async function saveTdrAnalysisAction(input: z.input<typeof analysisInput>): Promise<ActionResult> {
  try {
    const user = await requirePermission("quote", "UPDATE");
    const data = analysisInput.parse(input);
    const res = await saveTdrAnalysis(user, data.quoteId, data.tdrId, data.analysis);
    if (!res.ok) return res;
    refresh(data.quoteId);
    return { ok: true, message: "Revisión del TDR guardada: se muestra en el presupuesto como antecedente." };
  } catch (e) {
    return actionError(e);
  }
}

const deleteTdrInput = z.object({ quoteId: id, tdrId: id });

export async function deleteTdrAction(input: z.input<typeof deleteTdrInput>): Promise<ActionResult> {
  try {
    const user = await requirePermission("quote", "UPDATE");
    const data = deleteTdrInput.parse(input);
    const res = await deleteTdr(user, data.quoteId, data.tdrId);
    if (!res.ok) return res;
    refresh(data.quoteId);
    return { ok: true, message: `TDR «${res.fileName}» eliminado.` };
  } catch (e) {
    return actionError(e);
  }
}

/**
 * Guarda una visita. El FormData lleva `payload` (JSON de la visita) y un
 * archivo por cada foto nueva (foto1…foto6, ya comprimida en el navegador).
 */
export async function saveFieldVisitAction(form: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("quote", "UPDATE");
    const raw = form.get("payload");
    if (typeof raw !== "string") return { ok: false, error: "Solicitud inválida." };
    const payload = JSON.parse(raw) as Parameters<typeof saveFieldVisit>[1];
    const uploads = new Map<string, PreparedPhoto>();
    for (let i = 1; i <= MAX_VISIT_PHOTOS; i++) {
      const file = form.get(`foto${i}`);
      if (file instanceof File && file.size > 0) uploads.set(`foto${i}`, preparePhoto(Buffer.from(await file.arrayBuffer()), `Foto ${i}`));
    }
    const res = await saveFieldVisit(user, payload, uploads);
    if (!res.ok) return res;
    refresh(String(payload.quoteId));
    return { ok: true, id: res.id, message: res.created ? "Visita técnica registrada." : "Visita técnica actualizada." };
  } catch (e) {
    if (e instanceof BusinessError) return { ok: false, error: e.message };
    if (e instanceof SyntaxError) return { ok: false, error: "Solicitud inválida." };
    return actionError(e);
  }
}

const deleteVisitInput = z.object({ quoteId: id, visitId: id });

export async function deleteFieldVisitAction(input: z.input<typeof deleteVisitInput>): Promise<ActionResult> {
  try {
    const user = await requirePermission("quote", "UPDATE");
    const data = deleteVisitInput.parse(input);
    const res = await deleteFieldVisit(user, data.quoteId, data.visitId);
    if (!res.ok) return res;
    refresh(data.quoteId);
    return { ok: true, message: "Visita técnica eliminada." };
  } catch (e) {
    return actionError(e);
  }
}
