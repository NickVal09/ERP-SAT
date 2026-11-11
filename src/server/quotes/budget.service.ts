import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import {
  assertQuoteEditable,
  assertTransition,
  calculateQuote,
  InvalidTransitionError,
  nextRevision,
  QuoteLockedError,
  REVISABLE_STATUSES,
} from "@/lib/engine/apu-engine";
import { issueText, saveBudgetSchema, type SaveBudgetInput, type SaveBudgetResult } from "@/lib/validation/budget";
import { quoteCalcParams, quoteCalendar } from "./budget.queries";

// El workflow (envío a aprobación, firmas, estados) vive en ./approval.service.ts

export class BusinessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BusinessError";
  }
}

const dec = (n: number) => new Prisma.Decimal(n.toString());
const decOrNull = (n: number | null | undefined) => (n == null ? null : dec(n));

export function toFailure(e: unknown): { ok: false; error: string } {
  if (e instanceof BusinessError || e instanceof QuoteLockedError || e instanceof InvalidTransitionError) {
    return { ok: false, error: e.message };
  }
  // Excepción lanzada por los triggers de bloqueo (prisma/sql/quote_lock_triggers.sql)
  if (e instanceof Error && /bloqueada/.test(e.message)) return { ok: false, error: "La revisión está bloqueada." };
  throw e;
}

// -----------------------------------------------------------------------------
//  Guardar presupuesto (WBS + APU + GG + márgenes) con recálculo autoritativo
// -----------------------------------------------------------------------------

/** Contenido del presupuesto (lo que edita el editor o arma el formulario de nueva cotización). */
export type BudgetContent = Pick<SaveBudgetInput, "wbs" | "overhead" | "markup" | "supervisionAllocation" | "params">;

type QuoteForWrite = Prisma.ProjectQuoteGetPayload<{ include: { calendar: { include: { holidays: true } } } }>;

/**
 * Reemplaza el presupuesto de una revisión editable (WBS, APU, GG, márgenes) y
 * actualiza los totales en caché con el motor; los totales del cliente nunca se
 * usan. La comparten `saveBudget` y la creación de cotizaciones.
 */
