import "server-only";
import { Prisma, type LaborRate } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { d, roundTo } from "@/lib/engine/decimal";
import type { RemypeParams } from "@/lib/engine/labor-remype";
import { RESOURCE_CATEGORIES, type ResourceCategory } from "@/lib/engine/types";
import {
  MATERIAL_MARGIN_KEY,
  matchTier,
  priceResource,
  REMYPE_SETTING_KEY,
  validateTiers,
  type LaborPricingInput,
  type MaterialMarginSetting,
  type Pricing,
  type PricingContext,
  type TierInput,
} from "@/lib/masters/pricing";
import { loadTiers, type Db } from "./resources.data";
import { laborCaches, type MasterResult } from "./resources.service";
import { loadPricingContext } from "./pricing-context";

const dec = (n: number) => new Prisma.Decimal(String(n));

/**
 * Recursos cuyo precio sale de los tramos: todos los de la categoría salvo los
 * materiales con factor propio y los subcontratos (que siempre usan el suyo).
 */
function tierPricedWhere(category: ResourceCategory): Prisma.ResourceWhereInput {
  if (category === "SUBCONTRATO") return { id: { in: [] } };
  if (category === "MATERIAL") return { category, OR: [{ material: { is: null } }, { material: { is: { marginFactorOverride: null } } }] };
  return { category };
}

type PricedRow = { id: string; baseCost: Prisma.Decimal; unitPrice: Prisma.Decimal; currency: "PEN" | "USD" };

/** Guarda el nuevo costo/precio si cambió y lo deja en el historial de precios. */
async function applyPrice(db: Db, r: PricedRow, baseCost: number, unitPrice: number, reference: string) {
  const base = dec(baseCost);
  const price = dec(unitPrice);
  if (base.equals(r.baseCost) && price.equals(r.unitPrice)) return false;
  await db.resource.update({ where: { id: r.id }, data: { baseCost: base, unitPrice: price } });
  await db.resourcePriceHistory.create({
    data: { resourceId: r.id, baseCost: base, unitPrice: price, currency: r.currency, source: "LISTA", reference, validFrom: new Date() },
  });
  return true;
}

/**
 * Recalcula unitPrice = costo base × factor (tramo o, en materiales, el factor
 * general de la empresa); devuelve cuántos precios cambiaron.
 */
async function repriceCategory(db: Db, category: ResourceCategory, tiers: TierInput[], ctx: PricingContext, reference: string) {
  const resources = await db.resource.findMany({ where: tierPricedWhere(category), select: { id: true, baseCost: true, unitPrice: true, currency: true } });
  let changed = 0;
  for (const r of resources) {
    let baseCost = r.baseCost.toNumber();
    let unitPrice: number;
    if (category === "MATERIAL") {
      const p = priceResource({ category: "MATERIAL", listCost: baseCost, marginOverride: null }, tiers, ctx);
      baseCost = p.baseCost;
      unitPrice = p.unitPrice;
    } else {
      const factor = matchTier(baseCost, tiers)?.factor ?? 1;
      unitPrice = roundTo(d(r.baseCost.toString()).mul(d(factor)), 10).toNumber();
    }
    if (await applyPrice(db, r, baseCost, unitPrice, reference)) changed++;
  }
  return changed;
}

/** Ficha de planilla guardada → entrada del motor de precios. */
export function laborInput(l: LaborRate): LaborPricingInput {
  const n = (x: Prisma.Decimal) => x.toNumber();
  return {
    regime: l.regime === "MYPE" ? "MYPE" : "REGIMEN_GENERAL",
    monthlySalary: n(l.monthlySalary),
    familyAllowance: n(l.familyAllowance),
    dailyHours: n(l.dailyHours),
    weeklyHours: n(l.weeklyHours),
    gratificationRate: n(l.gratificationRate),
    gratificationBonusRate: n(l.gratificationBonusRate),
    ctsRate: n(l.ctsRate),
    vacationRate: n(l.vacationRate),
    essaludRate: n(l.essaludRate),
    sctrHealthRate: n(l.sctrHealthRate),
    sctrPensionRate: n(l.sctrPensionRate),
    lifeInsuranceRate: n(l.lifeInsuranceRate),
    otherChargesRate: n(l.otherChargesRate),
    monthlyFixedAllowances: n(l.monthlyFixedAllowances),
    overtimeTier1Hours: n(l.overtimeTier1Hours),
    overtimeTier1Factor: n(l.overtimeTier1Factor),
    overtimeTier2Factor: n(l.overtimeTier2Factor),
    eppMonthly: n(l.eppMonthly),
    eppSpecialMonthly: n(l.eppSpecialMonthly),
    covidMonthly: n(l.covidMonthly),
    medicalExamMonthly: n(l.medicalExamMonthly),
  };
}

