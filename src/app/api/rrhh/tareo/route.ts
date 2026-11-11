import { XLSX_MIME } from "@/lib/export/excel-generator";
import { buildTareoXlsx, tareoFileName } from "@/lib/export/tareo-xlsx";
import { todayInLima } from "@/lib/quotes/new-quote";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { fileResponse, textResponse } from "@/server/documents/http";
import { loadCompanyProfile } from "@/server/documents/fcc.data";
import { docxLogo } from "@/server/documents/word.service";
import { loadTareo } from "@/server/hr/hr.queries";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Tareo semanal en Excel: `?semana=AAAA-MM-DD` (cualquier día de la semana) y `?ot=<id>` opcional. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  if (!hasPermission(user, "hr", "VIEW")) return textResponse(403, "No tiene permisos para ver el tareo.");
  const url = new URL(req.url);
  const raw = url.searchParams.get("semana");
  const date = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : todayInLima();
  const ot = url.searchParams.get("ot") || null;
  const [tareo, company, logo, wo] = await Promise.all([
    loadTareo(date, ot),
    loadCompanyProfile(prisma),
    docxLogo(),
    ot ? prisma.workOrder.findUnique({ where: { id: ot }, select: { number: true, title: true } }) : null,
  ]);
  const bytes = await buildTareoXlsx({
    company,
    logo: logo ? { data: logo.data, extension: logo.type === "jpg" ? "jpeg" : "png", width: logo.width, height: logo.height } : null,
    week: tareo.week,
    holidays: tareo.holidays,
    rows: tareo.rows,
    scope: wo ? `${wo.number} · ${wo.title}` : "Todas las órdenes de trabajo",
    generatedBy: user.name ?? "usuario del ERP",
  });
  await prisma.auditLog.create({ data: { userId: user.id, action: "EXPORT", entity: "Tareo", entityId: tareo.week.start, after: { week: tareo.week.start, workOrderId: ot, rows: tareo.rows.length } } });
  return fileResponse(bytes, tareoFileName(tareo.week.start), XLSX_MIME, "attachment");
}
