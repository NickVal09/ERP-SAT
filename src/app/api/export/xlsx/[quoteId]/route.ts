import { Prisma } from "@prisma/client";
import { XLSX_MIME } from "@/lib/export/excel-generator";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { fileResponse, textResponse } from "@/server/documents/http";
import { renderBudgetXlsx } from "@/server/documents/excel.service";

export const dynamic = "force-dynamic";

/** Presupuesto completo en Excel (resumen, desagregado, APU y requerimientos) con fórmulas. */
export async function GET(_req: Request, { params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  // Lleva costos y APU: solo roles que exportan cotizaciones
  if (!hasPermission(user, "quote", "EXPORT")) return textResponse(403, "No tiene permisos para exportar el presupuesto.");
  try {
    const { bytes, fileName } = await renderBudgetXlsx(quoteId, { userId: user.id });
    return fileResponse(bytes, fileName, XLSX_MIME, "attachment");
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") return textResponse(404, "Cotización no encontrada.");
    throw e;
  }
}