/**
 * Recalcula la planilla REMYPE (Personal de APU.xlsx) con los parámetros
 * vigentes. Quien percibe asignación familiar la actualiza al % de la RMV.
 */
async function repriceMypeLabor(db: Db, ctx: PricingContext, reference: string) {
  const tiers = await loadTiers(db, "MANO_DE_OBRA");
  const rows = await db.laborRate.findMany({
    where: { regime: "MYPE" },
    include: { resource: { select: { id: true, baseCost: true, unitPrice: true, currency: true } } },
  });
  const remype = ctx.remype!;
  const familyAllowance = roundTo(d(remype.rmv).mul(d(remype.familyAllowancePct)), 2).toNumber();
  let changed = 0;
  let belowRmv = 0;
  for (const row of rows) {
    const input = laborInput(row);
    if (Number(input.familyAllowance) > 0) input.familyAllowance = familyAllowance;
    if (Number(input.monthlySalary) < Number(remype.rmv)) belowRmv++;
    const pricing: Pricing = priceResource({ category: "MANO_DE_OBRA", labor: input }, tiers, ctx);
    await db.laborRate.update({
      where: { id: row.id },
      data: { familyAllowance: dec(Number(input.familyAllowance)), ...laborCaches(pricing) },
    });
    if (await applyPrice(db, row.resource, pricing.baseCost, pricing.unitPrice, reference)) changed++;
  }
  return { changed, total: rows.length, belowRmv };
}

export async function loadMarginsData() {
  const [tiers, priced, pricing, mypeLabor, generalMaterials] = await Promise.all([
    Promise.all(RESOURCE_CATEGORIES.map(async (c) => [c, await loadTiers(prisma, c)] as const)),
    Promise.all(RESOURCE_CATEGORIES.map(async (c) => [c, await prisma.resource.count({ where: { ...tierPricedWhere(c), isActive: true } })] as const)),
    loadPricingContext(prisma),
    prisma.laborRate.count({ where: { regime: "MYPE", resource: { isActive: true } } }),
    prisma.resource.count({ where: { ...tierPricedWhere("MATERIAL"), isActive: true } }),
  ]);
  return {
    tiers: Object.fromEntries(tiers) as Record<ResourceCategory, TierInput[]>,
    tierPriced: Object.fromEntries(priced) as Record<ResourceCategory, number>,
    materialMargin: pricing.materialMargin,
    remype: pricing.remype,
    mypeLabor,
    generalMaterials,
  };
}

const repricedText = (n: number) => (n === 0 ? "ningún precio APU cambió" : n === 1 ? "1 precio APU se actualizó" : `${n} precios APU se actualizaron`);

/** Reemplaza los tramos de una categoría y actualiza los precios APU afectados (una sola transacción). */
export async function saveMarginTiers(user: CurrentUser, category: ResourceCategory, input: TierInput[]): Promise<MasterResult> {
  if (category === "SUBCONTRATO") return { ok: false, error: "Los subcontratos usan su propio factor; se define en cada ficha." };
  const valid = validateTiers(input);
  if (!valid.ok) return valid;
  return prisma.$transaction(
    async (tx) => {
      const before = await loadTiers(tx, category);
      if (JSON.stringify(before) === JSON.stringify(valid.tiers)) return { ok: true as const, message: "Sin cambios que guardar.", changed: 0 };
      await tx.marginTier.deleteMany({ where: { category } });
      if (valid.tiers.length) {
        await tx.marginTier.createMany({
          data: valid.tiers.map((t) => ({ category, minCost: dec(t.minCost), maxCost: t.maxCost == null ? null : dec(t.maxCost), factor: dec(t.factor) })),
        });
      }
      const { context } = await loadPricingContext(tx);
      const changed = await repriceCategory(tx, category, valid.tiers, context, "Cambio de márgenes por tramo");
      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: "UPDATE",
          entity: "MarginTier",
          entityId: category,
          before: before as unknown as Prisma.InputJsonValue,
          after: { tiers: valid.tiers, repriced: changed } as unknown as Prisma.InputJsonValue,
        },
      });
      const unused = category === "MATERIAL" && context.materialFactor != null;
      return {
        ok: true as const,
        changed,
        message: unused
          ? "Tramos guardados. Los materiales usan el factor único, así que los tramos solo aplican si cambia el modo a «Por tramos»."
          : `Márgenes guardados; ${repricedText(changed)} (las cotizaciones existentes no cambian).`,
      };
    },
    { timeout: 30_000 },
  );
}

