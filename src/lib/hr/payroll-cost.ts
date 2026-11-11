/**
 * Costo del colaborador a partir de su sueldo de planilla, con la MISMA fórmula
 * del tarifario de mano de obra (Maestros › Recursos, hoja «Personal» de APU.xlsx),
 * para compararlo con la tarifa hora-hombre que usa el APU de su cargo.
 *
 *   R  = sueldo básico + asignación familiar
 *
 *   Tarifa de planilla (tareo)       valor-hora = R ÷ 30 ÷ 8      jornal = R ÷ 30
 *     (D.S. 007-2002-TR: base del sobretiempo 25 % / 35 % y del dominical)
 *
 *   Costo empresa — régimen MYPE (pequeña empresa, labor-remype.ts):
 *     X = R + feriados + CTS (½) + gratificación (½ + 9 %) + vacaciones (15 días)
 *         + EsSalud + SCTR pensión + SCTR salud + Vida Ley + SENATI + EPP + EMO
 *     costo hh = X ÷ (30 × horas diarias)        costo día = X ÷ 30
 *   Costo empresa — régimen general (labor.ts):
 *     X = R × (1 + grati + bonif. 9 % + CTS + vacaciones + EsSalud + SCTR…) + asignaciones fijas
 *     costo hh = X ÷ (horas semanales × 52 ÷ 12)  costo día = costo hh × horas diarias
 *   Locación de servicios: sin cargas sociales (X = honorario mensual).
 *
 * Las tasas (EsSalud, SCTR, Vida Ley, EPP, EMO…) y la jornada salen de la
 * tarifa del recurso de mano de obra vinculado al cargo cuando es del mismo
 * régimen; si no, de los valores por defecto. Isomórfico y de solo lectura:
 * NUNCA modifica la tarifa del APU.
 */
import { d, roundTo, toNum } from "@/lib/engine/decimal";
import { laborCost, LABOR_DEFAULTS } from "@/lib/engine/labor";
import { REMYPE_DEFAULTS, REMYPE_RATE_DEFAULTS, type RemypeParams } from "@/lib/engine/labor-remype";
import { remypeCost } from "@/lib/masters/pricing";

export type LaborRegimeCode = "CONSTRUCCION_CIVIL" | "REGIMEN_GENERAL" | "MYPE" | "LOCACION_SERVICIOS";

/** Tasas de la ficha de tarifa (LaborRate) en números. */
export interface LaborRates {
  regime: "REGIMEN_GENERAL" | "MYPE";
  dailyHours: number;
  weeklyHours: number;
  gratificationRate: number;
  gratificationBonusRate: number;
  ctsRate: number;
  vacationRate: number;
  essaludRate: number;
  sctrHealthRate: number;
  sctrPensionRate: number;
  lifeInsuranceRate: number;
  otherChargesRate: number;
  monthlyFixedAllowances: number;
  eppMonthly: number;
  eppSpecialMonthly: number;
  covidMonthly: number;
  medicalExamMonthly: number;
}

export interface PayrollCostInput {
  regime: LaborRegimeCode;
  baseSalary: number;
  /** Monto de la asignación familiar (S/; 0 si no tiene) */
  familyAllowance: number;
  /** Tarifa del recurso MO vinculado al cargo (null = sin vincular) */
  rates?: LaborRates | null;
  remype?: RemypeParams;
}

export interface PayrollCost {
  method: "REMYPE" | "GENERAL" | "LOCACION";
  /** De dónde salen las tasas: tarifa del cargo o valores por defecto */
  ratesFrom: "TARIFA" | "DEFECTO";
  /** Horas diarias de la jornada usada */
  dailyHours: number;
  /** R = sueldo + asignación familiar */
  remuneration: number;
  /** Tarifa de planilla: R ÷ 30 ÷ 8 (S/ por hora) */
  wageHourly: number;
  /** Jornal: R ÷ 30 (S/ por día) */
  wageDaily: number;
  monthlyCost: number;
  hourlyCost: number;
  dailyCost: number;
  /** Costo mensual ÷ R (1.55 = 55 % de cargas y beneficios) */
  loadFactor: number;
}

const r2 = (x: number) => toNum(roundTo(d(x), 2));
const r4 = (x: number) => toNum(roundTo(d(x), 4));

/** Jornada legal para el valor-hora de planilla. */
export const PAYROLL_HOURS_PER_DAY = 8;

export function payrollWage(baseSalary: number, familyAllowance: number) {
  const R = d(baseSalary).plus(d(familyAllowance));
  return { remuneration: r2(R.toNumber()), wageHourly: r4(R.div(30).div(PAYROLL_HOURS_PER_DAY).toNumber()), wageDaily: r4(R.div(30).toNumber()) };
}

