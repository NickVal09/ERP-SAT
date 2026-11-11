/**
 * Costo de mano de obra (régimen laboral general — Perú), parametrizable.
 *
 *   R  = sueldo básico + asignación familiar
 *   Costo mensual empresa =
 *        R
 *      + gratificación            R × 1/6        (2 sueldos al año)
 *      + bonif. extraordinaria    grati × 9 %    (Ley 30334, en lugar de EsSalud sobre grati)
 *      + CTS                      R × 7/72       ((1 + 1/6) sueldos al año)
 *      + vacaciones               R × 1/12
 *      + EsSalud                  (R + vacaciones) × 9 %
 *      + SCTR salud/pensión, Vida Ley, otros  R × tasa
 *      + asignaciones fijas       EPP, alimentación, movilidad (S/ por mes)
 *
 *   Horas productivas/mes = horas semanales × 52 / 12      (48 h → 208 h)
 *   Costo hora-hombre ($/hh) = costo mensual / horas productivas
 *
 * Sobretiempo (D.S. 007-2002-TR): el valor-hora LEGAL = R / 30 / jornada.
 * Las 2 primeras horas extra se pagan con +25 % y las siguientes con +35 %.
 * El costo de una hora extra = costo hh ordinario + valor-hora × sobretasa ×
 * (1 + aportes sobre sobretiempo).
 */
import { d, roundTo, safeDiv, sumD, toNum, ZERO, type Decimal, type Numeric } from "./decimal";

export interface LaborCostInput {
  monthlySalary: Numeric;
  familyAllowance?: Numeric | null;
  dailyHours?: Numeric | null;
  weeklyHours?: Numeric | null;
  gratificationRate?: Numeric | null;
  gratificationBonusRate?: Numeric | null;
  ctsRate?: Numeric | null;
  vacationRate?: Numeric | null;
  essaludRate?: Numeric | null;
  sctrHealthRate?: Numeric | null;
  sctrPensionRate?: Numeric | null;
  lifeInsuranceRate?: Numeric | null;
  otherChargesRate?: Numeric | null;
  monthlyFixedAllowances?: Numeric | null;
  overtimeTier1Hours?: Numeric | null;
  overtimeTier1Factor?: Numeric | null;
  overtimeTier2Factor?: Numeric | null;
}

export const LABOR_DEFAULTS = {
  dailyHours: 8,
  weeklyHours: 48,
  gratificationRate: "0.166667",
  gratificationBonusRate: "0.09",
  ctsRate: "0.097222",
  vacationRate: "0.083333",
  essaludRate: "0.09",
  overtimeTier1Hours: 2,
  overtimeTier1Factor: "0.25",
  overtimeTier2Factor: "0.35",
} as const;

export interface LaborCostResult {
  remuneration: number;
  legalHourlyWage: number;
  gratification: number;
  gratificationBonus: number;
  cts: number;
  vacation: number;
  essalud: number;
  otherContributions: number;
  fixedAllowances: number;
  monthlyCost: number;
  productiveHoursPerMonth: number;
  hourlyCost: number;
  /** Factor de cargas sociales sobre R (sin asignaciones fijas) */
  socialChargesFactor: number;
}

export function laborMonthlyBreakdown(input: LaborCostInput) {
  const R = d(input.monthlySalary).plus(d(input.familyAllowance));
  if (R.isNegative()) throw new RangeError("La remuneración no puede ser negativa");

  const dailyHours = d(input.dailyHours, LABOR_DEFAULTS.dailyHours);
  const weeklyHours = d(input.weeklyHours, LABOR_DEFAULTS.weeklyHours);

  const gratification = R.mul(d(input.gratificationRate, LABOR_DEFAULTS.gratificationRate));
  const gratificationBonus = gratification.mul(d(input.gratificationBonusRate, LABOR_DEFAULTS.gratificationBonusRate));
  const cts = R.mul(d(input.ctsRate, LABOR_DEFAULTS.ctsRate));
  const vacation = R.mul(d(input.vacationRate, LABOR_DEFAULTS.vacationRate));
  const essalud = R.plus(vacation).mul(d(input.essaludRate, LABOR_DEFAULTS.essaludRate));
  const otherRate = sumD([
    d(input.sctrHealthRate),
    d(input.sctrPensionRate),
    d(input.lifeInsuranceRate),
    d(input.otherChargesRate),
  ]);
  const otherContributions = R.mul(otherRate);
  const fixedAllowances = d(input.monthlyFixedAllowances);

  const loaded = sumD([R, gratification, gratificationBonus, cts, vacation, essalud, otherContributions]);
  const monthlyCost = loaded.plus(fixedAllowances);
  const productiveHours = weeklyHours.mul(52).div(12);
  const legalHourlyWage = safeDiv(R, dailyHours.mul(30));

  return {
    R,
    dailyHours,
    gratification,
    gratificationBonus,
    cts,
    vacation,
    essalud,
    otherContributions,
    fixedAllowances,
    monthlyCost,
    productiveHours,
    legalHourlyWage,
    hourlyCost: safeDiv(monthlyCost, productiveHours),
    socialChargesFactor: safeDiv(loaded, R, ZERO).minus(R.isZero() ? 0 : 1),
  };
}

