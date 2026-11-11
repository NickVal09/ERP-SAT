import type { NextRequest } from "next/server";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { openStoredDocument } from "@/server/documents/fcc.service";
import { pdfResponse, textResponse } from "@/server/documents/http";

export const dynamic = "force-dynamic";

/** Descarga de un documento emitido; solo si el archivo coincide con su SHA-256 registrado. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ documentId: string }> }) {
  const { documentId } = await params;
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  if (!hasPermission(user, "quote", "VIEW")) return textResponse(403, "No tiene permisos para ver documentos de cotizaciones.");

  const opened = await openStoredDocument(documentId);
  if (!opened) return textResponse(404, "Documento no encontrado.");
  if (opened.state === "SIN_ARCHIVO" || !opened.bytes) return textResponse(410, `El archivo de ${opened.doc.fileName} no está en el almacenamiento.`);
  if (opened.state === "ALTERADO") {
    return textResponse(409, `El archivo de ${opened.doc.fileName} no coincide con la huella registrada al emitirlo; no se entrega.`);
  }
  return pdfResponse(opened.bytes, opened.doc.fileName, req.nextUrl.searchParams.get("ver") === "1" ? "inline" : "attachment");
}
