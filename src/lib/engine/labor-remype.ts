/**
 * Costo de mano de obra — Pequeña empresa REMYPE (hoja "Personal" de APU.xlsx).
 *
 *   R  = sueldo básico (D) + asignación familiar (J = % × RMV)
 *   Sobretiempo 25 %  F = horas entre la 9.ª y 10.ª   G = R × 1.25 × F × 30 / (30 × 8)
 *   Sobretiempo 35 %  H = horas sobre la 10.ª         I = R × 1.35 × H × 30 / (30 × 8)
 *   Feriados          K = (16 / 12) × D / 30          (16 feriados/año, en días por mes)
 *   CTS               L = fCTS × (R + fGrati × R / 6) / 12
 *   Gratificación     M = fGrati × (R / 6) × (1 + 9 %)   (Ley 30334)
 *   Vacaciones        N = R × 15 / 30 / 12
 *   EsSalud           O = 9 % × (D + G + I + J + K + N)
 *   SCTR P / SCTR S / Vida Ley / SENATI  P..S = tasa × (D + G + I + J + K)
 *   EPP, EPP especial, COVID, EMO        T..W (S/ por mes)
 *
 *   Costo mensual  X = Σ D..W
 *   Costo HORARIO  Y = X / (30 × horas diarias)
 *   Costo DIARIO   Z = X / 30
 *
 * Pequeña empresa: CTS y gratificaciones = media remuneración (factor 0.5);
 * régimen general = 1; microempresa = 0. Vacaciones de 15 días.
 * Sin redondeo intermedio (paridad exacta con la hoja).
 */
import { d, sumD, toNum, type Decimal, type Numeric } from "./decimal";

/** Parámetros de la empresa (Personal!D35:D39 y fila 8). */
export interface RemypeParams {
  /** Remuneración mínima vital (S/) */
  rmv: Numeric;
  /** Asignación familiar como fracción de la RMV (Ley 25129: 10 %) */
  familyAllowancePct: Numeric;
  /** CTS: 1 = general, 0.5 = pequeña, 0 = micro */
  ctsFactor: Numeric;
  /** Gratificaciones: 1 = general, 0.5 = pequeña, 0 = micro */
  gratificationFactor: Numeric;
  /** Feriados por año (se prorratean en días por mes) */
  holidayDaysPerYear: Numeric;
  /** Días de vacaciones por año */
  vacationDaysPerYear: Numeric;
  /** Jornada ordinaria (h/día) sobre la que se mide el sobretiempo */
  ordinaryHours: Numeric;
}

export const REMYPE_DEFAULTS = {
  rmv: 1230,
  familyAllowancePct: 0.1,
  ctsFactor: 0.5,
  gratificationFactor: 0.5,
  holidayDaysPerYear: 16,
  vacationDaysPerYear: 15,
  ordinaryHours: 8,
} as const satisfies RemypeParams;

/** Tasas y montos de la fila 8 de la hoja (se guardan por trabajador). */
export const REMYPE_RATE_DEFAULTS = {
  gratificationBonusRate: 0.09,
  essaludRate: 0.09,
  sctrPensionRate: 0.0092,
  sctrHealthRate: 0.0077,
  lifeInsuranceRate: 0.005,
  senatiRate: 0.0075,
  overtimeTier1Factor: 0.25,
  overtimeTier2Factor: 0.35,
  overtimeTier1Hours: 2,
  eppMonthly: 185,
  medicalExamMonthly: 127, // EMO S/ 254 cada 2 meses
} as const;

export interface RemypeWorkerInput {
  monthlySalary: Numeric;
  /** Horas diarias de trabajo (E); > jornada ordinaria genera sobretiempo */
  dailyHours?: Numeric | null;
  /** Asignación familiar en S/ (J); null → % × RMV */
  familyAllowance?: Numeric | null;
  gratificationBonusRate?: Numeric | null;
  essaludRate?: Numeric | null;
  sctrPensionRate?: Numeric | null;
  sctrHealthRate?: Numeric | null;
  lifeInsuranceRate?: Numeric | null;
  senatiRate?: Numeric | null;
  overtimeTier1Factor?: Numeric | null;
  overtimeTier2Factor?: Numeric | null;
  overtimeTier1Hours?: Numeric | null;
  eppMonthly?: Numeric | null;
  eppSpecialMonthly?: Numeric | null;
  covidMonthly?: Numeric | null;
  medicalExamMonthly?: Numeric | null;
}

export interface RemypeLaborResult {
  salary: number;
  familyAllowance: number;
  overtime25Hours: number;
  overtime25: number;
  overtime35Hours: number;
  overtime35: number;
  holidays: number;
  cts: number;
  gratification: number;
  vacation: number;
  essalud: number;
  sctrPension: number;
  sctrHealth: number;
  lifeInsurance: number;
  senati: number;
  epp: number;
  eppSpecial: number;
  covid: number;
  medicalExam: number;
  /** X — costo empresa mensual */
  monthlyCost: number;
  /** Y — costo por hora-hombre */
  hourlyCost: number;
  /** Z — costo por día-hombre */
  dailyCost: number;
}

const or = (v: Numeric | null | undefined, fallback: Numeric) => d(v ?? fallback);

