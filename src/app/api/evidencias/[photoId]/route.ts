import { canAccessWorkOrder } from "@/lib/operations/scope";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { textResponse } from "@/server/documents/http";
import { readEvidence } from "@/server/operations/evidence";

export const dynamic = "force-dynamic";

/** Foto de evidencia de un parte diario (solo para quien puede ver la OT). */
export async function GET(_req: Request, { params }: { params: Promise<{ photoId: string }> }) {
  const { photoId } = await params;
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  if (!hasPermission(user, "daily_log", "VIEW") && !hasPermission(user, "work_order", "VIEW")) return textResponse(403, "No tiene permisos para ver evidencias.");
  const photo = await prisma.dailyLogPhoto.findUnique({
    where: { id: photoId },
    select: { fileKey: true, mimeType: true, dailyLog: { select: { workOrder: { select: { supervisorId: true } } } } },
  });
  if (!photo) return textResponse(404, "Foto no encontrada.");
  if (!canAccessWorkOrder(user, photo.dailyLog.workOrder)) return textResponse(403, "La OT no está asignada a usted.");
  const bytes = await readEvidence(photo.fileKey);
  if (!bytes) return textResponse(410, "El archivo de la foto ya no está en el servidor (storage/evidencias).");
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": photo.mimeType,
      "Content-Length": String(bytes.length),
      // Inmutable: cada foto tiene su propio id; una corrección crea otra
      "Cache-Control": "private, max-age=86400, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
