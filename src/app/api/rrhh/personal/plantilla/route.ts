import { XLSX_MIME } from "@/lib/export/excel-generator";
import { buildPayrollTemplate, PAYROLL_TEMPLATE_FILE } from "@/lib/hr/payroll-template";
import { todayInLima } from "@/lib/quotes/new-quote";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { fileResponse, textResponse } from "@/server/documents/http";
import { loadCompanyProfile } from "@/server/documents/fcc.data";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONTHS = ["ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO", "JULIO", "AGOSTO", "SETIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"];

/** Plantilla modelo (formato de la planilla mensual SAT) para la carga masiva de personal. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return textResponse(401, "Sesión expirada. Inicie sesión nuevamente.");
  if (!hasPermission(user, "hr", "VIEW")) return textResponse(403, "No tiene permisos de RR. HH.");
  const [jobs, company] = await Promise.all([
    prisma.jobTitle.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { name: true } }),
    loadCompanyProfile(prisma),
  ]);
  const today = todayInLima();
  const bytes = await buildPayrollTemplate({
    jobTitles: jobs.map((j) => j.name),
    company: { name: company.legalName, ruc: company.ruc },
    period: `${MONTHS[Number(today.slice(5, 7)) - 1]} ${today.slice(0, 4)}`,
  });
  return fileResponse(bytes, PAYROLL_TEMPLATE_FILE, XLSX_MIME, "attachment");
}
