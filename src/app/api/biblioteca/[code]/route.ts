import { getCurrentUser } from "@/server/auth/rbac";
import { DOCX_MIME, fileResponse, textResponse } from "@/server/documents/http";
import { renderProcedureDocx } from "@/server/library/library.service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Procedimiento estándar en Word (`/api/biblioteca/PETS-ELE-001`) o la biblioteca compilada (`/api/biblioteca/todos`). */
export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  const out = await renderProcedureDocx(decodeURIComponent(code));
  if (!out) return textResponse(404, "Procedimiento no encontrado.");
  return fileResponse(out.bytes, out.fileName, DOCX_MIME, "attachment");
}
