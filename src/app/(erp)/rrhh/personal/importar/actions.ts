"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { actionError } from "@/server/action-error";
import { hasPermission, requirePermission } from "@/server/auth/rbac";
import { confirmPayrollImport, MAX_PAYROLL_BYTES, previewPayrollImport, type PayrollImportResult, type PayrollPreview } from "@/server/hr/payroll-import.service";
import { BusinessError } from "@/server/quotes/budget.service";

/** Archivo del FormData (`archivo`), validado por nombre y tamaño. */
async function fileFrom(form: FormData): Promise<{ name: string; data: Buffer } | { error: string }> {
  const file = form.get("archivo");
  if (!(file instanceof File) || file.size === 0) return { error: "Elija el archivo Excel de la planilla." };
  const name = file.name.split(/[\/]/).pop()?.trim().slice(0, 255) || "planilla.xlsx";
  if (!/\.xls[xm]$/i.test(name)) return { error: "El archivo debe ser un Excel .xlsx o .xlsm (si es .xls, ábralo y guárdelo como .xlsx)." };
  if (file.size > MAX_PAYROLL_BYTES) return { error: "El archivo pasa de 15 MB." };
  return { name, data: Buffer.from(await file.arrayBuffer()) };
}

/**
 * Vista previa: lee la planilla (FormData `archivo` y `hoja` opcional) y
 * devuelve filas, columnas detectadas, cargos y colaboradores del ERP con el
 * mismo DNI. No escribe nada.
 */
export async function previewPayrollImportAction(form: FormData): Promise<ActionResult<{ preview: PayrollPreview }>> {
  try {
    await requirePermission("hr", "VIEW");
    const f = await fileFrom(form);
    if ("error" in f) return { ok: false, error: f.error };
    const sheet = form.get("hoja");
    const preview = await previewPayrollImport(f.name, f.data, typeof sheet === "string" && sheet ? sheet : null);
    return { ok: true, preview };
  } catch (e) {
    if (e instanceof BusinessError) return { ok: false, error: e.message };
    return actionError(e);
  }
}

/**
 * Confirma la importación: el MISMO archivo (se verifica su huella) y las
 * elecciones de la revisión en `datos` (JSON). El servidor vuelve a leer,
 * validar y planificar todo dentro de una transacción.
 */
export async function confirmPayrollImportAction(form: FormData): Promise<ActionResult<{ result: PayrollImportResult }>> {
  try {
    const user = await requirePermission("hr", "CREATE");
    const f = await fileFrom(form);
    if ("error" in f) return { ok: false, error: f.error };
    let payload: unknown;
    try {
      payload = JSON.parse(String(form.get("datos") ?? ""));
    } catch {
      return { ok: false, error: "Datos de confirmación inválidos: vuelva a previsualizar el archivo." };
    }
    const res = await confirmPayrollImport(user, f.name, f.data, payload, { canUpdate: hasPermission(user, "hr", "UPDATE") });
    if (!res.ok) return res;
    revalidatePath("/rrhh", "layout");
    revalidatePath("/operaciones", "layout");
    revalidatePath("/ssoma", "layout");
    const r = res.result;
    const parts = [
      `${r.create} colaborador(es) nuevo(s)`,
      `${r.update} actualizado(s)`,
      r.unchanged ? `${r.unchanged} sin cambios` : null,
      r.ceased ? `${r.ceased} cesado(s)` : null,
      r.jobTitlesCreated.length ? `${r.jobTitlesCreated.length} cargo(s) creado(s)` : null,
      r.assignmentsReleased ? `${r.assignmentsReleased} asignación(es) a OT liberada(s)` : null,
    ].filter(Boolean);
    return { ok: true, result: r, message: `Importación ${r.number} registrada: ${parts.join(", ")}.` };
  } catch (e) {
    if (e instanceof BusinessError) return { ok: false, error: e.message };
    return actionError(e);
  }
}
