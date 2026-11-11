import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import { hasPermission, type CurrentUser } from "@/server/auth/rbac";
import { LABOR_DEFAULTS } from "@/lib/engine/labor";
import type { ResourceCategory } from "@/lib/engine/types";
import { loadTiers, nextResourceCode, resourceUsage, type Db } from "./resources.data";
import { loadPricingContext } from "./pricing-context";
import { REMYPE_RATE_DEFAULTS, type RemypeParams } from "@/lib/engine/labor-remype";
import type { EquipmentDetail, LaborDetail, MaterialDetail, SubcontractDetail } from "@/lib/validation/resources";

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const num = (v: Prisma.Decimal | null | undefined) => (v == null ? null : v.toNumber());

export const RESOURCE_STATUSES = ["activos", "inactivos", "todos"] as const;
export type ResourceStatusFilter = (typeof RESOURCE_STATUSES)[number];

export interface ResourceListFilters {
  q: string;
  category: ResourceCategory | null;
  status: ResourceStatusFilter;
}

const LIST_LIMIT = 300;

/** Catálogo con búsqueda sin tildes ni mayúsculas (código, nombre, marca, N° de parte). */
export async function listResources(filters: ResourceListFilters) {
  const rows = await prisma.resource.findMany({
    where: {
      ...(filters.category ? { category: filters.category } : {}),
      ...(filters.status === "activos" ? { isActive: true } : filters.status === "inactivos" ? { isActive: false } : {}),
    },
    orderBy: [{ category: "asc" }, { code: "asc" }],
    select: {
      id: true, code: true, name: true, category: true, baseCost: true, unitPrice: true, currency: true, isActive: true, updatedAt: true,
      unit: { select: { code: true } },
      labor: { select: { laborCategory: true } },
      material: { select: { brand: true, sku: true, marginFactorOverride: true } },
      equipment: { select: { ownership: true, rateMode: true } },
      _count: { select: { apuDetails: true } },
    },
  });
  const terms = fold(filters.q).split(/\s+/).filter(Boolean);
  const matching = terms.length
    ? rows.filter((r) => {
        const hay = fold([r.code, r.name, r.material?.brand, r.material?.sku].filter(Boolean).join(" "));
        return terms.every((t) => hay.includes(t));
      })
    : rows;
  return {
    total: matching.length,
    limit: LIST_LIMIT,
    rows: matching.slice(0, LIST_LIMIT).map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      category: r.category,
      unit: r.unit.code,
      baseCost: r.baseCost.toNumber(),
      unitPrice: r.unitPrice.toNumber(),
      currency: r.currency,
      isActive: r.isActive,
      updatedAt: r.updatedAt.toISOString(),
      apuUses: r._count.apuDetails,
      detail:
        r.labor?.laborCategory ??
        (r.equipment ? `${r.equipment.ownership}${r.equipment.rateMode === "CALCULADA" ? " · IMA" : ""}` : null) ??
        ([r.material?.brand, r.material?.sku].filter(Boolean).join(" ") || null),
    })),
  };
}

export async function categoryCounts() {
  const groups = await prisma.resource.groupBy({ by: ["category"], where: { isActive: true }, _count: { _all: true } });
  return Object.fromEntries(groups.map((g) => [g.category, g._count._all])) as Partial<Record<ResourceCategory, number>>;
}

// --- Ficha (crear / editar) ----------------------------------------------------------

const EQUIPMENT_DEFAULTS: EquipmentDetail = {
  ownership: "PROPIO",
  rateMode: "CALCULADA",
  directCost: 0,
  capacity: null,
  brand: null,
  model: null,
  acquisitionValue: 0,
  residualValuePct: 0.2,
  usefulLifeYears: 5,
  annualHours: 2000,
  interestRate: 0.12,
  insuranceRate: 0.03,
  maintenanceFactor: 0.8,
  fuelGalPerHour: 0,
  fuelPricePerGal: 0,
  lubricantFactor: 0,
  wearCostPerHour: 0,
  rentalRatePerHour: null,
};

const MATERIAL_DEFAULTS: MaterialDetail = {
  listCost: 0, marginOverride: null, sku: null, brand: null, model: null, specification: null, minStock: 0, leadTimeDays: 0, suggestedSupplierId: null,
};

/**
 * Tasas de un cargo nuevo: pequeña empresa REMYPE (hoja Personal de APU.xlsx) con las
 * tasas de SAT INDUSTRIALES; los campos del régimen general quedan con las del último cargo.
 */
