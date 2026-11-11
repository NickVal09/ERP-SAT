import "server-only";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { assertQuoteEditable } from "@/lib/engine/apu-engine";
import type { CommercialTerms } from "@/lib/validation/documents";
import { toFailure } from "./budget.service";

const FIELDS = ["location", "validityDays", "executionDays", "scope", "paymentTerms", "deliveryTerms", "warrantyTerms", "exclusions", "notes"] as const;

/**
 * Textos comerciales del FCC. Se editan solo mientras la revisión es editable:
 * lo que aprueban las tres firmas incluye las condiciones (el trigger de la BD
 * también las bloquea desde APROBADA).
 */
export async function updateCommercialTerms(quoteId: string, user: CurrentUser, terms: CommercialTerms): Promise<{ ok: true; changed: number } | { ok: false; error: string }> {
  try {
    return await prisma.$transaction(async (tx) => {
      const q = await tx.projectQuote.findUniqueOrThrow({
        where: { id: quoteId },
        select: {
          code: true, revision: true, status: true, isLocked: true,
          location: true, validityDays: true, executionDays: true, scope: true, paymentTerms: true, deliveryTerms: true, warrantyTerms: true, exclusions: true, notes: true,
        },
      });
      assertQuoteEditable(q);
      const next = {
        location: terms.location || null,
        validityDays: terms.validityDays,
        executionDays: terms.executionDays,
        scope: terms.scope || null,
        paymentTerms: terms.paymentTerms || null,
        deliveryTerms: terms.deliveryTerms || null,
        warrantyTerms: terms.warrantyTerms || null,
        exclusions: terms.exclusions || null,
        notes: terms.notes || null,
      };
      const changed = FIELDS.filter((f) => q[f] !== next[f]);
      if (changed.length === 0) return { ok: true as const, changed: 0 };
      await tx.projectQuote.update({ where: { id: quoteId }, data: next });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: "UPDATE",
          entity: "ProjectQuote",
          entityId: quoteId,
          before: Object.fromEntries(changed.map((f) => [f, q[f]])),
          after: Object.fromEntries(changed.map((f) => [f, next[f]])),
        },
      });
      return { ok: true as const, changed: changed.length };
    });
  } catch (e) {
    return toFailure(e);
  }
}
