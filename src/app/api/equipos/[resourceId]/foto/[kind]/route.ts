import { EQUIPMENT_PHOTO_KINDS } from "@/lib/inventory/equipment";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { textResponse } from "@/server/documents/http";
import { readEquipmentPhoto } from "@/server/inventory/equipment-photos";

export const dynamic = "force-dynamic";

/** Foto de la ficha de un equipo (principal | placa). La URL lleva ?v=<hash>: caché inmutable. */
export async function GET(_req: Request, { params }: { params: Promise<{ resourceId: string; kind: string }> }) {
  const { resourceId, kind } = await params;
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  if (!hasPermission(user, "inventory", "VIEW") && !hasPermission(user, "resource", "VIEW")) return textResponse(403, "No tiene permisos para ver equipos.");
  if (!EQUIPMENT_PHOTO_KINDS.some((k) => k === kind)) return textResponse(404, "Foto no encontrada.");
  const eq = await prisma.equipment.findUnique({ where: { resourceId }, select: { imageKey: true, plateImageKey: true } });
  const key = kind === "principal" ? eq?.imageKey : eq?.plateImageKey;
  if (!key) return textResponse(404, "El equipo no tiene esta foto.");
  const bytes = await readEquipmentPhoto(key);
  if (!bytes) return textResponse(410, "El archivo de la foto ya no está en el servidor (storage/equipos).");
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": key.endsWith(".png") ? "image/png" : "image/jpeg",
      "Content-Length": String(bytes.length),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
