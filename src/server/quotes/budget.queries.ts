import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { QuoteCalcInput } from "@/lib/engine/apu-engine";
import type { BudgetEditorProps } from "@/components/budget/budget-editor";
import { frozenHolidayDates, parseFrozenCalendar } from "./frozen-calendar";

type Db = Prisma.TransactionClient | typeof prisma;

const n = (x: Prisma.Decimal | null | undefined) => (x == null ? null : x.toNumber());
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Calendario con el que se calcula la cotización: el congelado al enviarla a
 * aprobación (si lo tiene) o el calendario maestro vigente (borradores).
 */
export function quoteCalendar(q: {
  startDate: Date | null;
  endDate: Date | null;
  frozenCalendar?: Prisma.JsonValue | null;
  calendar: { weekendMask: string; holidays: { date: Date }[] } | null;
}) {
  const frozen = parseFrozenCalendar(q.frozenCalendar);
  if (frozen) return { startDate: q.startDate, endDate: q.endDate, weekendMask: frozen.weekendMask, holidays: frozenHolidayDates(frozen) };
  return {
    startDate: q.startDate,
    endDate: q.endDate,
    weekendMask: q.calendar?.weekendMask ?? "0000001",
    holidays: q.calendar?.holidays.map((h) => h.date) ?? [],
  };
}

const budgetInclude = {
  calendar: { include: { holidays: true } },
  client: { select: { businessName: true } },
  markup: true,
  overheadItems: { orderBy: { sortOrder: "asc" } },
  wbsItems: {
    orderBy: [{ level: "asc" }, { sortOrder: "asc" }],
    include: {
      unit: { select: { code: true } },
      apu: {
        include: {
          details: {
            orderBy: { sortOrder: "asc" },
            include: { resource: { select: { code: true, name: true, unit: { select: { code: true } } } } },
          },
        },
      },
    },
  },
} satisfies Prisma.ProjectQuoteInclude;

async function loadQuote(db: Db, quoteId: string) {
  return db.projectQuote.findUniqueOrThrow({ where: { id: quoteId }, include: budgetInclude });
}

const DEFAULT_MARKUP = { ggMode: "DESAGREGADO" as const, ggPercent: 0, utilityPct: 0.1, discountPct: 0, igvRate: 0.18, applyIgv: true, ggRequiredPct: null };

/** Parámetros de cálculo de la cabecera de la cotización (método, plazo, moneda y TC). */
export function quoteCalcParams(q: {
  calcMethod: "S10" | "SAT_APU";
  executionDays: number | null;
  currency: "PEN" | "USD";
  exchangeRate: Prisma.Decimal | null;
  dailyHours: Prisma.Decimal;
}) {
  return {
    method: q.calcMethod,
    executionDays: q.executionDays,
    currency: q.currency,
    exchangeRate: n(q.exchangeRate),
    dailyHours: q.dailyHours,
  } satisfies Partial<QuoteCalcInput>;
}