async function laborDefaults(db: Db, remype: RemypeParams): Promise<LaborDetail> {
  const last = await db.laborRate.findFirst({ orderBy: { validFrom: "desc" } });
  const n = (v: Prisma.Decimal | undefined, fallback: number | string) => (v ? v.toNumber() : Number(fallback));
  const general = {
    laborCategory: "OPERARIO" as const,
    monthlySalary: 0,
    familyAllowance: 0,
    dailyHours: n(last?.dailyHours, LABOR_DEFAULTS.dailyHours),
    weeklyHours: n(last?.weeklyHours, LABOR_DEFAULTS.weeklyHours),
    gratificationRate: n(last?.gratificationRate, LABOR_DEFAULTS.gratificationRate),
    gratificationBonusRate: n(last?.gratificationBonusRate, LABOR_DEFAULTS.gratificationBonusRate),
    ctsRate: n(last?.ctsRate, LABOR_DEFAULTS.ctsRate),
    vacationRate: n(last?.vacationRate, LABOR_DEFAULTS.vacationRate),
    essaludRate: n(last?.essaludRate, LABOR_DEFAULTS.essaludRate),
    sctrHealthRate: n(last?.sctrHealthRate, 0),
    sctrPensionRate: n(last?.sctrPensionRate, 0),
    lifeInsuranceRate: n(last?.lifeInsuranceRate, 0),
    otherChargesRate: n(last?.otherChargesRate, 0),
    monthlyFixedAllowances: 0,
    overtimeTier1Hours: n(last?.overtimeTier1Hours, LABOR_DEFAULTS.overtimeTier1Hours),
    overtimeTier1Factor: n(last?.overtimeTier1Factor, LABOR_DEFAULTS.overtimeTier1Factor),
    overtimeTier2Factor: n(last?.overtimeTier2Factor, LABOR_DEFAULTS.overtimeTier2Factor),
  };
  return {
    ...general,
    // REMYPE (APU.xlsx)
    regime: "MYPE",
    familyAllowance: Number(remype.rmv) * Number(remype.familyAllowancePct),
    dailyHours: Number(remype.ordinaryHours),
    gratificationBonusRate: REMYPE_RATE_DEFAULTS.gratificationBonusRate,
    essaludRate: REMYPE_RATE_DEFAULTS.essaludRate,
    sctrPensionRate: REMYPE_RATE_DEFAULTS.sctrPensionRate,
    sctrHealthRate: REMYPE_RATE_DEFAULTS.sctrHealthRate,
    lifeInsuranceRate: REMYPE_RATE_DEFAULTS.lifeInsuranceRate,
    otherChargesRate: REMYPE_RATE_DEFAULTS.senatiRate,
    eppMonthly: REMYPE_RATE_DEFAULTS.eppMonthly,
    eppSpecialMonthly: 0,
    covidMonthly: 0,
    medicalExamMonthly: REMYPE_RATE_DEFAULTS.medicalExamMonthly,
  };
}

const UNIT_BY_CATEGORY: Record<ResourceCategory, string> = { MANO_DE_OBRA: "hh", MATERIAL: "und", EQUIPO_HERRAMIENTA: "hm", SUBCONTRATO: "glb" };

export type ResourceEditorData = NonNullable<Awaited<ReturnType<typeof loadResourceEditor>>>;

