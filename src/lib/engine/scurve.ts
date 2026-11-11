/**
 * Curva S y valor ganado (EVM) para órdenes de trabajo.
 *
 *   PV(t) = Σ presupuesto_tarea × díasHábiles(inicio … min(t, fin)) / díasHábiles(inicio … fin)
 *   EV(t) = Σ metrado ejecutado acumulado × costo unitario presupuestado
 *   AC(t) = Σ costo real acumulado (HH, equipos, materiales de partes diarios)
 *   SPI = EV / PV      CPI = EV / AC
 */
import { d, roundTo, safeDiv, sumD, toNum, ZERO, type Decimal, type Numeric } from "./decimal";
import { dateKey, DEFAULT_WEEKEND_MASK, networkDays, toUtcDate, type DateInput } from "./calendar";

export interface SCurveTask {
  id: string;
  plannedStart: DateInput;
  plannedEnd: DateInput;
  budgetCost: Numeric;
  plannedQty: Numeric;
}

export interface SCurveProgress {
  taskId: string;
  date: DateInput;
  executedQty: Numeric;
  actualCost: Numeric;
}

export interface SCurvePoint {
  periodDate: string;
  plannedValue: number;
  earnedValue: number;
  actualCost: number;
  plannedPct: number;
  actualPct: number;
  spi: number | null;
  cpi: number | null;
}

export function buildSCurve(input: {
  tasks: SCurveTask[];
  progress: SCurveProgress[];
  /** Fechas de corte (p. ej. cada viernes o fin de mes) */
  periods: DateInput[];
  weekendMask?: string;
  holidays?: DateInput[];
}): SCurvePoint[] {
  const mask = input.weekendMask ?? DEFAULT_WEEKEND_MASK;
  const holidays = input.holidays ?? [];
  const bac = sumD(input.tasks.map((t) => d(t.budgetCost)));
  const tasks = new Map(input.tasks.map((t) => [t.id, t]));
  const durations = new Map(
    input.tasks.map((t) => [t.id, Math.max(1, networkDays(t.plannedStart, t.plannedEnd, mask, holidays))]),
  );

  const periods = [...input.periods].map(toUtcDate).sort((a, b) => a.getTime() - b.getTime());

  return periods.map((cut) => {
    let pv: Decimal = ZERO;
    for (const t of input.tasks) {
      const start = toUtcDate(t.plannedStart);
      const end = toUtcDate(t.plannedEnd);
      if (cut < start) continue;
      const elapsed = cut >= end ? durations.get(t.id)! : Math.max(0, networkDays(start, cut, mask, holidays));
      pv = pv.plus(d(t.budgetCost).mul(Math.min(1, elapsed / durations.get(t.id)!)));
    }

    let ev: Decimal = ZERO;
    let ac: Decimal = ZERO;
    const executedByTask = new Map<string, Decimal>();
    for (const p of input.progress) {
      if (toUtcDate(p.date) > cut) continue;
      executedByTask.set(p.taskId, (executedByTask.get(p.taskId) ?? ZERO).plus(d(p.executedQty)));
      ac = ac.plus(d(p.actualCost));
    }
    for (const [taskId, qty] of executedByTask) {
      const t = tasks.get(taskId);
      if (!t) continue;
      const plannedQty = d(t.plannedQty);
      // EV acotado al presupuesto de la tarea (no se "gana" más del 100 %)
      const ratio = plannedQty.isZero() ? ZERO : Decimal_min(qty.div(plannedQty), d(1));
      ev = ev.plus(d(t.budgetCost).mul(ratio));
    }

    return {
      periodDate: dateKey(cut),
      plannedValue: toNum(roundTo(pv, 2)),
      earnedValue: toNum(roundTo(ev, 2)),
      actualCost: toNum(roundTo(ac, 2)),
      plannedPct: toNum(roundTo(safeDiv(pv, bac), 6)),
      actualPct: toNum(roundTo(safeDiv(ev, bac), 6)),
      spi: pv.isZero() ? null : toNum(roundTo(ev.div(pv), 4)),
      cpi: ac.isZero() ? null : toNum(roundTo(ev.div(ac), 4)),
    };
  });
}

function Decimal_min(a: Decimal, b: Decimal): Decimal {
  return a.lessThan(b) ? a : b;
}
