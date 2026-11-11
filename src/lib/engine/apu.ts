/**
 * Análisis de Precios Unitarios (APU).
 *
 *   CUADRILLA      Cantidad = (Jornada / Rendimiento) × Cuadrilla     [hh/und, hm/und]
 *                  (los equipos usan el rendimiento E.Q. si se indica; si no, el de M.O.)
 *   CANTIDAD_FIJA  Cantidad = cantidad × (1 + % desperdicio)          [und/und]
 *   PORCENTAJE     Parcial  = % × Σ parciales de la categoría base    [p. ej. 3 % MO]
 *
 *   Parcial            = Cantidad × Precio unitario
 *   Costo Unitario     = Σ MO + Σ Materiales + Σ Equipos + Σ Subcontratos
 *
 * Las líneas PORCENTAJE se evalúan después de las demás (dependen de sus
 * parciales) y no pueden encadenarse entre sí.
 */
import { d, DEFAULT_ROUNDING, ONE, roundTo, sumD, toNum, ZERO, type Decimal, type Numeric, type RoundingPolicy } from "./decimal";
import {
  emptyCategoryAmounts,
  RESOURCE_CATEGORIES,
  type ApuInput,
  type ApuLineInput,
  type ApuLineResult,
  type ApuResult,
  type ResourceCategory,
} from "./types";

/** Jornada válida de una partida (h/día), igual que en la hoja Personal: de 1 a 24 h. */
export const DAILY_HOURS_MIN = 1;
export const DAILY_HOURS_MAX = 24;
export const DAILY_HOURS_MESSAGE = `La jornada debe estar entre ${DAILY_HOURS_MIN} y ${DAILY_HOURS_MAX} h/día.`;

/** null si la jornada es válida; si no, el motivo. */
export function dailyHoursError(hours: number): string | null {
  return Number.isFinite(hours) && hours >= DAILY_HOURS_MIN && hours <= DAILY_HOURS_MAX ? null : DAILY_HOURS_MESSAGE;
}

/** Cantidad por unidad de partida para recursos con cuadrilla: (Jornada / Rendimiento) × Cuadrilla */
export function crewQuantity(dailyHours: Numeric, dailyOutput: Numeric, crew: Numeric): Decimal {
  const output = d(dailyOutput);
  if (output.lessThanOrEqualTo(0)) return ZERO;
  return d(dailyHours).div(output).mul(d(crew));
}

/** Rendimiento necesario para lograr una cantidad objetivo (despeje inverso de la fórmula). */
export function dailyOutputFromQuantity(dailyHours: Numeric, crew: Numeric, quantityPerUnit: Numeric): number {
  const q = d(quantityPerUnit);
  if (q.lessThanOrEqualTo(0)) return 0;
  return toNum(d(dailyHours).mul(d(crew)).div(q));
}

const CREW_CATEGORIES: ResourceCategory[] = ["MANO_DE_OBRA", "EQUIPO_HERRAMIENTA"];

interface LineCalc {
  line: ApuLineInput;
  quantity: Decimal;
  unitPrice: Decimal;
  partial: Decimal;
}

export function computeApu(input: ApuInput, policy: RoundingPolicy = DEFAULT_ROUNDING): ApuResult {
  const warnings: string[] = [];
  const dailyOutput = d(input.dailyOutput);
  const equipmentOutput = input.equipmentDailyOutput == null ? dailyOutput : d(input.equipmentDailyOutput);
  const dailyHours = d(input.dailyHours);

  if (dailyHours.lessThanOrEqualTo(0)) warnings.push("La jornada debe ser mayor a 0 h.");
  else if (dailyHours.greaterThan(DAILY_HOURS_MAX)) warnings.push(`La jornada (${dailyHours.toString()} h) supera ${DAILY_HOURS_MAX} h/día.`);
  const crewLines = input.lines.filter((l) => l.quantityMode === "CUADRILLA");
  if (crewLines.some((l) => l.category !== "EQUIPO_HERRAMIENTA") && dailyOutput.lessThanOrEqualTo(0)) {
    warnings.push("Rendimiento = 0: las líneas por cuadrilla quedan en 0.");
  } else if (crewLines.some((l) => l.category === "EQUIPO_HERRAMIENTA") && equipmentOutput.lessThanOrEqualTo(0)) {
    warnings.push("Rendimiento de equipos = 0: las líneas de equipo por cuadrilla quedan en 0.");
  }

  const calc = new Map<string, LineCalc>();

  // Pasada 1 — líneas con cantidad propia
  for (const line of input.lines) {
    if (line.quantityMode === "PORCENTAJE") continue;
    const unitPrice = roundTo(d(line.unitPrice), policy.unitPrice);
    let quantity: Decimal;

    if (line.quantityMode === "CUADRILLA") {
      if (!CREW_CATEGORIES.includes(line.category)) {
        warnings.push(`Línea ${line.id}: el modo CUADRILLA solo aplica a mano de obra y equipos.`);
      }
      const output = line.category === "EQUIPO_HERRAMIENTA" ? equipmentOutput : dailyOutput;
      quantity = crewQuantity(dailyHours, output, d(line.crew));
    } else {
      quantity = d(line.quantity).mul(ONE.plus(d(line.wastePct)));
    }

    if (quantity.isNegative()) warnings.push(`Línea ${line.id}: cantidad negativa.`);
    quantity = roundTo(quantity, policy.quantity);
    calc.set(line.id, { line, quantity, unitPrice, partial: roundTo(quantity.mul(unitPrice), policy.partial) });
  }

  // Bases por categoría para las líneas porcentuales
  const baseByCategory = new Map<ResourceCategory, Decimal>(RESOURCE_CATEGORIES.map((c) => [c, ZERO]));
  for (const c of calc.values()) {
    baseByCategory.set(c.line.category, baseByCategory.get(c.line.category)!.plus(c.partial));
  }

  // Pasada 2 — líneas PORCENTAJE (p. ej. herramientas manuales 3 % MO)
  for (const line of input.lines) {
    if (line.quantityMode !== "PORCENTAJE") continue;
    const baseCat = line.percentBase ?? "MANO_DE_OBRA";
    const base = roundTo(baseByCategory.get(baseCat) ?? ZERO, policy.unitPrice);
    const pct = d(line.percent);
    if (line.percent == null) warnings.push(`Línea ${line.id}: falta el porcentaje.`);
    calc.set(line.id, { line, quantity: pct, unitPrice: base, partial: roundTo(base.mul(pct), policy.partial) });
  }

  const lines: ApuLineResult[] = input.lines.map((line) => {
    const c = calc.get(line.id)!;
    return {
      id: line.id,
      resourceId: line.resourceId,
      category: line.category,
      quantityMode: line.quantityMode,
      quantity: toNum(c.quantity),
      unitPrice: toNum(c.unitPrice),
      partial: toNum(c.partial),
    };
  });

  const byCategory = emptyCategoryAmounts();
  for (const cat of RESOURCE_CATEGORIES) {
    byCategory[cat] = toNum(sumD([...calc.values()].filter((c) => c.line.category === cat).map((c) => c.partial)));
  }

  const unitCost = roundTo(sumD([...calc.values()].map((c) => c.partial)), policy.unitCost);
  const laborHoursPerUnit = sumD(
    [...calc.values()]
      .filter((c) => c.line.category === "MANO_DE_OBRA" && c.line.quantityMode !== "PORCENTAJE")
      .map((c) => c.quantity),
  );

  return { lines, byCategory, unitCost: toNum(unitCost), laborHoursPerUnit: toNum(laborHoursPerUnit), warnings };
}