/** Margen de materiales (Materiales!B7 de APU.xlsx): factor único o por tramos; reprecia la lista. */
export async function saveMaterialMargin(user: CurrentUser, input: MaterialMarginSetting): Promise<MasterResult> {
  return prisma.$transaction(
    async (tx) => {
      const { materialMargin: before } = await loadPricingContext(tx);
      if (before.mode === input.mode && before.factor === input.factor) return { ok: true as const, message: "Sin cambios que guardar.", changed: 0 };
      const value = { mode: input.mode, factor: input.factor } as unknown as Prisma.InputJsonValue;
      await tx.companySetting.upsert({ where: { key: MATERIAL_MARGIN_KEY }, create: { key: MATERIAL_MARGIN_KEY, value }, update: { value } });
      const { context } = await loadPricingContext(tx);
      const reference = input.mode === "FACTOR_UNICO" ? `Factor de materiales ${input.factor}` : "Materiales por tramos";
      const changed = await repriceCategory(tx, "MATERIAL", await loadTiers(tx, "MATERIAL"), context, reference);
      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: "UPDATE",
          entity: "CompanySetting",
          entityId: MATERIAL_MARGIN_KEY,
          before: before as unknown as Prisma.InputJsonValue,
          after: { ...input, repriced: changed } as unknown as Prisma.InputJsonValue,
        },
      });
      return { ok: true as const, changed, message: `Margen de materiales guardado; ${repricedText(changed)} (las cotizaciones existentes no cambian).` };
    },
    { timeout: 60_000 },
  );
}

/** Parámetros REMYPE de la empresa (RMV, AF, CTS, gratificación, feriados…); recalcula la planilla MYPE. */
export async function saveRemypeParams(user: CurrentUser, input: RemypeParams): Promise<MasterResult> {
  return prisma.$transaction(
    async (tx) => {
      const { remype: before } = await loadPricingContext(tx);
      if (JSON.stringify(before) === JSON.stringify(input)) return { ok: true as const, message: "Sin cambios que guardar.", changed: 0 };
      const value = input as unknown as Prisma.InputJsonValue;
      await tx.companySetting.upsert({ where: { key: REMYPE_SETTING_KEY }, create: { key: REMYPE_SETTING_KEY, value }, update: { value } });
      const { context } = await loadPricingContext(tx);
      const res = await repriceMypeLabor(tx, context, `Parámetros REMYPE (RMV S/ ${input.rmv})`);
      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: "UPDATE",
          entity: "CompanySetting",
          entityId: REMYPE_SETTING_KEY,
          before: before as unknown as Prisma.InputJsonValue,
          after: { ...input, repriced: res.changed } as unknown as Prisma.InputJsonValue,
        },
      });
      const warn =
        res.belowRmv > 0
          ? ` Atención: ${res.belowRmv === 1 ? "1 trabajador tiene" : `${res.belowRmv} trabajadores tienen`} sueldo menor a la RMV.`
          : "";
      return {
        ok: true as const,
        changed: res.changed,
        message: `Parámetros REMYPE guardados; ${res.total} ${res.total === 1 ? "puesto MYPE recalculado" : "puestos MYPE recalculados"}, ${repricedText(res.changed)}.${warn}`,
      };
    },
    { timeout: 60_000 },
  );
}
