import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { renderFccPreview } from "@/server/documents/fcc.service";
import { pdfResponse, textResponse } from "@/server/documents/http";

export const dynamic = "force-dynamic";

/** Vista previa del FCC (no registrada, con marca de agua). ?desagregado=1 &descargar=1 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  if (!hasPermission(user, "quote", "VIEW")) return textResponse(403, "No tiene permisos para ver esta cotización.");
  try {
    const { bytes, fileName } = await renderFccPreview(quoteId, { breakdown: req.nextUrl.searchParams.get("desagregado") === "1" });
    return pdfResponse(bytes, fileName, req.nextUrl.searchParams.get("descargar") === "1" ? "attachment" : "inline");
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") return textResponse(404, "Cotización no encontrada.");
    throw e;
  }
}