export function remypeBreakdown(worker: RemypeWorkerInput, params: RemypeParams = REMYPE_DEFAULTS) {
  const D = d(worker.monthlySalary);
  if (D.isNegative()) throw new RangeError("El sueldo no puede ser negativo");
  const E = or(worker.dailyHours, params.ordinaryHours);
  if (E.lessThanOrEqualTo(0)) throw new RangeError("Las horas diarias deben ser mayores a 0");
  const ordinary = d(params.ordinaryHours);
  const tier1 = or(worker.overtimeTier1Hours, REMYPE_RATE_DEFAULTS.overtimeTier1Hours);

  const J = worker.familyAllowance != null ? d(worker.familyAllowance) : d(params.rmv).mul(d(params.familyAllowancePct));
  const R = D.plus(J);

  // F = IF(AND(E>8,E<=10),E-8,IF(E>10,2,0)) ; H = IF(E>10,E-10,0)
  const limit = ordinary.plus(tier1);
  const F = E.greaterThan(ordinary) ? (E.lessThanOrEqualTo(limit) ? E.minus(ordinary) : tier1) : d(0);
  const H = E.greaterThan(limit) ? E.minus(limit) : d(0);
  // (D+J)·(1+25%)·F·30/(30·8)
  const hourly = (factor: Numeric, hours: Decimal) => R.mul(d(1).plus(d(factor))).mul(hours).mul(30).div(d(30).mul(ordinary));
  const G = hourly(or(worker.overtimeTier1Factor, REMYPE_RATE_DEFAULTS.overtimeTier1Factor), F);
  const I = hourly(or(worker.overtimeTier2Factor, REMYPE_RATE_DEFAULTS.overtimeTier2Factor), H);

  const K = d(params.holidayDaysPerYear).div(12).mul(D).div(30);
  const fGrati = d(params.gratificationFactor);
  const L = d(params.ctsFactor).mul(R.plus(fGrati.mul(R).div(6))).div(12);
  const M = fGrati.mul(R.div(6)).mul(d(1).plus(or(worker.gratificationBonusRate, REMYPE_RATE_DEFAULTS.gratificationBonusRate)));
  const N = R.mul(d(params.vacationDaysPerYear)).div(30).div(12);

  const essaludBase = sumD([D, G, I, J, K, N]);
  const otherBase = sumD([D, G, I, J, K]);
  const O = or(worker.essaludRate, REMYPE_RATE_DEFAULTS.essaludRate).mul(essaludBase);
  const P = or(worker.sctrPensionRate, REMYPE_RATE_DEFAULTS.sctrPensionRate).mul(otherBase);
  const Q = or(worker.sctrHealthRate, REMYPE_RATE_DEFAULTS.sctrHealthRate).mul(otherBase);
  const Rv = or(worker.lifeInsuranceRate, REMYPE_RATE_DEFAULTS.lifeInsuranceRate).mul(otherBase);
  const S = or(worker.senatiRate, REMYPE_RATE_DEFAULTS.senatiRate).mul(otherBase);
  const T = or(worker.eppMonthly, 0);
  const U = or(worker.eppSpecialMonthly, 0);
  const V = or(worker.covidMonthly, 0);
  const W = or(worker.medicalExamMonthly, 0);

  const X = sumD([D, G, I, J, K, L, M, N, O, P, Q, Rv, S, T, U, V, W]);
  return { D, E, J, F, G, H, I, K, L, M, N, O, P, Q, R: Rv, S, T, U, V, W, X, Y: X.div(d(30).mul(E)), Z: X.div(30) };
}

export function remypeLaborCost(worker: RemypeWorkerInput, params: RemypeParams = REMYPE_DEFAULTS): RemypeLaborResult {
  const b = remypeBreakdown(worker, params);
  return {
    salary: toNum(b.D),
    familyAllowance: toNum(b.J),
    overtime25Hours: toNum(b.F),
    overtime25: toNum(b.G),
    overtime35Hours: toNum(b.H),
    overtime35: toNum(b.I),
    holidays: toNum(b.K),
    cts: toNum(b.L),
    gratification: toNum(b.M),
    vacation: toNum(b.N),
    essalud: toNum(b.O),
    sctrPension: toNum(b.P),
    sctrHealth: toNum(b.Q),
    lifeInsurance: toNum(b.R),
    senati: toNum(b.S),
    epp: toNum(b.T),
    eppSpecial: toNum(b.U),
    covid: toNum(b.V),
    medicalExam: toNum(b.W),
    monthlyCost: toNum(b.X),
    hourlyCost: toNum(b.Y),
    dailyCost: toNum(b.Z),
  };
}

/** Lee los parámetros REMYPE guardados (CompanySetting "labor.remype"), completando con los valores por defecto. */
export function parseRemypeParams(value: unknown): RemypeParams {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const pick = (k: keyof RemypeParams) => {
    const x = Number(v[k]);
    return Number.isFinite(x) && x >= 0 ? x : REMYPE_DEFAULTS[k];
  };
  return {
    rmv: pick("rmv"),
    familyAllowancePct: pick("familyAllowancePct"),
    ctsFactor: pick("ctsFactor"),
    gratificationFactor: pick("gratificationFactor"),
    holidayDaysPerYear: pick("holidayDaysPerYear"),
    vacationDaysPerYear: pick("vacationDaysPerYear"),
    ordinaryHours: pick("ordinaryHours") || REMYPE_DEFAULTS.ordinaryHours,
  };
}
