import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { fileResponse, textResponse } from "@/server/documents/http";
import { readTdrFile } from "@/server/quotes/tdr.service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** TDR original cargado a una cotización (el PDF se abre en el navegador; Word y Excel se descargan). */
export async function GET(_req: Request, { params }: { params: Promise<{ tdrId: string }> }) {
  const { tdrId } = await params;
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  if (!hasPermission(user, "quote", "VIEW")) return textResponse(403, "No tiene permisos para ver cotizaciones.");
  const file = await readTdrFile(tdrId);
  if (!file) return textResponse(404, "TDR no encontrado.");
  if (!file.bytes) return textResponse(410, "El archivo del TDR ya no está en el servidor (storage/tdr). Vuelva a cargarlo.");
  if (!file.intact) return textResponse(409, "El archivo fue modificado fuera del ERP (no coincide su huella SHA-256). Vuelva a cargarlo.");
  const inline = file.doc.mimeType === "application/pdf";
  return fileResponse(file.bytes, file.doc.fileName, file.doc.mimeType, inline ? "inline" : "attachment");
}
