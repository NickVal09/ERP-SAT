/**
 * Tarifa horaria de equipos — método de Inversión Media Anual (IMA).
 *
 *   Va  = valor de adquisición        Vr = Va × % residual
 *   n   = vida útil (años)            H  = horas de trabajo por año
 *   VEU = n × H (vida económica en horas)
 *
 *   IMA                = [Va (n + 1) + Vr (n − 1)] / (2 n)
 *   Depreciación /h    = (Va − Vr) / VEU
 *   Intereses /h       = IMA × i / H
 *   Seguros+imp. /h    = IMA × s / H
 *   Mantenimiento /h   = Depreciación/h × factor de mantenimiento
 *   Combustible /h     = gal/h × S//gal ; Lubricantes = combustible × factor
 *
 *   Costo de posesión  = depreciación + intereses + seguros
 *   Costo de operación = mantenimiento + combustible + lubricantes + desgaste
 *
 * Equipos ALQUILADOS: tarifa de alquiler + consumibles de operación.
 */
import { d, roundTo, safeDiv, sumD, toNum, type Numeric } from "./decimal";

export type EquipmentOwnership = "PROPIO" | "ALQUILADO" | "HERRAMIENTA_MENOR";

export interface EquipmentRateInput {
  ownership: EquipmentOwnership;
  acquisitionValue?: Numeric | null;
  residualValuePct?: Numeric | null;
  usefulLifeYears?: Numeric | null;
  annualHours?: Numeric | null;
  interestRate?: Numeric | null;
  insuranceRate?: Numeric | null;
  maintenanceFactor?: Numeric | null;
  fuelGalPerHour?: Numeric | null;
  fuelPricePerGal?: Numeric | null;
  lubricantFactor?: Numeric | null;
  wearCostPerHour?: Numeric | null;
  rentalRatePerHour?: Numeric | null;
}

export interface EquipmentRateResult {
  ima: number;
  depreciation: number;
  interest: number;
  insurance: number;
  maintenance: number;
  fuel: number;
  lubricants: number;
  wear: number;
  rental: number;
  ownershipCost: number;
  operatingCost: number;
  hourlyRate: number;
}

export function equipmentHourlyRate(input: EquipmentRateInput, dp: number | null = 4): EquipmentRateResult {
  const r = (x: ReturnType<typeof d>) => toNum(roundTo(x, dp));

  const fuel = d(input.fuelGalPerHour).mul(d(input.fuelPricePerGal));
  const lubricants = fuel.mul(d(input.lubricantFactor));
  const wear = d(input.wearCostPerHour);

  if (input.ownership === "ALQUILADO") {
    const rental = d(input.rentalRatePerHour);
    const operating = sumD([fuel, lubricants, wear]);
    return {
      ima: 0, depreciation: 0, interest: 0, insurance: 0, maintenance: 0,
      fuel: r(fuel), lubricants: r(lubricants), wear: r(wear), rental: r(rental),
      ownershipCost: r(rental), operatingCost: r(operating), hourlyRate: r(rental.plus(operating)),
    };
  }

  const Va = d(input.acquisitionValue);
  const n = d(input.usefulLifeYears, 5);
  const H = d(input.annualHours, 2000);
  if (n.lessThanOrEqualTo(0) || H.lessThanOrEqualTo(0)) {
    throw new RangeError("Vida útil y horas anuales deben ser mayores a 0");
  }
  const Vr = Va.mul(d(input.residualValuePct, "0.2"));
  const VEU = n.mul(H);

  const ima = Va.mul(n.plus(1)).plus(Vr.mul(n.minus(1))).div(n.mul(2));
  const depreciation = safeDiv(Va.minus(Vr), VEU);
  const interest = ima.mul(d(input.interestRate, "0.12")).div(H);
  const insurance = ima.mul(d(input.insuranceRate, "0.03")).div(H);
  const maintenance = depreciation.mul(d(input.maintenanceFactor, "0.8"));

  const ownership = sumD([depreciation, interest, insurance]);
  const operating = sumD([maintenance, fuel, lubricants, wear]);

  return {
    ima: r(ima),
    depreciation: r(depreciation),
    interest: r(interest),
    insurance: r(insurance),
    maintenance: r(maintenance),
    fuel: r(fuel),
    lubricants: r(lubricants),
    wear: r(wear),
    rental: 0,
    ownershipCost: r(ownership),
    operatingCost: r(operating),
    hourlyRate: r(ownership.plus(operating)),
  };
}

// --- Factor de marginación por umbral de costo --------------------------------

export interface MarginTierInput {
  minCost: Numeric;
  /** Exclusivo; null = sin tope */
  maxCost?: Numeric | null;
  factor: Numeric;
}

/**
 * Devuelve el factor del tramo que contiene `cost` (min ≤ cost < max).
 * Si no hay tramo aplicable devuelve 1 (sin marginación).
 */
export function marginFactorFor(cost: Numeric, tiers: MarginTierInput[], override?: Numeric | null): number {
  if (override != null) return toNum(d(override));
  const c = d(cost);
  const tier = [...tiers]
    .sort((a, b) => d(a.minCost).comparedTo(d(b.minCost)))
    .find((t) => c.greaterThanOrEqualTo(d(t.minCost)) && (t.maxCost == null || c.lessThan(d(t.maxCost))));
  return tier ? toNum(d(tier.factor)) : 1;
}

/** Precio vigente para el APU = costo base × factor de marginación. */
export function marginedPrice(baseCost: Numeric, tiers: MarginTierInput[], override?: Numeric | null, dp: number | null = 4): number {
  const factor = marginFactorFor(baseCost, tiers, override);
  return toNum(roundTo(d(baseCost).mul(factor), dp));
}
