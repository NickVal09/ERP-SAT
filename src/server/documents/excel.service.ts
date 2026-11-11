import "server-only";
import { prisma } from "@/server/db";
import {
  calculateQuote,
  computeRequirement,
  explodeResources,
  policyForMethod,
  RESOURCE_CATEGORIES,
  type QuoteCalcResult,
  type ResourceCategory,
} from "@/lib/engine/apu-engine";
import { buildBudgetXlsx, budgetXlsxFileName, type BudgetXlsxData, type XlsxRequirement } from "@/lib/export/excel-generator";
import { buildSatWorkbook } from "@/lib/export/sat-workbook";
import { satWorkbookData, type SatResourceInfo } from "@/lib/export/sat-workbook-data";
import { DISCIPLINE_LABEL, LABOR_CATEGORY_LABEL, OVERHEAD_GROUP_LABEL, OWNERSHIP_LABEL, STATUS_LABEL } from "@/lib/labels";
import { remypeCost } from "@/lib/masters/pricing";
import { stockPositions } from "@/server/logistics/supply-plan";
import { laborInput } from "@/server/masters/margins.service";
import { loadPricingContext } from "@/server/masters/pricing-context";
import { loadBudgetSource } from "@/server/quotes/budget.queries";
import { requirementNumber } from "@/server/quotes/requirement.queries";
import { loadCompanyProfile } from "./fcc.data";
import { docxLogo } from "./word.service";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const SYMBOL = { PEN: "S/", USD: "US$" } as const;

type BudgetSource = Awaited<ReturnType<typeof loadBudgetSource>>;

function loadQuoteExtra(quoteId: string) {
  return prisma.projectQuote.findUniqueOrThrow({
    where: { id: quoteId },
    select: {
      discipline: true,
      validityDays: true,
      scope: true,
      paymentTerms: true,
      deliveryTerms: true,
      warrantyTerms: true,
      exclusions: true,
      notes: true,
      client: { select: { businessName: true, ruc: true } },
      contact: { select: { name: true, position: true } },
      owner: { select: { name: true, jobTitle: true } },
    },
  });
}
type QuoteExtra = Awaited<ReturnType<typeof loadQuoteExtra>>;
type Company = Awaited<ReturnType<typeof loadCompanyProfile>>;
type Logo = Awaited<ReturnType<typeof docxLogo>>;

const companyInfo = (c: Company) => ({ legalName: c.legalName, ruc: c.ruc, address: c.address, phone: c.phone, email: c.email, website: c.website });
const logoInfo = (logo: Logo) => (logo ? { data: logo.data, extension: logo.type === "jpg" ? ("jpeg" as const) : ("png" as const), width: logo.width, height: logo.height } : null);
const quoteTerms = (extra: QuoteExtra) => ({
  scope: extra.scope,
  paymentTerms: extra.paymentTerms,
  deliveryTerms: extra.deliveryTerms,
  warrantyTerms: extra.warrantyTerms,
  exclusions: extra.exclusions,
  notes: extra.notes,
});

/**
 * Presupuesto completo en Excel con el formato corporativo: mismo cálculo que el
 * editor y el FCC (el motor recalcula todo desde la base de datos; no se confía
 * en caches). Deja constancia de la exportación en la bitácora.
 *
 * Método SAT_APU → libro maestro SAT de 10 hojas con fórmulas nativas (réplica
 * de APU.xlsx). Método S10 (revisiones anteriores) → formato S10 de siempre.
 */
export async function renderBudgetXlsx(quoteId: string, opts: { userId?: string } = {}) {
  const source = await loadBudgetSource(prisma, quoteId);
  const calc = calculateQuote(source.input);
  const [company, logo, extra] = await Promise.all([loadCompanyProfile(prisma), docxLogo(), loadQuoteExtra(quoteId)]);
  const { quote } = source;
  let bytes: Buffer;
  let layout: string;
  let failedChecks = 0;
  if (quote.calcMethod === "SAT_APU") {
    const sat = await renderSatWorkbook(quoteId, source, calc, company, logo, extra);
    bytes = sat.bytes;
    failedChecks = sat.checks.filter((c) => !c.ok).length;
    layout = "SAT_APU";
    if (failedChecks) {
      console.warn(`[excel] ${quote.code} Rev ${quote.revision}: ${failedChecks} control(es) del libro no coinciden con el motor`, sat.checks.filter((c) => !c.ok).slice(0, 10));
    }
  } else {
    bytes = await renderS10Workbook(source, calc, company, logo, extra);
    layout = "S10";
  }
  if (opts.userId) {
    await prisma.auditLog.create({
      data: { userId: opts.userId, action: "EXPORT", entity: "ProjectQuote", entityId: quoteId, after: { format: "xlsx", layout, total: calc.summary.total, failedChecks } },
    });
  }
  return { bytes, fileName: budgetXlsxFileName(quote.code, quote.revision) };
}

