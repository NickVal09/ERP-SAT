import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { DOCX_MIME, fileResponse, textResponse } from "@/server/documents/http";
import { renderSafetyFileDocx } from "@/server/ssoma/safety-file.export";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Legajo técnico de seguridad de la OT en Word. */
export async function GET(_req: Request, { params }: { params: Promise<{ workOrderId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  if (!hasPermission(user, "ssoma", "VIEW")) return textResponse(403, "No tiene permiso para el módulo SSOMA.");
  const out = await renderSafetyFileDocx(user, (await params).workOrderId);
  if (!out) return textResponse(404, "Orden de trabajo no encontrada.");
  return fileResponse(out.bytes, out.fileName, DOCX_MIME, "attachment");
}
