/**
 * Precio de lista de un recurso (isomórfico: lo usa la ficha en vivo y el
 * servidor al guardar, así ambos calculan exactamente lo mismo).
 *
 *   costo base  MO  → costo hora-hombre: régimen general (labor.ts) o pequeña empresa REMYPE
 *                     (labor-remype.ts, hoja Personal de APU.xlsx)
 *               EQ  → tarifa IMA / alquiler + operación (equipment.ts) o tarifa directa
 *               MT  → precio de lista
 *               SC  → costo del subcontrato
 *   factor      factor propio (MT con factor fijo, SC); en materiales, el factor general
 *               (1.30 = +30 %, Materiales!B7 de APU.xlsx) o el tramo de margen de la categoría
 *   precio APU  = costo base × factor   (10 decimales, como Resource.unitPrice)
 *
 * Las cotizaciones no cambian al editar un recurso: cada APU congela su precio
 * y solo lo reemplaza "Actualizar precios" en el editor de presupuesto.
 */
import { d, roundTo, toNum, type Numeric } from "@/lib/engine/decimal";
import { equipmentHourlyRate, type EquipmentRateInput, type EquipmentRateResult } from "@/lib/engine/equipment";
import { laborCost, type LaborCostInput, type LaborCostResult } from "@/lib/engine/labor";
import { REMYPE_DEFAULTS, remypeLaborCost, type RemypeLaborResult, type RemypeParams } from "@/lib/engine/labor-remype";
import type { ResourceCategory } from "@/lib/engine/types";

export const CATEGORY_PREFIX: Record<ResourceCategory, string> = {
  MANO_DE_OBRA: "MO",
  MATERIAL: "MT",
  EQUIPO_HERRAMIENTA: "EQ",
  SUBCONTRATO: "SC",
};

export interface TierInput {
  minCost: number;
  /** Exclusivo; null = sin tope */
  maxCost: number | null;
  factor: number;
}

/** Ficha de mano de obra: régimen general o pequeña empresa REMYPE (MYPE). */
export type LaborPricingInput = LaborCostInput & {
  regime?: "REGIMEN_GENERAL" | "MYPE";
  eppMonthly?: number | null;
  eppSpecialMonthly?: number | null;
  covidMonthly?: number | null;
  medicalExamMonthly?: number | null;
};

export type PricingInput =
  | { category: "MANO_DE_OBRA"; labor: LaborPricingInput }
  | { category: "EQUIPO_HERRAMIENTA"; rateMode: "CALCULADA" | "DIRECTA"; equipment: EquipmentRateInput; directCost: number }
  | { category: "MATERIAL"; listCost: number; marginOverride: number | null }
  | { category: "SUBCONTRATO"; baseCost: number; marginFactor: number };

export type FactorSource = "TRAMO" | "PROPIO" | "GENERAL" | "SIN_MARGEN";

/** Parámetros de empresa que intervienen en el precio (CompanySetting). */
export interface PricingContext {
  /** Factor general de materiales (null = usar los tramos de margen) */
  materialFactor?: number | null;
  /** Parámetros REMYPE (RMV, CTS, gratificación…) */
  remype?: RemypeParams;
}

export const DEFAULT_MATERIAL_FACTOR = 1.3;

export interface Pricing {
  baseCost: number;
  factor: number;
  factorSource: FactorSource;
  /** Tramo aplicado (si el factor sale de los márgenes de la categoría) */
  tier: TierInput | null;
  unitPrice: number;
  labor?: LaborCostResult;
  /** Desglose REMYPE (régimen MYPE) */
  remype?: RemypeLaborResult;
  /** MO: costo por día-hombre (GG por plazo) */
  dailyCost?: number;
  equipment?: EquipmentRateResult;
}

const r4 = (x: number) => toNum(roundTo(d(x), 4));
/** Escala de Resource.unitPrice / baseCost */
const r10 = (x: Numeric) => toNum(roundTo(d(x), 10));

/** Mano de obra REMYPE: los aportes salen de la ficha; SENATI viaja en "otros aportes". */
export function remypeCost(l: LaborPricingInput, params: RemypeParams = REMYPE_DEFAULTS): RemypeLaborResult {
  return remypeLaborCost(
    {
      monthlySalary: l.monthlySalary,
      dailyHours: l.dailyHours,
      familyAllowance: l.familyAllowance,
      gratificationBonusRate: l.gratificationBonusRate,
      essaludRate: l.essaludRate,
      sctrPensionRate: l.sctrPensionRate,
      sctrHealthRate: l.sctrHealthRate,
      lifeInsuranceRate: l.lifeInsuranceRate,
      senatiRate: l.otherChargesRate,
      overtimeTier1Hours: l.overtimeTier1Hours,
      overtimeTier1Factor: l.overtimeTier1Factor,
      overtimeTier2Factor: l.overtimeTier2Factor,
      eppMonthly: l.eppMonthly,
      eppSpecialMonthly: l.eppSpecialMonthly,
      covidMonthly: l.covidMonthly,
      medicalExamMonthly: l.medicalExamMonthly,
    },
    params,
  );
}

/** Tramo que contiene el costo (min ≤ costo < max). */
export function matchTier(cost: number, tiers: readonly TierInput[]): TierInput | null {
  const c = d(cost);
  return (
    [...tiers]
      .sort((a, b) => a.minCost - b.minCost)
      .find((t) => c.greaterThanOrEqualTo(d(t.minCost)) && (t.maxCost == null || c.lessThan(d(t.maxCost)))) ?? null
  );
}