export async function writeBudget(tx: Prisma.TransactionClient, current: QuoteForWrite, input: BudgetContent) {
  // Parámetros de cálculo de la cabecera (método, plazo ofertado y TC)
  let quote = current;
  if (input.params) {
    const p = input.params;
    if (p.calcMethod === "S10" && current.calcMethod === "SAT_APU") {
      throw new BusinessError("Una revisión calculada con APU.xlsx no puede volver al cálculo S10.");
    }
    const exchangeRate = current.currency === "USD" && p.exchangeRate != null ? new Prisma.Decimal(p.exchangeRate.toString()) : null;
    if (current.currency === "USD" && exchangeRate == null && p.calcMethod === "SAT_APU") {
      throw new BusinessError("Ingrese el tipo de cambio: la oferta es en dólares.");
    }
    quote = { ...current, calcMethod: p.calcMethod, executionDays: p.executionDays, exchangeRate };
    await tx.projectQuote.update({ where: { id: current.id }, data: { calcMethod: p.calcMethod, executionDays: p.executionDays, exchangeRate } });
  }
  // Unidades de medida
  const unitCodes = [...new Set(input.wbs.map((n) => n.unit).filter((u): u is string => !!u))];
  const units = await tx.unitOfMeasure.findMany({ where: { code: { in: unitCodes } } });
  const unitId = new Map(units.map((u) => [u.code, u.id] as const));
  const unknown = unitCodes.filter((c) => !unitId.has(c));
  if (unknown.length) throw new BusinessError(`Unidades no registradas: ${unknown.join(", ")}`);

  // Recursos: deben existir y su categoría es inmutable
  const lines = input.wbs.flatMap((n) => n.apu?.lines ?? []);
  const resources = await tx.resource.findMany({
    where: { id: { in: [...new Set(lines.map((l) => l.resourceId))] } },
    select: { id: true, code: true, category: true },
  });
  const resById = new Map(resources.map((r) => [r.id, r] as const));
  for (const l of lines) {
    const r = resById.get(l.resourceId);
    if (!r) throw new BusinessError(`Recurso inexistente: ${l.resourceId}`);
    if (r.category !== l.category) throw new BusinessError(`Categoría inconsistente para el recurso ${r.code}.`);
  }

  // Recalculo en servidor: los totales del cliente se ignoran
  // Personal de GG enlazado: solo mano de obra
  const ggResourceIds = [...new Set(input.overhead.map((o) => o.resourceId).filter((id): id is string => !!id))];
  if (ggResourceIds.length) {
    const labor = await tx.resource.findMany({ where: { id: { in: ggResourceIds }, category: "MANO_DE_OBRA" }, select: { id: true } });
    if (labor.length !== ggResourceIds.length) throw new BusinessError("El personal de Gastos Generales debe enlazarse a un recurso de mano de obra.");
  }

  const calc = calculateQuote({
    ...quoteCalendar(quote),
    ...quoteCalcParams(quote),
    wbs: input.wbs,
    overheadItems: input.overhead,
    markup: input.markup,
    supervisionAllocation: input.supervisionAllocation,
  });
  if (calc.rows.length !== input.wbs.length) throw new BusinessError("La estructura WBS contiene referencias circulares.");

  // Campos que el editor no maneja: se preservan por id al reemplazar
  const [prevWbs, prevOverhead] = await Promise.all([
    tx.wbsItem.findMany({
      where: { quoteId: quote.id },
      select: { id: true, discipline: true, crews: true, plannedStart: true, plannedEnd: true, notes: true },
    }),
    tx.overheadItem.findMany({ where: { quoteId: quote.id }, select: { id: true, group: true, resourceId: true, unitId: true } }),
  ]);
  const keepWbs = new Map(prevWbs.map(({ id, ...rest }) => [id, rest] as const));
  const keepOverhead = new Map(prevOverhead.map(({ id, ...rest }) => [id, rest] as const));

  // Reemplazo completo: una revisión editable no tiene OT ni partes diarios asociados
  await tx.wbsItem.deleteMany({ where: { quoteId: quote.id } });
  const nodeById = new Map(input.wbs.map((n) => [n.id, n] as const));
  const ordered = calc.rows.map((row) => ({ row, node: nodeById.get(row.id)! })); // preorden → padres primero

  if (ordered.length) {
    await tx.wbsItem.createMany({
      data: ordered.map(({ row, node }) => ({
        ...keepWbs.get(node.id),
        id: node.id,
        quoteId: quote.id,
        parentId: node.parentId,
        code: node.code,
        sortOrder: node.sortOrder,
        level: row.level,
        itemType: node.itemType,
        description: node.description,
        unitId: node.unit ? unitId.get(node.unit)! : null,
        quantity: dec(node.quantity),
        directUnitPrice: node.itemType === "PARTIDA" && !node.apu ? decOrNull(node.directUnitPrice) : null,
        cacheUnitCost: dec(row.unitCostWithSupervision),
        cacheTotal: dec(row.totalWithSupervision),
      })),
    });
  }

  const headers: Prisma.ApuHeaderCreateManyInput[] = [];
  const details: Prisma.ApuDetailCreateManyInput[] = [];
  for (const { row, node } of ordered) {
    if (node.itemType !== "PARTIDA" || !node.apu) continue;
    const headerId = randomUUID();
    const r = row.apu;
    headers.push({
      id: headerId,
      wbsItemId: node.id,
      templateId: node.apu.templateId ?? null,
      dailyOutput: dec(node.apu.dailyOutput),
      equipmentDailyOutput: decOrNull(node.apu.equipmentDailyOutput ?? null),
      dailyHours: decOrNull(node.apu.dailyHours),
      cacheLaborCost: dec(r?.byCategory.MANO_DE_OBRA ?? 0),
      cacheMaterialCost: dec(r?.byCategory.MATERIAL ?? 0),
      cacheEquipmentCost: dec(r?.byCategory.EQUIPO_HERRAMIENTA ?? 0),
      cacheSubcontractCost: dec(r?.byCategory.SUBCONTRATO ?? 0),
      cacheUnitCost: dec(r?.unitCost ?? 0),
    });
    const computed = new Map(r?.lines.map((l) => [l.id, l] as const));
    node.apu.lines.forEach((l, i) =>
      details.push({
        id: l.id,
        apuHeaderId: headerId,
        resourceId: l.resourceId,
        category: l.category,
        quantityMode: l.quantityMode,
        crew: decOrNull(l.crew),
        quantity: decOrNull(l.quantity),
        wastePct: dec(l.wastePct),
        percentBase: l.percentBase ?? null,
        percent: decOrNull(l.percent),
        unitPrice: dec(l.unitPrice),
        sortOrder: i,
        cacheQuantity: dec(computed.get(l.id)?.quantity ?? 0),
        cachePartial: dec(computed.get(l.id)?.partial ?? 0),
      }),
    );
  }
  if (headers.length) await tx.apuHeader.createMany({ data: headers });
  if (details.length) await tx.apuDetail.createMany({ data: details });

  // Gastos generales y márgenes
  const ggPartial = new Map(calc.overhead.lines.map((l) => [l.id, l.partial] as const));
  await tx.overheadItem.deleteMany({ where: { quoteId: quote.id } });
  if (input.overhead.length) {
    await tx.overheadItem.createMany({
      data: input.overhead.map((o, i) => ({
        id: o.id,
        quoteId: quote.id,
        group: o.group ?? keepOverhead.get(o.id)?.group ?? (o.isSupervision || o.resourceId ? "PERSONAL_TECNICO" : "OTROS"),
        resourceId: o.resourceId === undefined ? (keepOverhead.get(o.id)?.resourceId ?? null) : o.resourceId,
        unitId: keepOverhead.get(o.id)?.unitId ?? null,
        nature: o.nature,
        basis: o.basis,
        description: o.description,
        quantity: dec(o.quantity),
        participation: dec(o.participation),
        duration: decOrNull(o.duration),
        unitCost: dec(o.unitCost),
        isSupervision: o.isSupervision,
        sortOrder: i,
        cachePartial: dec(ggPartial.get(o.id) ?? 0),
      })),
    });
  }
  const markup = {
    ...input.markup,
    ggPercent: dec(input.markup.ggPercent),
    utilityPct: dec(input.markup.utilityPct),
    discountPct: dec(input.markup.discountPct),
    igvRate: dec(input.markup.igvRate),
    ggRequiredPct: decOrNull(input.markup.ggRequiredPct ?? null),
  };
  await tx.quoteMarkup.upsert({ where: { quoteId: quote.id }, create: { quoteId: quote.id, ...markup }, update: markup });

  const s = calc.summary;
  const updated = await tx.projectQuote.update({
    where: { id: quote.id },
    data: {
      supervisionAllocation: input.supervisionAllocation,
      cacheWorkingDays: calc.workingDays,
      cacheLaborCost: dec(s.laborCost),
      cacheMaterialCost: dec(s.materialCost),
      cacheEquipmentCost: dec(s.equipmentCost),
      cacheSubcontractCost: dec(s.subcontractCost),
      cacheDirectCost: dec(s.directCost),
      cacheOverhead: dec(s.overhead),
      cacheUtility: dec(s.utility),
      cacheDiscount: dec(s.discount),
      cacheSubtotal: dec(s.subtotal),
      cacheTax: dec(s.tax),
      cacheTotal: dec(s.total),
      cacheCalculatedAt: new Date(),
    },
  });
  return { updatedAt: updated.updatedAt, summary: s, warnings: calc.warnings };
}

