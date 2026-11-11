import "server-only";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { COMPANY_PROFILE_KEY, type CompanyProfile } from "@/lib/validation/documents";
import { loadCompanyProfile } from "./fcc.data";

/** Guarda los datos de la empresa que encabezan el FCC (solo administradores). */
export async function saveCompanyProfile(user: CurrentUser, profile: CompanyProfile): Promise<{ ok: true }> {
  await prisma.$transaction(async (tx) => {
    const before = await loadCompanyProfile(tx);
    await tx.companySetting.upsert({
      where: { key: COMPANY_PROFILE_KEY },
      create: { key: COMPANY_PROFILE_KEY, value: profile },
      update: { value: profile },
    });
    await tx.auditLog.create({
      data: { userId: user.id, action: "UPDATE", entity: "CompanySetting", entityId: COMPANY_PROFILE_KEY, before, after: profile },
    });
  });
  return { ok: true };
}
