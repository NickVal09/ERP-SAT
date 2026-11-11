import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { textResponse } from "@/server/documents/http";
import { readVisitPhoto } from "@/server/quotes/field-visit.service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Foto de una visita técnica en campo (solo para quien puede ver cotizaciones). */
export async function GET(_req: Request, { params }: { params: Promise<{ photoId: string }> }) {
  const { photoId } = await params;
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  if (!hasPermission(user, "quote", "VIEW")) return textResponse(403, "No tiene permisos para ver cotizaciones.");
  const file = await readVisitPhoto(photoId);
  if (!file) return textResponse(404, "Foto no encontrada.");
  if (!file.bytes) return textResponse(410, "El archivo de la foto ya no está en el servidor (storage/visitas).");
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.photo.mimeType,
      "Content-Length": String(file.bytes.length),
      // Inmutable: cada foto tiene su propio id; reemplazarla crea otra
      "Cache-Control": "private, max-age=86400, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