/** Datos de la ficha. `resourceId` null = alta de un recurso de `category`. */
export async function loadResourceEditor(user: CurrentUser, resourceId: string | null, category: ResourceCategory) {
  const existing = resourceId
    ? await prisma.resource.findUnique({
        where: { id: resourceId },
        include: {
          labor: true,
          material: true,
          equipment: true,
          subcontract: true,
          priceHistory: { orderBy: [{ validFrom: "desc" }, { createdAt: "desc" }], take: 15, include: { supplier: { select: { businessName: true } } } },
        },
      })
    : null;
  if (resourceId && !existing) return null;
  const cat = existing?.category ?? category;

  const pricingSettings = await loadPricingContext(prisma);
  const [units, suppliers, tiers, usage, code, labor] = await Promise.all([
    prisma.unitOfMeasure.findMany({ orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
    prisma.supplier.findMany({ where: { isActive: true }, orderBy: { businessName: "asc" }, select: { id: true, businessName: true, ruc: true } }),
    loadTiers(prisma, cat),
    existing ? resourceUsage(prisma, existing.id) : null,
    existing ? existing.code : nextResourceCode(prisma, cat),
    cat === "MANO_DE_OBRA" && !existing?.labor ? laborDefaults(prisma, pricingSettings.remype) : null,
  ]);

  const e = existing;
  const detail = {
    labor:
      cat !== "MANO_DE_OBRA"
        ? null
        : e?.labor
          ? {
              laborCategory: e.labor.laborCategory,
              monthlySalary: e.labor.monthlySalary.toNumber(),
              familyAllowance: e.labor.familyAllowance.toNumber(),
              dailyHours: e.labor.dailyHours.toNumber(),
              weeklyHours: e.labor.weeklyHours.toNumber(),
              gratificationRate: e.labor.gratificationRate.toNumber(),
              gratificationBonusRate: e.labor.gratificationBonusRate.toNumber(),
              ctsRate: e.labor.ctsRate.toNumber(),
              vacationRate: e.labor.vacationRate.toNumber(),
              essaludRate: e.labor.essaludRate.toNumber(),
              sctrHealthRate: e.labor.sctrHealthRate.toNumber(),
              sctrPensionRate: e.labor.sctrPensionRate.toNumber(),
              lifeInsuranceRate: e.labor.lifeInsuranceRate.toNumber(),
              otherChargesRate: e.labor.otherChargesRate.toNumber(),
              monthlyFixedAllowances: e.labor.monthlyFixedAllowances.toNumber(),
              overtimeTier1Hours: e.labor.overtimeTier1Hours.toNumber(),
              overtimeTier1Factor: e.labor.overtimeTier1Factor.toNumber(),
              overtimeTier2Factor: e.labor.overtimeTier2Factor.toNumber(),
              regime: e.labor.regime === "MYPE" ? ("MYPE" as const) : ("REGIMEN_GENERAL" as const),
              eppMonthly: e.labor.eppMonthly.toNumber(),
              eppSpecialMonthly: e.labor.eppSpecialMonthly.toNumber(),
              covidMonthly: e.labor.covidMonthly.toNumber(),
              medicalExamMonthly: e.labor.medicalExamMonthly.toNumber(),
            }
          : labor,
    equipment:
      cat !== "EQUIPO_HERRAMIENTA"
        ? null
        : e?.equipment
          ? {
              ownership: e.equipment.ownership,
              rateMode: e.equipment.rateMode,
              directCost: e.baseCost.toNumber(),
              capacity: e.equipment.capacity,
              brand: e.equipment.brand,
              model: e.equipment.model,
              acquisitionValue: e.equipment.acquisitionValue.toNumber(),
              residualValuePct: e.equipment.residualValuePct.toNumber(),
              usefulLifeYears: e.equipment.usefulLifeYears.toNumber(),
              annualHours: e.equipment.annualHours.toNumber(),
              interestRate: e.equipment.interestRate.toNumber(),
              insuranceRate: e.equipment.insuranceRate.toNumber(),
              maintenanceFactor: e.equipment.maintenanceFactor.toNumber(),
              fuelGalPerHour: e.equipment.fuelGalPerHour.toNumber(),
              fuelPricePerGal: e.equipment.fuelPricePerGal.toNumber(),
              lubricantFactor: e.equipment.lubricantFactor.toNumber(),
              wearCostPerHour: e.equipment.wearCostPerHour.toNumber(),
              rentalRatePerHour: num(e.equipment.rentalRatePerHour),
            }
          : { ...EQUIPMENT_DEFAULTS, rateMode: e ? ("DIRECTA" as const) : ("CALCULADA" as const), directCost: e?.baseCost.toNumber() ?? 0 },
    material:
      cat !== "MATERIAL"
        ? null
        : e?.material
          ? {
              listCost: e.baseCost.toNumber(),
              marginOverride: num(e.material.marginFactorOverride),
              sku: e.material.sku,
              brand: e.material.brand,
              model: e.material.model,
              specification: e.material.specification,
              minStock: e.material.minStock.toNumber(),
              leadTimeDays: e.material.leadTimeDays,
              suggestedSupplierId: e.material.suggestedSupplierId,
            }
          : { ...MATERIAL_DEFAULTS, listCost: e?.baseCost.toNumber() ?? 0 },
    subcontract:
      cat !== "SUBCONTRATO"
        ? null
        : e?.subcontract
          ? { scope: e.subcontract.scope, supplierId: e.subcontract.supplierId, baseCost: e.baseCost.toNumber(), marginFactor: e.subcontract.marginFactor.toNumber() }
          : { scope: "", supplierId: null, baseCost: e?.baseCost.toNumber() ?? 0, marginFactor: 1 },
  } satisfies {
    labor: LaborDetail | null;
    equipment: EquipmentDetail | null;
    material: MaterialDetail | null;
    subcontract: SubcontractDetail | null;
  };

  return {
    resource: {
      id: e?.id ?? null,
      code,
      name: e?.name ?? "",
      category: cat,
      unitId: e?.unitId ?? units.find((u) => u.code === UNIT_BY_CATEGORY[cat])?.id ?? units[0]?.id ?? "",
      discipline: e?.discipline ?? "GENERAL",
      currency: e?.currency ?? "PEN",
      isActive: e?.isActive ?? true,
      baseCost: e?.baseCost.toNumber() ?? 0,
      unitPrice: e?.unitPrice.toNumber() ?? 0,
      updatedAt: e?.updatedAt.toISOString() ?? null,
    },
    detail,
    tiers,
    /** Factor general de materiales y parámetros REMYPE (vista previa del precio) */
    pricingContext: pricingSettings.context,
    materialMargin: pricingSettings.materialMargin,
    units,
    suppliers,
    usage,
    history: (e?.priceHistory ?? []).map((h) => ({
      id: h.id,
      validFrom: h.validFrom.toISOString(),
      baseCost: h.baseCost.toNumber(),
      unitPrice: h.unitPrice.toNumber(),
      source: h.source,
      reference: h.reference,
      supplier: h.supplier?.businessName ?? null,
    })),
    canEdit: hasPermission(user, "resource", e ? "UPDATE" : "CREATE"),
  };
}
