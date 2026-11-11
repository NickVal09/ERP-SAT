import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { fileResponse, textResponse } from "@/server/documents/http";
import { readLibraryUpload } from "@/server/library/library.service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Documento cargado a la biblioteca (PDF e imágenes se abren en el navegador). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  const file = await readLibraryUpload(id);
  if (!file || (!file.doc.isActive && !hasPermission(user, "library", "UPDATE"))) return textResponse(404, "Documento no encontrado.");
  if (!file.bytes) return textResponse(410, "El archivo ya no está en el servidor. Vuelva a cargarlo.");
  if (!file.intact) return textResponse(409, "El archivo fue modificado fuera del ERP (no coincide su huella SHA-256). Vuelva a cargarlo.");
  const inline = file.doc.mimeType === "application/pdf" || file.doc.mimeType.startsWith("image/");
  const ext = file.doc.fileName.split(".").pop();
  return fileResponse(file.bytes, `${file.doc.code} v${file.doc.version}.${ext}`, file.doc.mimeType, inline ? "inline" : "attachment");
}