export function priceResource(input: PricingInput, tiers: readonly TierInput[], ctx: PricingContext = {}): Pricing {
  let baseCost: number;
  let own: number | null = null;
  let general: number | null = null;
  let labor: LaborCostResult | undefined;
  let remype: RemypeLaborResult | undefined;
  let dailyCost: number | undefined;
  let equipment: EquipmentRateResult | undefined;

  switch (input.category) {
    case "MANO_DE_OBRA":
      if (input.labor.regime === "MYPE") {
        remype = remypeCost(input.labor, ctx.remype);
        baseCost = r10(remype.hourlyCost);
        dailyCost = r10(remype.dailyCost);
      } else {
        labor = laborCost(input.labor);
        baseCost = labor.hourlyCost;
        dailyCost = r10(d(labor.hourlyCost).mul(d(input.labor.dailyHours ?? 8)));
      }
      break;
    case "EQUIPO_HERRAMIENTA":
      if (input.rateMode === "CALCULADA") {
        equipment = equipmentHourlyRate(input.equipment);
        baseCost = equipment.hourlyRate;
      } else {
        baseCost = r4(input.directCost);
      }
      break;
    case "MATERIAL":
      baseCost = r10(input.listCost);
      own = input.marginOverride;
      general = ctx.materialFactor ?? null;
      break;
    case "SUBCONTRATO":
      baseCost = r4(input.baseCost);
      own = input.marginFactor;
      break;
  }

  const tier = own == null && general == null ? matchTier(baseCost, tiers) : null;
  const factor = own ?? general ?? tier?.factor ?? 1;
  const factorSource: FactorSource = own != null ? "PROPIO" : general != null ? "GENERAL" : tier ? "TRAMO" : "SIN_MARGEN";
  return { baseCost, factor, factorSource, tier, unitPrice: r10(d(baseCost).mul(d(factor))), labor, remype, dailyCost, equipment };
}

// --- Márgenes por tramo -------------------------------------------------------------

export const MAX_MARGIN_FACTOR = 5;

/**
 * Valida los tramos de una categoría: empiezan en 0, son contiguos (el tope de
 * uno es el inicio del siguiente), el último queda abierto y cada factor está
 * entre 1 (sin margen) y 5. Una lista vacía significa "sin margen".
 */
export function validateTiers(tiers: readonly TierInput[]): { ok: true; tiers: TierInput[] } | { ok: false; error: string } {
  if (tiers.length === 0) return { ok: true, tiers: [] };
  // Primero que todo esté completo (si no, el orden y la contigüidad no tienen sentido)
  for (const [i, t] of tiers.entries()) {
    if (![t.minCost, t.factor].every(Number.isFinite) || (t.maxCost != null && !Number.isFinite(t.maxCost))) {
      return { ok: false, error: `Tramo ${i + 1}: complete los importes y el factor.` };
    }
  }
  const sorted = [...tiers].sort((a, b) => a.minCost - b.minCost);
  for (const [i, t] of sorted.entries()) {
    const n = i + 1;
    if (t.factor < 1 || t.factor > MAX_MARGIN_FACTOR) return { ok: false, error: `Tramo ${n}: el factor debe estar entre 1 (sin margen) y ${MAX_MARGIN_FACTOR}.` };
    if (t.maxCost != null && t.maxCost <= t.minCost) return { ok: false, error: `Tramo ${n}: el tope debe ser mayor que el inicio.` };
    const next = sorted[i + 1];
    if (next) {
      if (t.maxCost == null) return { ok: false, error: `Tramo ${n}: ingrese el tope (solo el último tramo queda sin tope).` };
      if (t.maxCost !== next.minCost) {
        return {
          ok: false,
          error: `Tramos ${n} y ${n + 1}: deben ser contiguos (el tramo ${n} termina en ${t.maxCost} y el siguiente empieza en ${next.minCost}).`,
        };
      }
    } else if (t.maxCost != null) {
      return { ok: false, error: "El último tramo debe quedar sin tope, para cubrir cualquier costo." };
    }
  }
  if (sorted[0]!.minCost !== 0) return { ok: false, error: "El primer tramo debe empezar en 0, para cubrir cualquier costo." };
  return { ok: true, tiers: sorted };
}

// --- Parámetros de empresa (CompanySetting) ------------------------------------------

export const MATERIAL_MARGIN_KEY = "pricing.materialMargin";
export const REMYPE_SETTING_KEY = "labor.remype";

/**
 * Margen de materiales: FACTOR_UNICO aplica el mismo factor a toda la lista
 * (Materiales!B7 de APU.xlsx, 1.30 por defecto); TRAMOS usa los márgenes por tramo.
 */
export interface MaterialMarginSetting {
  mode: "FACTOR_UNICO" | "TRAMOS";
  factor: number;
}

export function parseMaterialMargin(value: unknown): MaterialMarginSetting {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const factor = Number(v.factor);
  return {
    mode: v.mode === "TRAMOS" ? "TRAMOS" : "FACTOR_UNICO",
    factor: Number.isFinite(factor) && factor >= 1 && factor <= MAX_MARGIN_FACTOR ? factor : DEFAULT_MATERIAL_FACTOR,
  };
}
