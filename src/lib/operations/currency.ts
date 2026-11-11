/**
 * Los costos de obra (kardex, partes diarios, OC recibidas) se registran en soles.
 * El presupuesto de una cotización en dólares se valoriza en soles con el tipo de
 * cambio de la cotización para que avance, CPI y desviaciones comparen lo mismo.
 * Sin tipo de cambio no se puede convertir: se usa 1 y se avisa (`missing`).
 */
export function solesRate(currency: string, exchangeRate: { toString(): string } | number | null | undefined): { rate: number; missing: boolean } {
  if (currency !== "USD") return { rate: 1, missing: false };
  const r = exchangeRate == null ? 0 : Number(exchangeRate.toString());
  return Number.isFinite(r) && r > 0 ? { rate: r, missing: false } : { rate: 1, missing: true };
}
