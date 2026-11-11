/**
 * Valuación de inventario por COSTO PROMEDIO PONDERADO (kardex valorizado).
 *
 *   Ingreso:  saldo' = saldo + q          costo' = (saldo × costo + q × c) / saldo'
 *   Salida:   saldo' = saldo − q          costo' = costo   (sale al costo promedio vigente)
 *
 * Disponible = físico − reservado (reservas ACTIVAS pendientes de entrega).
 * Isomórfico: lo usan los servicios (dentro de la transacción, con la fila de
 * stock bloqueada) y las pruebas unitarias.
 */
import { d, roundTo, toNum, type Decimal, type Numeric } from "@/lib/engine/decimal";

export const MOVEMENT_TYPES = [
  "INGRESO_COMPRA",
  "SALIDA_CAMPO",
  "TRANSFERENCIA_SALIDA",
  "TRANSFERENCIA_INGRESO",
  "DEVOLUCION_CAMPO",
  "AJUSTE_POSITIVO",
  "AJUSTE_NEGATIVO",
  "SALDO_INICIAL",
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const INBOUND_TYPES: readonly MovementType[] = ["INGRESO_COMPRA", "TRANSFERENCIA_INGRESO", "DEVOLUCION_CAMPO", "AJUSTE_POSITIVO", "SALDO_INICIAL"];

export const isInbound = (t: MovementType) => INBOUND_TYPES.includes(t);

/** Decimales: cantidades 6, costos unitarios y totales 4 (columnas de la BD). */
export const QTY_DP = 6;
export const COST_DP = 4;

export class InsufficientStockError extends Error {
  constructor(
    public readonly available: number,
    public readonly requested: number,
  ) {
    super(`Stock insuficiente: hay ${available} y se pide ${requested}.`);
    this.name = "InsufficientStockError";
  }
}

export interface StockState {
  quantity: Numeric;
  avgCost: Numeric;
}

export interface MovementResult {
  /** Costo unitario con el que se valoriza el movimiento */
  unitCost: number;
  totalCost: number;
  /** Saldo después del movimiento */
  quantity: number;
  avgCost: number;
}

/**
 * Aplica un movimiento al saldo. Los ingresos exigen su costo unitario; las
 * salidas salen al costo promedio vigente (el `unitCost` que se pase se ignora).
 */
export function applyMovement(state: StockState, mv: { type: MovementType; quantity: Numeric; unitCost?: Numeric | null }): MovementResult {
  const q = roundTo(d(mv.quantity), QTY_DP);
  if (!q.greaterThan(0)) throw new RangeError("La cantidad del movimiento debe ser mayor a 0.");
  const qty = d(state.quantity);
  const avg = d(state.avgCost);

  if (isInbound(mv.type)) {
    if (mv.unitCost == null) throw new RangeError("Los ingresos requieren costo unitario.");
    const cost = roundTo(d(mv.unitCost), COST_DP);
    if (cost.isNegative()) throw new RangeError("El costo unitario no puede ser negativo.");
    const newQty = qty.plus(q);
    const newAvg = roundTo(qty.mul(avg).plus(q.mul(cost)).div(newQty), COST_DP);
    return { unitCost: toNum(cost), totalCost: toNum(roundTo(q.mul(cost), COST_DP)), quantity: toNum(newQty), avgCost: toNum(newAvg) };
  }

  if (qty.lessThan(q)) throw new InsufficientStockError(toNum(qty), toNum(q));
  const cost = roundTo(avg, COST_DP);
  return { unitCost: toNum(cost), totalCost: toNum(roundTo(q.mul(cost), COST_DP)), quantity: toNum(qty.minus(q)), avgCost: toNum(cost) };
}

/** Pendiente de entrega de una reserva. */
export function outstanding(quantity: Numeric, issuedQty: Numeric): number {
  const r = d(quantity).minus(d(issuedQty));
  return r.greaterThan(0) ? toNum(r) : 0;
}

/** Disponible = físico − reservado (nunca negativo). */
export function available(physical: Numeric, reserved: Numeric): number {
  const r = d(physical).minus(d(reserved));
  return r.greaterThan(0) ? toNum(roundTo(r, QTY_DP)) : 0;
}

/**
 * Reparte una necesidad entre almacenes según lo libre en cada uno (en el
 * orden dado: primero el central). Devuelve solo los almacenes con cantidad.
 */
export function allocateAcross(need: Numeric, free: { warehouseId: string; free: Numeric }[]): { warehouseId: string; quantity: number }[] {
  let left: Decimal = roundTo(d(need), QTY_DP);
  const out: { warehouseId: string; quantity: number }[] = [];
  for (const w of free) {
    if (!left.greaterThan(0)) break;
    const f = d(w.free);
    if (!f.greaterThan(0)) continue;
    const take = f.lessThan(left) ? f : left;
    out.push({ warehouseId: w.warehouseId, quantity: toNum(roundTo(take, QTY_DP)) });
    left = left.minus(take);
  }
  return out;
}

/**
 * Situación de un material de la OT: requerido (explosión del presupuesto),
 * entregado neto (despachos − devoluciones) y pendiente de entrega.
 */
export function deliveryStatus(required: Numeric, delivered: Numeric) {
  const pending = d(required).minus(d(delivered));
  return {
    pending: pending.greaterThan(0) ? toNum(roundTo(pending, QTY_DP)) : 0,
    overDelivered: pending.isNegative() ? toNum(roundTo(pending.abs(), QTY_DP)) : 0,
  };
}

/** Costo unitario promedio de lo entregado a una OT (para valorizar devoluciones). */
export function averageIssueCost(issuedQty: Numeric, issuedCost: Numeric): number {
  const q = d(issuedQty);
  return q.greaterThan(0) ? toNum(roundTo(d(issuedCost).div(q), COST_DP)) : 0;
}
