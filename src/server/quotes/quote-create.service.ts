import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { checkRuc } from "@/lib/masters/ruc";
import { draftToWbs, endDateFor, numberDraftRows, quickMarkup, suggestQuoteCode, quoteCodePrefix } from "@/lib/quotes/new-quote";
import { describeNewQuoteIssue, newQuoteSchema } from "@/lib/validation/new-quote";
import { BusinessError, toFailure, writeBudget } from "./budget.service";

type Db = Prisma.TransactionClient | typeof prisma;

export type CreateQuoteResult =
  | { ok: true; id: string; code: string; total: number; warnings: string[] }
  | { ok: false; error: string; issues?: string[] };

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Código sugerido para una cotización nueva: siguiente correlativo SAT-AA-PE-NNNN del año (editable). */
export async function suggestNextQuoteCode(db: Db, year: number): Promise<string> {
  const rows = await db.projectQuote.findMany({
    where: { code: { startsWith: quoteCodePrefix(year) } },
    select: { code: true },
    distinct: ["code"],
  });
  return suggestQuoteCode(
    rows.map((r) => r.code),
    year,
  );
}

/**
 * Crea la cotización (Rev A, BORRADOR) con sus ítems a precio unitario directo.
 * Todo en una transacción: cliente nuevo (si se pidió), cabecera, presupuesto
 * (mismo `writeBudget` que el editor, con recálculo del motor) y auditoría.
 */
export async function createQuote(
  user: CurrentUser,
  raw: unknown,
  opts: { canCreateClient: boolean },
): Promise<CreateQuoteResult> {
  const parsed = newQuoteSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = [...new Set(parsed.error.issues.map(describeNewQuoteIssue))].slice(0, 8);
    return { ok: false, error: issues[0] ?? "Datos inválidos.", issues };
  }
  const input = parsed.data;

  const numbered = numberDraftRows(input.items);
  if (numbered.error) return { ok: false, error: numbered.error };
  // Ids propios del servidor (no se reutilizan los del navegador)
  const ids = new Map(numbered.rows.map((r) => [r.id, randomUUID()] as const));
  const toCost = input.currency === "USD" && input.exchangeRate != null ? input.exchangeRate : 1;
  const wbs = draftToWbs(numbered.rows, toCost).map((n) => ({ ...n, id: ids.get(n.id)!, parentId: n.parentId ? ids.get(n.parentId)! : null }));

  try {
    return await prisma.$transaction(
      async (tx) => {
        // Código único (en cualquier revisión)
        const taken = await tx.projectQuote.findFirst({ where: { code: input.code }, select: { revision: true } });
        if (taken) {
          const next = await suggestNextQuoteCode(tx, Number(input.quoteDate.slice(0, 4)));
          throw new BusinessError(`El código ${input.code} ya existe (Rev ${taken.revision}). Use otro, por ejemplo ${next}.`);
        }

        // Cliente: existente y activo, o nuevo (RUC válido y no registrado)
        let clientId: string;
        if (input.client.mode === "existing") {
          const client = await tx.client.findUnique({ where: { id: input.client.id }, select: { isActive: true, businessName: true } });
          if (!client) throw new BusinessError("El cliente seleccionado ya no existe.");
          if (!client.isActive) throw new BusinessError(`El cliente «${client.businessName}» está inactivo. Reactívelo en Maestros o elija otro.`);
          clientId = input.client.id;
          if (input.contactId) {
            const contact = await tx.clientContact.findUnique({ where: { id: input.contactId }, select: { clientId: true } });
            if (contact?.clientId !== clientId) throw new BusinessError("El contacto no pertenece al cliente seleccionado.");
          }
        } else {
          if (!opts.canCreateClient) throw new BusinessError("Su rol no puede registrar clientes. Elija uno de la lista o pida que lo registren en Maestros.");
          const check = checkRuc(input.client.ruc);
          if (!check.ok) throw new BusinessError(check.error);
          const other = await tx.client.findUnique({ where: { ruc: input.client.ruc }, select: { businessName: true } });
          if (other) throw new BusinessError(`El RUC ${input.client.ruc} ya está registrado a nombre de «${other.businessName}». Selecciónelo de la lista.`);
          const data = { ruc: input.client.ruc, businessName: input.client.businessName };
          const created = await tx.client.create({ data });
          await tx.auditLog.create({ data: { userId: user.id, action: "CREATE", entity: "Client", entityId: created.id, after: data } });
          clientId = created.id;
        }

        // Responsable (por defecto, quien crea)
        const ownerId = input.ownerId ?? user.id;
        const owner = await tx.user.findUnique({ where: { id: ownerId }, select: { isActive: true } });
        if (!owner?.isActive) throw new BusinessError("El responsable seleccionado no está activo.");

        const calendar = await tx.workCalendar.findFirst({ where: { isDefault: true }, select: { id: true } });
        const startDate = input.startDate ? day(input.startDate) : null;
        const endDate = input.startDate && input.executionDays ? day(endDateFor(input.startDate, input.executionDays)) : null;

        const quote = await tx.projectQuote.create({
          data: {
            code: input.code,
            revision: "A",
            revisionNumber: 0,
            status: "BORRADOR",
            title: input.title,
            clientId,
            contactId: input.client.mode === "existing" ? input.contactId : null,
            location: input.location,
            discipline: input.discipline,
            quoteDate: day(input.quoteDate),
            validityDays: input.validityDays,
            executionDays: input.executionDays,
            currency: input.currency,
            exchangeRate: input.currency === "USD" && input.exchangeRate != null ? new Prisma.Decimal(input.exchangeRate.toString()) : null,
            calcMethod: "SAT_APU",
            calendarId: calendar?.id ?? null,
            startDate,
            endDate,
            scope: input.scope,
            paymentTerms: input.paymentTerms,
            exclusions: input.exclusions,
            notes: input.notes,
            ownerId,
            createdById: user.id,
          },
          include: { calendar: { include: { holidays: true } } },
        });

        const { summary, warnings } = await writeBudget(tx, quote, {
          wbs,
          overhead: [],
          markup: quickMarkup(input.applyIgv, input.igvRate),
          supervisionAllocation: "GASTOS_GENERALES",
        });

        await tx.auditLog.create({
          data: {
            userId: user.id,
            action: "CREATE",
            entity: "ProjectQuote",
            entityId: quote.id,
            after: {
              code: quote.code,
              revision: quote.revision,
              title: quote.title,
              clientId,
              currency: quote.currency,
              items: wbs.length,
              subtotal: summary.subtotal,
              total: summary.total,
            },
          },
        });

        return { ok: true as const, id: quote.id, code: quote.code, total: summary.total, warnings };
      },
      { timeout: 30_000 },
    );
  } catch (e) {
    // Carrera: otro usuario tomó el mismo código entre la verificación y el alta
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const target = String(e.meta?.target ?? "");
      return { ok: false, error: target.includes("ruc") ? "Ese RUC acaba de registrarse. Selecciónelo de la lista." : `El código ${input.code} acaba de usarse. Pruebe con otro.` };
    }
    return toFailure(e);
  }
}
