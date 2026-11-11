import "server-only";
import { z } from "zod";
import { ForbiddenError } from "@/server/auth/rbac";

/**
 * Convierte los errores esperados de una Server Action (permiso, validación) en
 * `{ ok: false, error }`. Los demás se relanzan (error 500 con su registro).
 *
 *   try { … } catch (e) { return actionError(e); }
 */
export function actionError(e: unknown): { ok: false; error: string } {
  if (e instanceof ForbiddenError) return { ok: false, error: e.message };
  if (e instanceof z.ZodError) {
    const first = e.issues[0];
    return { ok: false, error: first?.message && first.code === "custom" ? first.message : `Datos inválidos${first ? ` (${first.path.join(".") || "formulario"}: ${first.message})` : ""}.` };
  }
  throw e;
}
