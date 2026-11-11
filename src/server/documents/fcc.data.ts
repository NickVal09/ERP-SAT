import "server-only";
import type { Prisma } from "@prisma/client";
import type { prisma } from "@/server/db";
import { calculateQuote } from "@/lib/engine/apu-engine";
import { d } from "@/lib/engine/decimal";
import { DISCIPLINE_LABEL } from "@/lib/labels";
import { COMPANY_PROFILE_KEY, DEFAULT_COMPANY_PROFILE, companyProfileSchema, type CompanyProfile } from "@/lib/validation/documents";
import { loadBudgetSource } from "@/server/quotes/budget.queries";
import type { FccApu, FccData, FccOverheadLine, FccRow } from "./fcc-pdf";
import { loadLogoForPdf } from "./logo.service";

type Db = Prisma.TransactionClient | typeof prisma;

const minus = (a: number, b: number) => d(a).minus(d(b)).toNumber();

/** Datos de la empresa para la cabecera del FCC (valores por defecto si faltan). */
export async function loadCompanyProfile(db: Db): Promise<CompanyProfile> {
  const row = await db.companySetting.findUnique({ where: { key: COMPANY_PROFILE_KEY } });
  const parsed = companyProfileSchema.partial().safeParse(row?.value ?? {});
  return { ...DEFAULT_COMPANY_PROFILE, ...(parsed.success ? parsed.data : {}) };
}

/**
 * Arma el FCC con el motor (mismo cálculo que firman las aprobaciones): partidas
 * con precio ofertado, suministro (materiales) vs. servicio, GG y APU.
 */
export async function loadFccData(db: Db, quoteId: string): Promise<FccData> {
  const [{ quote, initial, input }, extra, company, logo] = await Promise.all([
    loadBudgetSource(db, quoteId),
    db.projectQuote.findUniqueOrThrow({
      where: { id: quoteId },
      select: {
        discipline: true,
        quoteDate: true,
        validityDays: true,
        executionDays: true,
        location: true,
        scope: true,
        paymentTerms: true,
        deliveryTerms: true,
        warrantyTerms: true,
        exclusions: true,
        notes: true,
        client: { select: { businessName: true, ruc: true, address: true } },
        contact: { select: { name: true, position: true } },
        owner: { select: { name: true, jobTitle: true } },
      },
    }),
    loadCompanyProfile(db),
    loadLogoForPdf(db),
  ]);
  const calc = calculateQuote(input);
  const wbs = new Map(initial.wbs.map((w) => [w.id, w]));

  const rows: FccRow[] = [];
  const apus: FccApu[] = [];
  for (const r of calc.rows) {
    const node = wbs.get(r.id);
    const isPartida = r.itemType === "PARTIDA" && r.childIds.length === 0;
    const supplyUnit = isPartida ? (r.apu?.byCategory.MATERIAL ?? 0) : 0;
    const supply = r.byCategory.MATERIAL;
    rows.push({
      id: r.id,
      code: r.code,
      description: r.description,
      itemType: isPartida ? "PARTIDA" : "TITULO",
      level: r.level,
      unit: isPartida ? (node?.unit ?? null) : null,
      quantity: r.quantity,
      unitPrice: r.unitCostWithSupervision,
      total: r.totalWithSupervision,
      supplyUnit,
      supply,
      serviceUnit: isPartida ? minus(r.unitCostWithSupervision, supplyUnit) : 0,
      service: minus(r.totalWithSupervision, supply),
    });

    if (isPartida && r.apu && node?.apu) {
      const src = new Map(node.apu.lines.map((l) => [l.id, l]));
      apus.push({
        code: r.code,
        description: r.description,
        unit: node.unit,
        quantity: r.quantity,
        dailyOutput: node.apu.dailyOutput,
        dailyHours: node.apu.dailyHours ?? quote.dailyHours.toNumber(),
        unitCost: r.unitCost,
        offeredUnitCost: r.unitCostWithSupervision,
        byCategory: r.apu.byCategory,
        lines: r.apu.lines.map((l) => {
          const s = src.get(l.id);
          return {
            category: l.category,
            code: s?.resourceCode ?? "",
            name: s?.resourceName ?? "",
            unit: s?.unit ?? "",
            mode: l.quantityMode,
            crew: l.quantityMode === "CUADRILLA" ? (s?.crew ?? null) : null,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            partial: l.partial,
          };
        }),
      });
    }
  }

  const items = new Map(quote.overheadItems.map((o) => [o.id, o]));
  const overheadLines: FccOverheadLine[] = calc.overhead.lines.map((l) => {
    const o = items.get(l.id);
    return {
      group: o?.group ?? "OTROS",
      description: l.description,
      basis: o?.basis ?? "GLOBAL",
      quantity: o?.quantity.toNumber() ?? 1,
      participation: o?.participation.toNumber() ?? 1,
      duration: l.duration,
      unitCost: o?.unitCost.toNumber() ?? 0,
      partial: l.partial,
      isSupervision: l.isSupervision,
    };
  });

  return {
    company,
    logo,
    quote: {
      code: quote.code,
      revision: quote.revision,
      title: quote.title,
      discipline: DISCIPLINE_LABEL[extra.discipline] ?? extra.discipline,
      currency: quote.currency,
      quoteDate: extra.quoteDate,
      validityDays: extra.validityDays,
      location: extra.location,
      startDate: quote.startDate,
      endDate: quote.endDate,
      workingDays: calc.workingDays,
      executionDays: extra.executionDays,
      client: { name: extra.client.businessName, ruc: extra.client.ruc, address: extra.client.address },
      contact: extra.contact ? { name: extra.contact.name, position: extra.contact.position } : null,
      owner: extra.owner ? { name: extra.owner.name, title: extra.owner.jobTitle } : null,
      terms: {
        scope: extra.scope,
        paymentTerms: extra.paymentTerms,
        deliveryTerms: extra.deliveryTerms,
        warrantyTerms: extra.warrantyTerms,
        exclusions: extra.exclusions,
        notes: extra.notes,
      },
    },
    rows,
    summary: calc.summary,
    applyIgv: initial.markup.applyIgv ?? true,
    overhead: {
      mode: initial.markup.ggMode,
      prorated: initial.supervisionAllocation === "PRORRATEO_PARTIDAS" && initial.markup.ggMode === "DESAGREGADO",
      supervision: calc.overhead.supervision,
      fixed: calc.overhead.fixed,
      variable: calc.overhead.variable,
      lines: overheadLines,
    },
    apus,
  };
}