/** Libro maestro SAT (10 hojas): Cotización, Requerimiento, Personal, …, Listas. */
async function renderSatWorkbook(quoteId: string, source: BudgetSource, calc: QuoteCalcResult, company: Company, logo: Logo, extra: QuoteExtra) {
  const { quote, initial, input } = source;
  const requirement = computeRequirement(input, calc);
  const lines = initial.wbs.flatMap((w) => w.apu?.lines ?? []);
  const ids = [...new Set([...lines.map((l) => l.resourceId), ...initial.overhead.flatMap((o) => (o.resourceId ? [o.resourceId] : []))])];
  const materialIds = requirement.materials.map((m) => m.resourceId);
  const [resources, pricing, stock, ggUnits] = await Promise.all([
    prisma.resource.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        code: true,
        name: true,
        discipline: true,
        baseCost: true,
        unitPrice: true,
        unit: { select: { code: true } },
        labor: true,
        material: { select: { brand: true, model: true, marginFactorOverride: true } },
        equipment: { select: { ownership: true } },
        subcontract: { select: { supplier: { select: { businessName: true } } } },
      },
    }),
    loadPricingContext(prisma),
    stockPositions(prisma, quoteId, materialIds),
    prisma.overheadItem.findMany({ where: { quoteId }, select: { id: true, unit: { select: { code: true } } } }),
  ]);

  const { materialMargin, remype } = pricing;
  const info = new Map<string, SatResourceInfo>();
  for (const r of resources) {
    const base: SatResourceInfo = {
      code: r.code,
      name: r.name,
      unit: r.unit.code,
      discipline: DISCIPLINE_LABEL[r.discipline] ?? r.discipline,
      unitPrice: r.unitPrice.toNumber(),
    };
    if (r.labor) {
      const l = r.labor;
      const mype = l.regime === "MYPE";
      const c = mype ? remypeCost(laborInput(l), remype) : null;
      base.person = {
        category: LABOR_CATEGORY_LABEL[l.laborCategory] ?? l.position,
        regime: mype ? "MYPE" : "REGIMEN_GENERAL",
        monthlySalary: l.monthlySalary.toNumber(),
        familyAllowance: c ? c.familyAllowance : l.familyAllowance.toNumber(),
        dailyHours: l.dailyHours.toNumber(),
        overtimeTier1Hours: l.overtimeTier1Hours.toNumber(),
        overtimeTier1Factor: l.overtimeTier1Factor.toNumber(),
        overtimeTier2Factor: l.overtimeTier2Factor.toNumber(),
        gratificationBonusRate: l.gratificationBonusRate.toNumber(),
        essaludRate: l.essaludRate.toNumber(),
        sctrPensionRate: l.sctrPensionRate.toNumber(),
        sctrHealthRate: l.sctrHealthRate.toNumber(),
        lifeInsuranceRate: l.lifeInsuranceRate.toNumber(),
        senatiRate: l.otherChargesRate.toNumber(),
        eppMonthly: l.eppMonthly.toNumber(),
        eppSpecialMonthly: l.eppSpecialMonthly.toNumber(),
        covidMonthly: l.covidMonthly.toNumber(),
        medicalExamMonthly: l.medicalExamMonthly.toNumber(),
        monthlyCost: c ? c.monthlyCost : l.cacheMonthlyCost.toNumber(),
        hourlyCost: c ? c.hourlyCost : l.cacheHourlyCost.toNumber(),
        dailyCost: c ? c.dailyCost : l.cacheDailyCost.toNumber(),
      };
    }
    if (r.material) {
      const baseCost = r.baseCost.toNumber();
      const override = r.material.marginFactorOverride;
      const general = materialMargin.mode === "FACTOR_UNICO" && override == null;
      const factor = override != null ? override.toNumber() : general ? materialMargin.factor : baseCost > 0 ? r.unitPrice.toNumber() / baseCost : 1;
      base.material = { brand: r.material.brand, model: r.material.model, category: null, baseCost, factor, general };
    }
    if (r.equipment) base.equipmentType = OWNERSHIP_LABEL[r.equipment.ownership] ?? r.equipment.ownership;
    if (r.subcontract) base.supplier = r.subcontract.supplier?.businessName ?? null;
    info.set(r.id, base);
  }

  const unitById = new Map(ggUnits.map((g) => [g.id, g.unit?.code ?? "und"] as const));
  const data = satWorkbookData({
    company: companyInfo(company),
    logo: logoInfo(logo),
    quote: {
      code: quote.code,
      revision: quote.revision,
      title: quote.title,
      clientName: extra.client.businessName,
      clientRuc: extra.client.ruc,
      contact: extra.contact ? [extra.contact.name, extra.contact.position].filter(Boolean).join(" — ") : null,
      location: quote.location,
      quoteDate: iso(quote.quoteDate),
      validityDays: extra.validityDays,
      startDate: quote.startDate ? iso(quote.startDate) : null,
      owner: extra.owner ? { name: extra.owner.name, title: extra.owner.jobTitle } : null,
      terms: quoteTerms(extra),
    },
    params: { materialMode: materialMargin.mode, materialFactor: materialMargin.factor, remype: { ...remype, rmv: Number(remype.rmv), familyAllowancePct: Number(remype.familyAllowancePct), ctsFactor: Number(remype.ctsFactor), gratificationFactor: Number(remype.gratificationFactor), holidayDaysPerYear: Number(remype.holidayDaysPerYear), vacationDaysPerYear: Number(remype.vacationDaysPerYear), ordinaryHours: Number(remype.ordinaryHours) } },
    nodes: initial.wbs.map((w) => ({ ...w, apu: w.apu ? { ...w.apu, lines: w.apu.lines.map((l) => ({ ...l, percentBase: l.percentBase ?? null })) } : null })),
    overhead: initial.overhead.map((o) => ({
      ...o,
      group: o.group ?? "OTROS",
      groupLabel: OVERHEAD_GROUP_LABEL[o.group ?? "OTROS"] ?? o.group ?? "Otros",
      unit: unitById.get(o.id) ?? "und",
      resourceId: o.resourceId ?? null,
    })),
    input,
    calc,
    requirement,
    resources: info,
    stock: new Map([...stock].map(([id, p]) => [id, Number(p.available)] as const)),
    requirementNumber: requirementNumber(quote),
  });
  return buildSatWorkbook(data);
}