export async function saveBudget(raw: unknown, user: CurrentUser): Promise<SaveBudgetResult> {
  const parsed = saveBudgetSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos", issues: parsed.error.issues.slice(0, 10).map((i) => issueText(i, raw)) };
  }
  const input = parsed.data;

  try {
    return await prisma.$transaction(
      async (tx) => {
        const quote = await tx.projectQuote.findUnique({
          where: { id: input.quoteId },
          include: { calendar: { include: { holidays: true } } },
        });
        if (!quote) throw new BusinessError("Cotización no encontrada.");
        assertQuoteEditable(quote);
        if (quote.updatedAt.toISOString() !== input.expectedUpdatedAt) {
          throw new BusinessError("Otro usuario modificó esta cotización. Recargue para ver la última versión.");
        }

        const { updatedAt, summary: s, warnings } = await writeBudget(tx, quote, input);

        await tx.auditLog.create({
          data: {
            userId: user.id,
            action: "UPDATE",
            entity: "ProjectQuote.budget",
            entityId: quote.id,
            before: { directCost: quote.cacheDirectCost.toNumber(), total: quote.cacheTotal.toNumber() },
            after: { directCost: s.directCost, total: s.total, items: input.wbs.length },
          },
        });

        return { ok: true as const, updatedAt: updatedAt.toISOString(), directCost: s.directCost, total: s.total, warnings };
      },
      { timeout: 30_000 },
    );
  } catch (e) {
    return toFailure(e);
  }
}

// -----------------------------------------------------------------------------
//  Revisiones: clonar Rev N → Rev N+1 (la anterior queda SUPERADA y bloqueada)
// -----------------------------------------------------------------------------

