import "server-only";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { assertQuoteEditable } from "@/lib/engine/apu-engine";
import type { CommercialTerms } from "@/lib/validation/documents";
import { toFailure } from "./budget.service";
import { endDateFor } from "@/lib/quotes/new-quote";

const FIELDS = ["location", "validityDays", "executionDays", "scope", "paymentTerms", "deliveryTerms", "warrantyTerms", "exclusions", "notes"] as const;

/** AAAA-MM-DD de una fecha de base de datos (columna @db.Date) o null. */
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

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
          startDate: true, endDate: true,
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
      // Inicio y término: la fecha de término sale del inicio y del plazo (igual que en «Nueva cotización»)
      const startIso = terms.startDate;
      const endIso = startIso && next.executionDays ? endDateFor(startIso, next.executionDays) : null;
      const nextStart = startIso ? new Date(`${startIso}T00:00:00Z`) : null;
      const nextEnd = endIso ? new Date(`${endIso}T00:00:00Z`) : null;

      const changed = FIELDS.filter((f) => q[f] !== next[f]);
      const dateChanged = isoDay(q.startDate) !== startIso || isoDay(q.endDate) !== endIso;
      if (changed.length === 0 && !dateChanged) return { ok: true as const, changed: 0 };
      const before = Object.fromEntries(changed.map((f) => [f, q[f]]));
      const after = Object.fromEntries(changed.map((f) => [f, next[f]]));
      if (dateChanged) {
        before.startDate = isoDay(q.startDate);
        before.endDate = isoDay(q.endDate);
        after.startDate = startIso;
        after.endDate = endIso;
      }
      await tx.projectQuote.update({ where: { id: quoteId }, data: { ...next, startDate: nextStart, endDate: nextEnd } });
      await tx.auditLog.create({
        data: { userId: user.id, action: "UPDATE", entity: "ProjectQuote", entityId: quoteId, before, after },
      });
      return { ok: true as const, changed: changed.length + (dateChanged ? 1 : 0) };
    });
  } catch (e) {
    return toFailure(e);
  }
}