/** Formato S10 (revisiones calculadas con el método S10). */
async function renderS10Workbook(source: BudgetSource, calc: QuoteCalcResult, company: Company, logo: Logo, extra: QuoteExtra) {
  const { quote, initial, input } = source;
  const explosion = explodeResources(input.wbs, { quoteDailyHours: input.dailyHours, policy: policyForMethod(input.method) });
  const [resources] = await Promise.all([
    prisma.resource.findMany({
      where: { id: { in: explosion.lines.map((l) => l.resourceId) } },
      select: {
        id: true,
        code: true,
        name: true,
        unit: { select: { code: true } },
        labor: { select: { laborCategory: true } },
        equipment: { select: { ownership: true } },
      },
    }),
  ]);

  const nodeById = new Map(initial.wbs.map((n) => [n.id, n]));
  const quoteHours = quote.dailyHours.toNumber();
  // Materiales: cantidad neta (sin desperdicio) = Σ metrado × cantidad base de cada APU
  const netByResource = new Map<string, number>();
  const rows: BudgetXlsxData["rows"] = calc.rows.map((row) => {
    const src = nodeById.get(row.id)!;
    const srcLines = new Map((src.apu?.lines ?? []).map((l) => [l.id, l]));
    const isLeaf = row.childIds.length === 0;
    const apu =
      isLeaf && row.apu && src.apu
        ? {
            dailyOutput: src.apu.dailyOutput,
            dailyHours: src.apu.dailyHours ?? quoteHours,
            unitCost: row.apu.unitCost,
            byCategory: row.apu.byCategory,
            lines: row.apu.lines.map((l) => {
              const s = srcLines.get(l.id)!;
              if (l.category === "MATERIAL" && l.quantityMode === "CANTIDAD_FIJA" && row.quantity > 0) {
                netByResource.set(l.resourceId, (netByResource.get(l.resourceId) ?? 0) + row.quantity * (s.quantity ?? 0));
              }
              return {
                code: s.resourceCode,
                name: s.resourceName,
                unit: s.unit,
                category: l.category,
                quantityMode: l.quantityMode,
                crew: s.crew,
                baseQuantity: s.quantity,
                wastePct: s.wastePct,
                percent: s.percent,
                percentBase: s.percentBase ?? null,
                quantity: l.quantity,
                unitPrice: l.unitPrice,
                partial: l.partial,
              };
            }),
          }
        : null;
    return {
      id: row.id,
      childIds: row.childIds,
      code: row.code,
      description: row.description,
      itemType: row.itemType,
      level: row.level,
      unit: src.unit,
      quantity: row.quantity,
      unitCost: row.unitCost,
      total: row.total,
      byCategory: row.byCategory,
      directPrice: isLeaf && row.itemType === "PARTIDA" && !row.apu && src.directUnitPrice != null,
      apu,
    };
  });

  const ohById = new Map(initial.overhead.map((o) => [o.id, o]));
  const groupById = new Map(quote.overheadItems.map((o) => [o.id, o.group]));
  const overhead = calc.overhead.lines.map((l) => {
    const o = ohById.get(l.id)!;
    const group = groupById.get(l.id) ?? "OTROS";
    return {
      group: OVERHEAD_GROUP_LABEL[group] ?? group,
      description: l.description,
      nature: l.nature,
      basis: o.basis,
      quantity: o.quantity,
      participation: o.participation,
      duration: l.duration,
      unitCost: o.unitCost,
      partial: l.partial,
      isSupervision: l.isSupervision,
    };
  });

  const resById = new Map(resources.map((r) => [r.id, r]));
  const requirements = Object.fromEntries(RESOURCE_CATEGORIES.map((c) => [c, [] as XlsxRequirement[]])) as Record<ResourceCategory, XlsxRequirement[]>;
  for (const l of explosion.lines) {
    const r = resById.get(l.resourceId);
    const group =
      l.category === "MANO_DE_OBRA"
        ? r?.labor
          ? (LABOR_CATEGORY_LABEL[r.labor.laborCategory] ?? r.labor.laborCategory)
          : null
        : l.category === "EQUIPO_HERRAMIENTA" && r?.equipment
          ? (OWNERSHIP_LABEL[r.equipment.ownership] ?? r.equipment.ownership)
          : null;
    requirements[l.category].push({
      code: r?.code ?? "?",
      name: l.isPercentage ? `${r?.name ?? "Recurso"} (monto, % de la base)` : (r?.name ?? "Recurso eliminado"),
      unit: l.isPercentage ? SYMBOL[quote.currency] : (r?.unit.code ?? ""),
      quantity: l.totalQuantity,
      unitPrice: l.unitPrice,
      total: l.totalCost,
      sources: [...new Set(l.sources.map((s) => s.code))].join(", "),
      group: l.isPercentage ? "Monto porcentual" : group,
      netQuantity: l.category === "MATERIAL" && !l.isPercentage ? (netByResource.get(l.resourceId) ?? l.totalQuantity) : null,
    });
  }

  const data: BudgetXlsxData = {
    company: {
      legalName: company.legalName,
      ruc: company.ruc,
      address: company.address,
      phone: company.phone,
      email: company.email,
      website: company.website,
      area: company.area,
      signatoryName: company.signatoryName,
      signatoryTitle: company.signatoryTitle,
    },
    logo: logoInfo(logo),
    quote: {
      code: quote.code,
      revision: quote.revision,
      title: quote.title,
      status: STATUS_LABEL[quote.status],
      clientName: extra.client.businessName,
      clientRuc: extra.client.ruc,
      contact: extra.contact ? [extra.contact.name, extra.contact.position].filter(Boolean).join(" — ") : null,
      location: quote.location,
      discipline: DISCIPLINE_LABEL[extra.discipline] ?? extra.discipline,
      currency: quote.currency,
      quoteDate: iso(quote.quoteDate),
      validityDays: extra.validityDays,
      executionDays: quote.executionDays,
      workingDays: calc.workingDays,
      dailyHours: quoteHours,
      startDate: quote.startDate ? iso(quote.startDate) : null,
      endDate: quote.endDate ? iso(quote.endDate) : null,
      owner: extra.owner ? { name: extra.owner.name, title: extra.owner.jobTitle } : null,
      terms: quoteTerms(extra),
    },
    rows,
    markup: initial.markup,
    prorate: initial.supervisionAllocation === "PRORRATEO_PARTIDAS" && initial.markup.ggMode === "DESAGREGADO",
    overhead,
    summary: calc.summary,
    requirements,
  };

  return buildBudgetXlsx(data);
}
