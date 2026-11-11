import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { priceResource, type Pricing, type PricingInput } from "@/lib/masters/pricing";
import type { ResourceInput } from "@/lib/validation/resources";
import { loadTiers, resourceUsage } from "./resources.data";
import { loadPricingContext } from "./pricing-context";

export type MasterResult = { ok: true; message: string; id?: string; changed?: number } | { ok: false; error: string };

const dec = (n: number) => new Prisma.Decimal(String(n));
const decOrNull = (n: number | null) => (n == null ? null : dec(n));

function pricingInput(input: ResourceInput): PricingInput {
  switch (input.category) {
    case "MANO_DE_OBRA":
      return { category: "MANO_DE_OBRA", labor: input.labor };
    case "EQUIPO_HERRAMIENTA":
      return { category: "EQUIPO_HERRAMIENTA", rateMode: input.equipment.rateMode, equipment: input.equipment, directCost: input.equipment.directCost };
    case "MATERIAL":
      return { category: "MATERIAL", listCost: input.material.listCost, marginOverride: input.material.marginOverride };
    case "SUBCONTRATO":
      return { category: "SUBCONTRATO", baseCost: input.subcontract.baseCost, marginFactor: input.subcontract.marginFactor };
  }
}

/** Cachés de la tarifa de mano de obra (general o REMYPE). */
export function laborCaches(pricing: Pricing) {
  const r = pricing.remype;
  const l = pricing.labor;
  return {
    cacheLegalHourlyWage: dec(r ? (r.salary + r.familyAllowance) / 30 / 8 : l!.legalHourlyWage),
    cacheMonthlyCost: dec(r ? r.monthlyCost : l!.monthlyCost),
    cacheHourlyCost: dec(pricing.baseCost),
    cacheDailyCost: dec(pricing.dailyCost ?? 0),
  };
}

/** Proveedor asociado al precio (si el origen es una cotización u orden de compra). */
function priceSupplier(input: ResourceInput): string | null {
  if (input.priceSource !== "COTIZACION_PROVEEDOR" && input.priceSource !== "ORDEN_COMPRA") return null;
  if (input.category === "MATERIAL") return input.material.suggestedSupplierId;
  if (input.category === "SUBCONTRATO") return input.subcontract.supplierId;
  return null;
}

/**
 * Crea o actualiza un recurso con su ficha. El costo base y el precio APU los
 * calcula el motor (nunca se aceptan del cliente); si cambian se registra en el
 * historial de precios. Las cotizaciones existentes no cambian (precio congelado).
 */
