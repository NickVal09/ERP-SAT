/**
 * Semáforo de stock de un material frente a lo que requiere la cotización:
 *   🟢 En stock       disponible ≥ requerido
 *   🟡 Stock parcial  0 < disponible < requerido (falta la diferencia)
 *   🔴 Por comprar    disponible = 0 (falta todo lo requerido)
 * Disponible = stock físico − reservas activas de OTRAS órdenes de trabajo
 * (+ lo ya entregado a la obra de este proyecto), igual que la pestaña Insumos.
 */

export type StockState = "EN_STOCK" | "PARCIAL" | "SIN_STOCK";

export interface MaterialStock {
  /** Stock físico en almacenes activos */
  physical: number;
  /** Disponible para este proyecto */
  available: number;
}

export interface StockStatus {
  state: StockState;
  /** Cantidad a solicitar a Logística = máx(0, requerido − disponible) */
  shortfall: number;
}

const EPS = 1e-9;

export function stockStatus(required: number, available: number): StockStatus {
  const req = Math.max(0, required);
  const avail = Math.max(0, available);
  if (avail + EPS >= req) return { state: "EN_STOCK", shortfall: 0 };
  return { state: avail > EPS ? "PARCIAL" : "SIN_STOCK", shortfall: req - avail };
}

export const STOCK_STATE_LABEL: Record<StockState, string> = {
  EN_STOCK: "En stock",
  PARCIAL: "Stock parcial",
  SIN_STOCK: "Por comprar",
};

/** Clases del punto y del texto del semáforo (verde / ámbar / rojo). */
export const STOCK_STATE_CLASS: Record<StockState, { dot: string; text: string }> = {
  EN_STOCK: { dot: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-300" },
  PARCIAL: { dot: "bg-amber-500", text: "text-amber-700 dark:text-amber-300" },
  SIN_STOCK: { dot: "bg-red-500", text: "text-red-700 dark:text-red-300" },
};
