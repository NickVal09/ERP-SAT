import { XLSX_MIME } from "@/lib/export/excel-generator";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { fileResponse, textResponse } from "@/server/documents/http";
import { renderScheduleXlsx } from "@/server/operations/schedule-export.service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Cronograma Gantt y Curva S de la OT en Excel (Cronograma_CurvaS_<OT>.xlsx), con fórmulas y gráfico nativo. */
export async function GET(_req: Request, { params }: { params: Promise<{ workOrderId: string }> }) {
  const { workOrderId } = await params;
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  if (!hasPermission(user, "work_order", "VIEW")) return textResponse(403, "No tiene permisos para ver el cronograma.");
  const out = await renderScheduleXlsx(workOrderId, user, (r, a) => hasPermission(user, r, a));
  if (!out) return textResponse(404, "Orden de trabajo no encontrada o no asignada a usted.");
  if ("error" in out) return textResponse(409, out.error ?? "La OT no tiene cronograma.");
  return fileResponse(out.bytes, out.fileName, XLSX_MIME, "attachment");
}
