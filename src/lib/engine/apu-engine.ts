/**
 * ============================================================================
 *  APU ENGINE — punto de entrada único del motor de cálculo de ERP-SAT
 * ============================================================================
 *
 *  Isomórfico (sin dependencias de Node ni de Prisma): lo usan
 *    · el editor de presupuesto en el navegador (recalculo instantáneo), y
 *    · las Server Actions, que vuelven a calcular antes de persistir los caches
 *      (el servidor NUNCA confía en totales enviados por el cliente).
 *
 *  Módulos
 *    decimal.ts        aritmética exacta + política de redondeo + prorrateo exacto
 *    labor.ts          costo hh, cargas sociales, sobretiempos 25 % / 35 %
 *    labor-remype.ts   costo hh/día pequeña empresa REMYPE (hoja Personal de APU.xlsx)
 *    equipment.ts      tarifa horaria IMA, factor de marginación por umbral
 *    calendar.ts       NETWORKDAYS.INTL / WORKDAY.INTL, duración de partidas
 *    apu.ts            cantidades por cuadrilla, parciales, costo unitario
 *    budget.ts         árbol WBS, GG desagregados, prorrateo, hoja resumen
 *    offer.ts          oferta SAT_APU: % GG exigido (factor k) y tipo de cambio
 *    consolidation.ts  explosión de insumos (SUMIF) y plan de abastecimiento
 *    requirement.ts    requerimiento consolidado (hoja Requerimiento de APU.xlsx)
 *    revision.ts       revisiones A/B/C, bloqueo, estados, aprobaciones
 *    scurve.ts         Curva S y valor ganado
 */
import { d, DEFAULT_ROUNDING, ROUNDING_NONE, toNum, type RoundingPolicy } from "./decimal";
import { calendarMonths, DEFAULT_WEEKEND_MASK, networkDays } from "./calendar";
import { applySupervisionProration, computeBudgetSummary, computeOverhead, computeWbs } from "./budget";
import { computeSatOffer } from "./offer";
import type { QuoteCalcInput, QuoteCalcMethod, QuoteCalcResult } from "./types";

export * from "./decimal";
export * from "./types";
export * from "./labor";
export * from "./labor-remype";
export * from "./offer";
export * from "./requirement";
export * from "./equipment";
export * from "./calendar";
export * from "./apu";
export * from "./budget";
export * from "./consolidation";
export * from "./revision";
export * from "./scurve";

/**
 * Cálculo completo de una revisión de cotización:
 *   1. Días hábiles / meses del cronograma (red de días hábiles)
 *   2. APU de cada partida y roll-up del árbol WBS → Costo Directo
 *   3. Gastos Generales desagregados (fijos + variables por plazo)
 *   4. Prorrateo de supervisión a partidas (opcional)
 *   5. Hoja resumen: CD, GG, Utilidad, Descuento, IGV, Total
 */
/** Política de redondeo de cada método: S10 a 2 decimales; SAT_APU sin redondeo intermedio (como el Excel). */
export function policyForMethod(method: QuoteCalcMethod | null | undefined): RoundingPolicy {
  return method === "SAT_APU" ? ROUNDING_NONE : DEFAULT_ROUNDING;
}

export function calculateQuote(input: QuoteCalcInput): QuoteCalcResult {
  const method = input.method ?? "S10";
  const policy = input.rounding ?? policyForMethod(method);
  const warnings: string[] = [];

  let workingDays = 0;
  let months = 0;
  if (input.startDate && input.endDate) {
    workingDays = networkDays(input.startDate, input.endDate, input.weekendMask ?? DEFAULT_WEEKEND_MASK, input.holidays ?? []);
    months = calendarMonths(input.startDate, input.endDate);
    if (workingDays <= 0) warnings.push("La fecha de fin es anterior al inicio del cronograma.");
  }

  const wbs = computeWbs(input.wbs, input.dailyHours, policy);
  warnings.push(...wbs.warnings);

  const executionDays = input.executionDays != null ? toNum(d(input.executionDays)) : null;
  const { warnings: ggWarnings, ...overhead } = computeOverhead(
    input.overheadItems,
    { workingDays: Math.max(0, workingDays), months, executionDays },
    policy,
  );
  warnings.push(...ggWarnings);

  if (method === "SAT_APU") {
    // Hoja Cotización de APU.xlsx: costos reales en S/, oferta con % GG exigido y TC
    const sat = computeSatOffer({
      rows: wbs.rows,
      byCategory: wbs.byCategory,
      directCostBase: wbs.directCostBase,
      overhead,
      markup: input.markup,
      currency: input.currency,
      exchangeRate: input.exchangeRate,
    });
    warnings.push(...sat.warnings);
    return {
      rows: wbs.rows,
      workingDays,
      months,
      executionDays: executionDays ?? workingDays,
      overhead,
      summary: sat.summary,
      offer: sat.offer,
      warnings,
    };
  }

  const summary = computeBudgetSummary({
    byCategory: wbs.byCategory,
    directCostBase: wbs.directCostBase,
    overhead,
    markup: input.markup,
    supervisionAllocation: input.supervisionAllocation,
    policy,
  });

  if (summary.proratedSupervision > 0) {
    applySupervisionProration(wbs.rows, summary.proratedSupervision, policy);
  }

  return { rows: wbs.rows, workingDays, months, ...(executionDays != null ? { executionDays } : {}), overhead, summary, warnings };
}
