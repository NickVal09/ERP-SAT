import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { DOCX_MIME, fileResponse, pdfResponse, textResponse } from "@/server/documents/http";
import { renderDailyReport } from "@/server/operations/daily-report.service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Informe diario de campo (SAT-CPP-IF): `?formato=docx` (Word, por defecto) o `?formato=pdf`. */
export async function GET(req: Request, { params }: { params: Promise<{ dailyLogId: string }> }) {
  const { dailyLogId } = await params;
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  if (!hasPermission(user, "daily_log", "VIEW") && !hasPermission(user, "work_order", "VIEW")) return textResponse(403, "No tiene permisos para ver partes diarios.");
  const format = new URL(req.url).searchParams.get("formato") === "pdf" ? "pdf" : "docx";
  const out = await renderDailyReport(dailyLogId, user, (r, a) => hasPermission(user, r, a), format);
  if (!out) return textResponse(404, "Parte diario no encontrado o no asignado a usted.");
  return format === "pdf" ? pdfResponse(out.bytes, out.fileName, "inline") : fileResponse(out.bytes, out.fileName, DOCX_MIME, "attachment");
}
