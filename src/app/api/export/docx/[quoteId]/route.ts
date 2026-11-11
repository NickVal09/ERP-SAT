import { Prisma } from "@prisma/client";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { DOCX_MIME, fileResponse, textResponse } from "@/server/documents/http";
import { renderQuoteDocx } from "@/server/documents/word.service";

export const dynamic = "force-dynamic";

/** Cotización en Word (.docx) con la identidad SAT; mismos datos y cálculo que el FCC. */
export async function GET(_req: Request, { params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  if (!hasPermission(user, "quote", "VIEW")) return textResponse(403, "No tiene permisos para ver esta cotización.");
  try {
    const { bytes, fileName } = await renderQuoteDocx(quoteId);
    return fileResponse(bytes, fileName, DOCX_MIME, "attachment");
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") return textResponse(404, "Cotización no encontrada.");
    throw e;
  }
}