export async function saveResource(user: CurrentUser, input: ResourceInput): Promise<MasterResult> {
  try {
    return await prisma.$transaction(async (tx) => {
      const before = input.id
        ? await tx.resource.findUnique({ where: { id: input.id }, include: { labor: true, material: true, equipment: true, subcontract: true } })
        : null;
      if (input.id && !before) return { ok: false as const, error: "El recurso ya no existe." };
      if (!before && (await tx.resource.findUnique({ where: { code: input.code }, select: { id: true } }))) {
        return { ok: false as const, error: `El código ${input.code} ya existe; use otro.` };
      }
      if (before) {
        if (before.category !== input.category) return { ok: false as const, error: "La categoría de un recurso no se puede cambiar." };
        if (input.expectedUpdatedAt && before.updatedAt.toISOString() !== input.expectedUpdatedAt) {
          return { ok: false as const, error: "Otro usuario modificó este recurso mientras lo editaba. Recargue la página para ver sus cambios." };
        }
        if (before.unitId !== input.unitId && (await resourceUsage(tx, before.id)).inUse) {
          return { ok: false as const, error: "La unidad no se puede cambiar: el recurso ya se usa en APU, pedidos o inventario. Cree un recurso nuevo." };
        }
      }

      let pricing;
      try {
        pricing = priceResource(pricingInput(input), await loadTiers(tx, input.category), (await loadPricingContext(tx)).context);
      } catch (e) {
        if (e instanceof RangeError) return { ok: false as const, error: e.message };
        throw e;
      }
      const name = input.name;
      const base = {
        name,
        unitId: input.unitId,
        discipline: input.discipline,
        baseCost: dec(pricing.baseCost),
        unitPrice: dec(pricing.unitPrice),
      };
      const resource = before
        ? await tx.resource.update({ where: { id: before.id }, data: base })
        : await tx.resource.create({ data: { ...base, code: input.code, category: input.category } });

      // Ficha de la categoría (1:1)
      const resourceId = resource.id;
      switch (input.category) {
        case "MANO_DE_OBRA": {
          const l = input.labor;
          const data = {
            position: name,
            laborCategory: l.laborCategory,
            monthlySalary: dec(l.monthlySalary),
            familyAllowance: dec(l.familyAllowance),
            dailyHours: dec(l.dailyHours),
            weeklyHours: dec(l.weeklyHours),
            overtimeTier1Hours: dec(l.overtimeTier1Hours),
            overtimeTier1Factor: dec(l.overtimeTier1Factor),
            overtimeTier2Factor: dec(l.overtimeTier2Factor),
            gratificationRate: dec(l.gratificationRate),
            gratificationBonusRate: dec(l.gratificationBonusRate),
            ctsRate: dec(l.ctsRate),
            vacationRate: dec(l.vacationRate),
            essaludRate: dec(l.essaludRate),
            sctrHealthRate: dec(l.sctrHealthRate),
            sctrPensionRate: dec(l.sctrPensionRate),
            lifeInsuranceRate: dec(l.lifeInsuranceRate),
            otherChargesRate: dec(l.otherChargesRate),
            monthlyFixedAllowances: dec(l.monthlyFixedAllowances),
            regime: l.regime,
            eppMonthly: dec(l.eppMonthly),
            eppSpecialMonthly: dec(l.eppSpecialMonthly),
            covidMonthly: dec(l.covidMonthly),
            medicalExamMonthly: dec(l.medicalExamMonthly),
            validFrom: new Date(),
            ...laborCaches(pricing),
          };
          await tx.laborRate.upsert({ where: { resourceId }, create: { resourceId, ...data }, update: data });
          break;
        }
        case "EQUIPO_HERRAMIENTA": {
          const q = input.equipment;
          const data = {
            ownership: q.ownership,
            rateMode: q.rateMode,
            capacity: q.capacity,
            brand: q.brand,
            model: q.model,
            acquisitionValue: dec(q.acquisitionValue),
            residualValuePct: dec(q.residualValuePct),
            usefulLifeYears: dec(q.usefulLifeYears),
            annualHours: dec(q.annualHours),
            interestRate: dec(q.interestRate),
            insuranceRate: dec(q.insuranceRate),
            maintenanceFactor: dec(q.maintenanceFactor),
            fuelGalPerHour: dec(q.fuelGalPerHour),
            fuelPricePerGal: dec(q.fuelPricePerGal),
            lubricantFactor: dec(q.lubricantFactor),
            wearCostPerHour: dec(q.wearCostPerHour),
            rentalRatePerHour: decOrNull(q.rentalRatePerHour),
            cacheHourlyRate: dec(pricing.baseCost),
          };
          await tx.equipment.upsert({ where: { resourceId }, create: { resourceId, ...data }, update: data });
          break;
        }
        case "MATERIAL": {
          const m = input.material;
          const data = {
            sku: m.sku,
            brand: m.brand,
            model: m.model,
            specification: m.specification,
            minStock: dec(m.minStock),
            leadTimeDays: m.leadTimeDays,
            suggestedSupplierId: m.suggestedSupplierId,
            marginFactorOverride: decOrNull(m.marginOverride),
          };
          await tx.material.upsert({ where: { resourceId }, create: { resourceId, ...data }, update: data });
          break;
        }
        case "SUBCONTRATO": {
          const s = input.subcontract;
          const data = { scope: s.scope, supplierId: s.supplierId, baseCost: dec(pricing.baseCost), marginFactor: dec(s.marginFactor) };
          await tx.subcontract.upsert({ where: { resourceId }, create: { resourceId, ...data }, update: data });
          break;
        }
      }

      const priceChanged = !before || !before.baseCost.equals(resource.baseCost) || !before.unitPrice.equals(resource.unitPrice);
      if (priceChanged) {
        await tx.resourcePriceHistory.create({
          data: {
            resourceId,
            baseCost: resource.baseCost,
            unitPrice: resource.unitPrice,
            currency: resource.currency,
            source: input.priceSource,
            supplierId: priceSupplier(input),
            reference: input.priceReference,
            validFrom: new Date(),
          },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: before ? "UPDATE" : "CREATE",
          entity: "Resource",
          entityId: resourceId,
          before: before
            ? { code: before.code, name: before.name, unitId: before.unitId, baseCost: before.baseCost.toNumber(), unitPrice: before.unitPrice.toNumber() }
            : undefined,
          after: {
            code: resource.code,
            name: resource.name,
            unitId: resource.unitId,
            baseCost: pricing.baseCost,
            unitPrice: pricing.unitPrice,
            factor: pricing.factor,
            priceSource: priceChanged ? input.priceSource : null,
          },
        },
      });

      const what = before ? "guardado" : "creado";
      return {
        ok: true as const,
        id: resourceId,
        message: priceChanged && before ? `${resource.code} ${what}; precio APU actualizado y registrado en el historial.` : `${resource.code} ${what}.`,
      };
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { ok: false, error: `El código ${input.code} ya existe; use otro.` };
    }
    throw e;
  }
}

/** Activa o desactiva: un recurso inactivo no aparece al armar APU; lo ya cotizado no cambia. */
export async function setResourceActive(user: CurrentUser, resourceId: string, active: boolean): Promise<MasterResult> {
  return prisma.$transaction(async (tx) => {
    const r = await tx.resource.findUnique({ where: { id: resourceId }, select: { code: true, isActive: true } });
    if (!r) return { ok: false as const, error: "El recurso ya no existe." };
    if (r.isActive === active) return { ok: true as const, message: `${r.code} ya estaba ${active ? "activo" : "inactivo"}.` };
    await tx.resource.update({ where: { id: resourceId }, data: { isActive: active } });
    await tx.auditLog.create({
      data: { userId: user.id, action: "UPDATE", entity: "Resource", entityId: resourceId, before: { isActive: r.isActive }, after: { isActive: active } },
    });
    return {
      ok: true as const,
      message: active ? `${r.code} activado: vuelve a aparecer al armar APU.` : `${r.code} desactivado: ya no aparece al armar APU; las cotizaciones que lo usan no cambian.`,
    };
  });
}