/** Estado inicial del editor + datos de cabecera, a partir de la base de datos. */
function toEditorData(q: Awaited<ReturnType<typeof loadQuote>>) {
  const initial: BudgetEditorProps["initial"] = {
    params: { calcMethod: q.calcMethod, executionDays: q.executionDays, exchangeRate: n(q.exchangeRate) },
    supervisionAllocation: q.supervisionAllocation,
    markup: q.markup
      ? {
          ggMode: q.markup.ggMode,
          ggPercent: q.markup.ggPercent.toNumber(),
          utilityPct: q.markup.utilityPct.toNumber(),
          discountPct: q.markup.discountPct.toNumber(),
          igvRate: q.markup.igvRate.toNumber(),
          applyIgv: q.markup.applyIgv,
          ggRequiredPct: n(q.markup.ggRequiredPct),
        }
      : DEFAULT_MARKUP,
    overhead: q.overheadItems.map((o) => ({
      id: o.id,
      description: o.description,
      nature: o.nature,
      basis: o.basis,
      quantity: o.quantity.toNumber(),
      participation: o.participation.toNumber(),
      duration: n(o.duration),
      unitCost: o.unitCost.toNumber(),
      isSupervision: o.isSupervision,
      group: o.group,
      resourceId: o.resourceId,
    })),
    wbs: q.wbsItems.map((w) => ({
      id: w.id,
      parentId: w.parentId,
      code: w.code,
      itemType: w.itemType,
      description: w.description,
      unit: w.unit?.code ?? null,
      quantity: w.quantity.toNumber(),
      sortOrder: w.sortOrder,
      apu: w.apu
        ? {
            dailyOutput: w.apu.dailyOutput.toNumber(),
            equipmentDailyOutput: n(w.apu.equipmentDailyOutput),
            dailyHours: n(w.apu.dailyHours),
            templateId: w.apu.templateId,
            lines: w.apu.details.map((d) => ({
              id: d.id,
              resourceId: d.resourceId,
              resourceCode: d.resource.code,
              resourceName: d.resource.name,
              unit: d.resource.unit.code,
              category: d.category,
              quantityMode: d.quantityMode,
              crew: n(d.crew),
              quantity: n(d.quantity),
              wastePct: d.wastePct.toNumber(),
              percent: n(d.percent),
              percentBase: d.percentBase,
              unitPrice: d.unitPrice.toNumber(),
            })),
          }
        : null,
      // El APU manda si hubiera ambos (la validación los hace excluyentes)
      directUnitPrice: w.apu ? null : n(w.directUnitPrice),
    })),
  };
  return initial;
}

/**
 * Cotización con su presupuesto (unidades, recursos de cada APU, GG) y la
 * entrada del motor armada desde ella. Base de los documentos (FCC).
 */
export async function loadBudgetSource(db: Db, quoteId: string) {
  const quote = await loadQuote(db, quoteId);
  const initial = toEditorData(quote);
  const input: QuoteCalcInput = {
    ...quoteCalendar(quote),
    ...quoteCalcParams(quote),
    wbs: initial.wbs,
    overheadItems: initial.overhead,
    markup: initial.markup,
    supervisionAllocation: initial.supervisionAllocation,
  };
  return { quote, initial, input };
}

/** Entrada del motor desde la base de datos (snapshots, exportaciones, explosión de insumos). */
export async function loadCalcInput(db: Db, quoteId: string): Promise<QuoteCalcInput> {
  return (await loadBudgetSource(db, quoteId)).input;
}

/** Props completas para <BudgetEditor/> (excepto las Server Actions). */
export async function loadBudgetEditorData(quoteId: string) {
  const [q, resources] = await Promise.all([
    loadQuote(prisma, quoteId),
    prisma.resource.findMany({
      where: { isActive: true },
      orderBy: [{ category: "asc" }, { code: "asc" }],
      select: {
        id: true, code: true, name: true, category: true, unitPrice: true, unit: { select: { code: true } },
        labor: { select: { cacheDailyCost: true } },
      },
    }),
  ]);
  const cal = quoteCalendar(q);
  return {
    quote: {
      id: q.id,
      code: q.code,
      revision: q.revision,
      title: q.title,
      clientName: q.client.businessName,
      status: q.status,
      isLocked: q.isLocked,
      currency: q.currency,
      calcMethod: q.calcMethod,
      executionDays: q.executionDays,
      exchangeRate: n(q.exchangeRate),
      dailyHours: q.dailyHours.toNumber(),
      startDate: day(q.startDate),
      endDate: day(q.endDate),
      weekendMask: cal.weekendMask,
      holidays: cal.holidays.map((h) => h.toISOString().slice(0, 10)),
      updatedAt: q.updatedAt.toISOString(),
    } satisfies BudgetEditorProps["quote"],
    initial: toEditorData(q),
    resources: resources.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      category: r.category,
      unit: r.unit.code,
      unitPrice: r.unitPrice.toNumber(),
      dailyCost: r.labor ? r.labor.cacheDailyCost.toNumber() : null,
    })),
  };
}