export function laborCost(input: LaborCostInput, dp: number | null = 4): LaborCostResult {
  const b = laborMonthlyBreakdown(input);
  const r = (x: Decimal) => toNum(roundTo(x, dp));
  return {
    remuneration: r(b.R),
    legalHourlyWage: r(b.legalHourlyWage),
    gratification: r(b.gratification),
    gratificationBonus: r(b.gratificationBonus),
    cts: r(b.cts),
    vacation: r(b.vacation),
    essalud: r(b.essalud),
    otherContributions: r(b.otherContributions),
    fixedAllowances: r(b.fixedAllowances),
    monthlyCost: r(b.monthlyCost),
    productiveHoursPerMonth: r(b.productiveHours),
    hourlyCost: r(b.hourlyCost),
    socialChargesFactor: toNum(roundTo(b.socialChargesFactor, 6)),
  };
}

// --- Sobretiempos --------------------------------------------------------------

/** Divide horas extra en tramo 1 (+25 %) y tramo 2 (+35 %). */
export function splitOvertime(extraHours: Numeric, tier1Hours: Numeric = LABOR_DEFAULTS.overtimeTier1Hours) {
  const extra = Decimal_max0(d(extraHours));
  const t1 = d(tier1Hours);
  const tier1 = extra.lessThan(t1) ? extra : t1;
  return { tier1Hours: toNum(tier1), tier2Hours: toNum(extra.minus(tier1)) };
}

function Decimal_max0(x: Decimal): Decimal {
  return x.isNegative() ? ZERO : x;
}

export interface OvertimeCostInput extends LaborCostInput {
  normalHours: Numeric;
  overtime25Hours?: Numeric | null;
  overtime35Hours?: Numeric | null;
  /** Aportes del empleador sobre el sobretiempo (por defecto EsSalud + SCTR) */
  overtimeChargesRate?: Numeric | null;
  headcount?: Numeric | null;
}

/** Costo real de horas trabajadas (partes diarios): normales + sobretiempo 25 % / 35 %. */
export function laborCostForHours(input: OvertimeCostInput, dp: number | null = 2) {
  const b = laborMonthlyBreakdown(input);
  const chargesRate =
    input.overtimeChargesRate != null
      ? d(input.overtimeChargesRate)
      : d(input.essaludRate, LABOR_DEFAULTS.essaludRate).plus(d(input.sctrHealthRate)).plus(d(input.sctrPensionRate));
  const premium1 = b.legalHourlyWage.mul(d(input.overtimeTier1Factor, LABOR_DEFAULTS.overtimeTier1Factor)).mul(chargesRate.plus(1));
  const premium2 = b.legalHourlyWage.mul(d(input.overtimeTier2Factor, LABOR_DEFAULTS.overtimeTier2Factor)).mul(chargesRate.plus(1));

  const h0 = d(input.normalHours);
  const h1 = d(input.overtime25Hours);
  const h2 = d(input.overtime35Hours);
  const heads = d(input.headcount, 1);

  const normal = b.hourlyCost.mul(h0);
  const ot1 = b.hourlyCost.plus(premium1).mul(h1);
  const ot2 = b.hourlyCost.plus(premium2).mul(h2);
  const total = normal.plus(ot1).plus(ot2).mul(heads);

  return {
    hours: toNum(h0.plus(h1).plus(h2).mul(heads)),
    normalCost: toNum(roundTo(normal.mul(heads), dp)),
    overtime25Cost: toNum(roundTo(ot1.mul(heads), dp)),
    overtime35Cost: toNum(roundTo(ot2.mul(heads), dp)),
    total: toNum(roundTo(total, dp)),
  };
}

/**
 * Costo hh EFECTIVO para una jornada extendida (p. ej. 10 h = 8 ordinarias +
 * 2 al 25 %). Úsese como precio de la MO en el APU cuando la jornada de la
 * cotización supera la jornada ordinaria del trabajador.
 */
export function effectiveHourlyCostForShift(input: LaborCostInput & { shiftHours: Numeric; overtimeChargesRate?: Numeric | null }, dp: number | null = 4) {
  const ordinary = d(input.dailyHours, LABOR_DEFAULTS.dailyHours);
  const shift = d(input.shiftHours);
  if (shift.lessThanOrEqualTo(0)) throw new RangeError("La jornada debe ser mayor a 0");
  const extra = Decimal_max0(shift.minus(ordinary));
  const { tier1Hours, tier2Hours } = splitOvertime(extra, input.overtimeTier1Hours ?? LABOR_DEFAULTS.overtimeTier1Hours);
  const cost = laborCostForHours(
    { ...input, normalHours: shift.minus(extra).toString(), overtime25Hours: tier1Hours, overtime35Hours: tier2Hours },
    null,
  );
  return toNum(roundTo(d(cost.total).div(shift), dp));
}