export function payrollCost(input: PayrollCostInput): PayrollCost {
  const wage = payrollWage(input.baseSalary, input.familyAllowance);
  const params = input.remype ?? REMYPE_DEFAULTS;
  const R = wage.remuneration;
  const factor = (monthly: number) => (R > 0 ? toNum(roundTo(d(monthly).div(R), 4)) : 0);

  if (input.regime === "LOCACION_SERVICIOS") {
    return { method: "LOCACION", ratesFrom: "DEFECTO", dailyHours: PAYROLL_HOURS_PER_DAY, ...wage, monthlyCost: R, hourlyCost: wage.wageHourly, dailyCost: wage.wageDaily, loadFactor: R > 0 ? 1 : 0 };
  }

  if (input.regime === "MYPE") {
    const own = input.rates?.regime === "MYPE" ? input.rates : null;
    const dailyHours = own?.dailyHours || Number(params.ordinaryHours) || PAYROLL_HOURS_PER_DAY;
    const c = remypeCost(
      {
        regime: "MYPE",
        monthlySalary: input.baseSalary,
        familyAllowance: input.familyAllowance,
        dailyHours,
        gratificationBonusRate: own?.gratificationBonusRate ?? REMYPE_RATE_DEFAULTS.gratificationBonusRate,
        essaludRate: own?.essaludRate ?? REMYPE_RATE_DEFAULTS.essaludRate,
        sctrPensionRate: own?.sctrPensionRate ?? REMYPE_RATE_DEFAULTS.sctrPensionRate,
        sctrHealthRate: own?.sctrHealthRate ?? REMYPE_RATE_DEFAULTS.sctrHealthRate,
        lifeInsuranceRate: own?.lifeInsuranceRate ?? REMYPE_RATE_DEFAULTS.lifeInsuranceRate,
        otherChargesRate: own?.otherChargesRate ?? REMYPE_RATE_DEFAULTS.senatiRate,
        eppMonthly: own?.eppMonthly ?? REMYPE_RATE_DEFAULTS.eppMonthly,
        eppSpecialMonthly: own?.eppSpecialMonthly ?? 0,
        covidMonthly: own?.covidMonthly ?? 0,
        medicalExamMonthly: own?.medicalExamMonthly ?? REMYPE_RATE_DEFAULTS.medicalExamMonthly,
      },
      params,
    );
    return {
      method: "REMYPE",
      ratesFrom: own ? "TARIFA" : "DEFECTO",
      dailyHours,
      ...wage,
      monthlyCost: r2(c.monthlyCost),
      hourlyCost: r4(c.hourlyCost),
      dailyCost: r4(c.dailyCost),
      loadFactor: factor(c.monthlyCost),
    };
  }

  // Régimen general (y construcción civil, que no tiene tabla propia en el tarifario)
  const own = input.rates?.regime === "REGIMEN_GENERAL" ? input.rates : null;
  const dailyHours = own?.dailyHours || LABOR_DEFAULTS.dailyHours;
  const c = laborCost({
    monthlySalary: input.baseSalary,
    familyAllowance: input.familyAllowance,
    dailyHours,
    weeklyHours: own?.weeklyHours || LABOR_DEFAULTS.weeklyHours,
    gratificationRate: own?.gratificationRate,
    gratificationBonusRate: own?.gratificationBonusRate,
    ctsRate: own?.ctsRate,
    vacationRate: own?.vacationRate,
    essaludRate: own?.essaludRate,
    sctrHealthRate: own?.sctrHealthRate,
    sctrPensionRate: own?.sctrPensionRate,
    lifeInsuranceRate: own?.lifeInsuranceRate,
    otherChargesRate: own?.otherChargesRate,
    monthlyFixedAllowances: own?.monthlyFixedAllowances,
  });
  return {
    method: "GENERAL",
    ratesFrom: own ? "TARIFA" : "DEFECTO",
    dailyHours,
    ...wage,
    monthlyCost: r2(c.monthlyCost),
    hourlyCost: r4(c.hourlyCost),
    dailyCost: r4(c.hourlyCost * dailyHours),
    loadFactor: factor(c.monthlyCost),
  };
}

/** Texto corto de la fórmula aplicada (vista previa y ficha). */
export function payrollCostFormula(c: Pick<PayrollCost, "method" | "dailyHours" | "ratesFrom">): string {
  const rates = c.ratesFrom === "TARIFA" ? "tasas de la tarifa del cargo" : "tasas por defecto";
  if (c.method === "LOCACION") return "Locación de servicios: sin cargas sociales (honorario ÷ 30 ÷ 8).";
  if (c.method === "REMYPE")
    return `MYPE: (sueldo + AF + feriados + CTS ½ + gratificación ½ + vacaciones 15 d + EsSalud + SCTR + Vida Ley + SENATI + EPP + EMO) ÷ (30 × ${c.dailyHours} h); ${rates}.`;
  return `Régimen general: (sueldo + AF) × (1 + grati + bonif. + CTS + vacaciones + EsSalud + SCTR…) ÷ horas productivas; día = hh × ${c.dailyHours} h; ${rates}.`;
}
