/**
 * Aritmética decimal exacta para el motor de costos.
 *
 * Todo cálculo interno usa decimal.js (sin errores binarios de coma flotante);
 * las funciones públicas del motor devuelven `number` ya redondeado según la
 * política de redondeo, listo para la UI o para persistir como Prisma.Decimal
 * (`new Prisma.Decimal(n.toString())`).
 *
 * Este módulo es isomórfico: corre igual en Server Actions y en el navegador,
 * por eso el editor de APU recalcula en vivo con exactamente las mismas reglas
 * que se guardan en base de datos.
 */
import DecimalJs from "decimal.js";

export const Decimal = DecimalJs.clone({
  precision: 40,
  rounding: DecimalJs.ROUND_HALF_UP, // = ROUND() de Excel (mitad se aleja de cero)
});
export type Decimal = DecimalJs;

/** Cualquier valor numérico aceptado: number, string o Decimal (incluido Prisma.Decimal). */
export type Numeric = number | string | DecimalJs | { toFixed(dp?: number): string };

export function d(value: Numeric | null | undefined, fallback: Numeric = 0): Decimal {
  const v = value ?? fallback;
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new RangeError(`Valor numérico inválido: ${v}`);
    return new Decimal(v);
  }
  if (typeof v === "string") return new Decimal(v.trim() === "" ? "0" : v);
  return new Decimal(v.toString());
}

export const ZERO = new Decimal(0);
export const ONE = new Decimal(1);

export function sumD(values: Iterable<Decimal>): Decimal {
  let acc = ZERO;
  for (const v of values) acc = acc.plus(v);
  return acc;
}

/** Redondeo half-up a `dp` decimales; `null` = sin redondeo (paridad con Excel sin ROUND). */
export function roundTo(x: Decimal, dp: number | null): Decimal {
  return dp === null ? x : x.toDecimalPlaces(dp, Decimal.ROUND_HALF_UP);
}

export function toNum(x: Decimal): number {
  return x.toNumber();
}

/** División segura: devuelve `fallback` si el divisor es 0. */
export function safeDiv(a: Decimal, b: Decimal, fallback: Decimal = ZERO): Decimal {
  return b.isZero() ? fallback : a.div(b);
}

/**
 * Política de redondeo de resultados intermedios.
 * - ROUNDING_S10: convención de los presupuestos de obra en Perú (S10/CAPECO):
 *   cantidades a 4 decimales, precios y parciales a 2.
 * - ROUNDING_NONE: sin redondeo intermedio (paridad con hojas Excel sin ROUND).
 */
export interface RoundingPolicy {
  /** Cantidad por unidad de partida en el APU */
  quantity: number | null;
  /** Precio unitario del recurso */
  unitPrice: number | null;
  /** Parcial de cada línea del APU */
  partial: number | null;
  /** Costo unitario de la partida */
  unitCost: number | null;
  /** Totales (parcial de partida, GG, utilidad, IGV, total) */
  total: number | null;
}

export const ROUNDING_S10: RoundingPolicy = { quantity: 4, unitPrice: 2, partial: 2, unitCost: 2, total: 2 };
export const ROUNDING_NONE: RoundingPolicy = { quantity: null, unitPrice: null, partial: null, unitCost: null, total: null };
export const DEFAULT_ROUNDING = ROUNDING_S10;

/**
 * Reparte `amount` proporcionalmente a `weights` garantizando que la suma de
 * las partes redondeadas sea EXACTAMENTE `amount` (método del mayor residuo).
 * Se usa para prorratear supervisión a partidas y descuentos.
 */
export function allocateProportionally(amount: Decimal, weights: Decimal[], dp: number | null): Decimal[] {
  const totalWeight = sumD(weights);
  if (weights.length === 0) return [];
  if (totalWeight.isZero()) return weights.map(() => ZERO);
  const raw = weights.map((w) => amount.mul(w).div(totalWeight));
  if (dp === null) return raw;

  const floored = raw.map((r) => r.toDecimalPlaces(dp, Decimal.ROUND_DOWN));
  const step = new Decimal(1).div(new Decimal(10).pow(dp));
  let remainder = amount.minus(sumD(floored));
  const order = raw
    .map((r, i) => ({ i, frac: r.minus(floored[i]!) }))
    .sort((a, b) => b.frac.comparedTo(a.frac) || a.i - b.i);

  const sign = remainder.isNegative() ? -1 : 1;
  for (let k = 0; !remainder.isZero() && k < order.length * 2; k++) {
    const idx = order[k % order.length]!.i;
    floored[idx] = floored[idx]!.plus(step.mul(sign));
    remainder = remainder.minus(step.mul(sign));
  }
  return floored;
}
