import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { DOCX_MIME, fileResponse, textResponse } from "@/server/documents/http";
import { renderManual } from "@/server/documents/manual.service";

export const dynamic = "force-dynamic";

/** Manual_Usuario_ERP_SAT.docx (todo usuario) · Manual_Tecnico_Administracion.docx (administración). */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (slug !== "usuario" && slug !== "tecnico") return textResponse(404, "Manual no encontrado.");
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  if (slug === "tecnico" && !hasPermission(user, "settings", "VIEW")) return textResponse(403, "El manual técnico es solo para administradores.");
  const { bytes, fileName } = await renderManual(slug);
  return fileResponse(bytes, fileName, DOCX_MIME, "attachment");
}
