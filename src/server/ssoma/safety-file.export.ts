import "server-only";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { loadCompanyProfile } from "@/server/documents/fcc.data";
import { docxLogo } from "@/server/documents/word.service";
import { buildSafetyFileDocx, safetyFileName } from "@/lib/export/safety-file-docx";
import { findProcedure, type Procedure } from "@/lib/library/procedures";
import { canAccessWorkOrder } from "@/lib/operations/scope";
import { todayInLima } from "@/lib/quotes/new-quote";
import { safetyFileData } from "./ssoma.queries";

/** Word del legajo técnico de seguridad de la OT (null si no existe o no está a su alcance). */
export async function renderSafetyFileDocx(user: CurrentUser, workOrderId: string) {
  const data = await safetyFileData(workOrderId);
  if (!data || !canAccessWorkOrder(user, data.wo)) return null;
  const [company, logo] = await Promise.all([loadCompanyProfile(prisma), docxLogo()]);
  const annex = data.procedures.flatMap((p) => {
    const full = findProcedure(p.code);
    return full && full.docType === "PETS" ? [full as Procedure] : [];
  });
  const bytes = await buildSafetyFileDocx(
    {
      wo: data.wo,
      compiledAt: data.file?.compiledAt ?? null,
      petarTypes: data.file?.petarTypes ?? [],
      tasks: data.tasks,
      procedures: data.procedures,
      iperc: data.iperc,
      annex,
    },
    { company, logo, issued: todayInLima() },
  );
  await prisma.auditLog.create({ data: { userId: user.id, action: "EXPORT", entity: "SafetyFile", entityId: workOrderId, after: { workOrder: data.wo.number, format: "docx" } } });
  return { bytes, fileName: safetyFileName(data.wo.number) };
}