export async function createRevision(quoteId: string, user: CurrentUser): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    return await prisma.$transaction(async (tx) => {
      const src = await tx.projectQuote.findUnique({
        where: { id: quoteId },
        include: { markup: true, overheadItems: true, wbsItems: { include: { apu: { include: { details: true } } } } },
      });
      if (!src) throw new BusinessError("Cotización no encontrada.");
      if (!REVISABLE_STATUSES.includes(src.status)) {
        throw new BusinessError(`Solo se revisa una cotización aprobada o enviada (estado actual: ${src.status}).`);
      }
      const newer = await tx.projectQuote.findFirst({ where: { code: src.code, revisionNumber: { gt: src.revisionNumber } } });
      if (newer) throw new BusinessError(`Ya existe la Rev ${newer.revision} de ${src.code}.`);

      const { revision, revisionNumber } = nextRevision(src);
      const copy = await tx.projectQuote.create({
        data: {
          code: src.code, revision, revisionNumber, previousRevisionId: src.id, status: "BORRADOR",
          title: src.title, clientId: src.clientId, contactId: src.contactId, location: src.location, discipline: src.discipline,
          validityDays: src.validityDays, executionDays: src.executionDays, currency: src.currency, exchangeRate: src.exchangeRate, dailyHours: src.dailyHours,
          calendarId: src.calendarId, startDate: src.startDate, endDate: src.endDate, supervisionAllocation: src.supervisionAllocation, calcMethod: src.calcMethod,
          scope: src.scope, exclusions: src.exclusions, paymentTerms: src.paymentTerms, deliveryTerms: src.deliveryTerms, warrantyTerms: src.warrantyTerms,
          notes: src.notes, ownerId: src.ownerId, createdById: user.id,
          cacheWorkingDays: src.cacheWorkingDays, cacheLaborCost: src.cacheLaborCost, cacheMaterialCost: src.cacheMaterialCost,
          cacheEquipmentCost: src.cacheEquipmentCost, cacheSubcontractCost: src.cacheSubcontractCost, cacheDirectCost: src.cacheDirectCost,
          cacheOverhead: src.cacheOverhead, cacheUtility: src.cacheUtility, cacheDiscount: src.cacheDiscount, cacheSubtotal: src.cacheSubtotal,
          cacheTax: src.cacheTax, cacheTotal: src.cacheTotal, cacheCalculatedAt: src.cacheCalculatedAt,
        },
      });

      const idMap = new Map(src.wbsItems.map((w) => [w.id, randomUUID()] as const));
      const items = [...src.wbsItems].sort((a, b) => a.level - b.level);
      await tx.wbsItem.createMany({
        data: items.map(({ apu: _apu, id, quoteId: _q, parentId, ...w }) => ({
          ...w,
          id: idMap.get(id)!,
          quoteId: copy.id,
          parentId: parentId ? idMap.get(parentId)! : null,
        })),
      });
      const apus = items.flatMap((w) => (w.apu ? [{ wbsId: w.id, apu: w.apu }] : []));
      const headerIds = new Map(apus.map(({ apu }) => [apu.id, randomUUID()] as const));
      if (apus.length) {
        await tx.apuHeader.createMany({
          data: apus.map(({ wbsId, apu: { details: _d, id, wbsItemId: _w, updatedAt: _u, ...h } }) => ({ ...h, id: headerIds.get(id)!, wbsItemId: idMap.get(wbsId)! })),
        });
        const details = apus.flatMap(({ apu }) => apu.details.map(({ id: _id, apuHeaderId, ...d }) => ({ ...d, apuHeaderId: headerIds.get(apuHeaderId)! })));
        if (details.length) await tx.apuDetail.createMany({ data: details });
      }
      if (src.overheadItems.length) {
        await tx.overheadItem.createMany({ data: src.overheadItems.map(({ id: _id, quoteId: _q, ...o }) => ({ ...o, quoteId: copy.id })) });
      }
      if (src.markup) {
        const { id: _id, quoteId: _q, updatedAt: _u, ...m } = src.markup;
        await tx.quoteMarkup.create({ data: { ...m, quoteId: copy.id } });
      }

      assertTransition(src.status, "SUPERADA");
      await tx.projectQuote.update({ where: { id: src.id }, data: { status: "SUPERADA" } });
      await tx.auditLog.create({
        data: { userId: user.id, action: "CREATE_REVISION", entity: "ProjectQuote", entityId: copy.id, after: { from: `${src.code} Rev ${src.revision}`, to: `Rev ${revision}` } },
      });
      return { ok: true as const, id: copy.id };
    });
  } catch (e) {
    return toFailure(e);
  }
}

/** Precios de lista vigentes (Resource.unitPrice) para "Actualizar precios". */
export async function currentPrices(resourceIds: string[]): Promise<Record<string, number>> {
  const rows = await prisma.resource.findMany({ where: { id: { in: resourceIds.slice(0, 5000) } }, select: { id: true, unitPrice: true } });
  return Object.fromEntries(rows.map((r) => [r.id, r.unitPrice.toNumber()]));
}
