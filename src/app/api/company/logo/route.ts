import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { textResponse } from "@/server/documents/http";
import { logoMime, openCompanyLogo } from "@/server/documents/logo.service";

export const dynamic = "force-dynamic";

/** Logo vigente de la empresa (para la pantalla del FCC); solo si coincide con su huella. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  if (!hasPermission(user, "quote", "VIEW")) return textResponse(403, "No tiene permisos para ver este recurso.");

  const logo = await openCompanyLogo();
  if (!logo) return textResponse(404, "No hay logo cargado.");
  if (!logo.bytes) return textResponse(logo.state === "ALTERADO" ? 409 : 410, "El archivo del logo no está íntegro en el almacenamiento.");
  return new Response(new Uint8Array(logo.bytes), {
    headers: {
      "Content-Type": logoMime(logo.meta),
      "Content-Length": String(logo.bytes.length),
      // La URL lleva la huella (?v=…): cambiar el logo cambia la URL
      "Cache-Control": "private, max-age=86400",
      ETag: `"${logo.meta.sha256}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
