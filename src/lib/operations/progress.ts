/**
 * Indicadores de avance de una Orden de Trabajo (línea base = presupuesto adjudicado).
 *
 *   Avance de partida  = ejecutado / metrado presupuestado
 *   Valor ganado (EV)  = Σ min(ejecutado, metrado) × costo unitario presupuestado
 *   Avance físico      = EV / costo directo presupuestado
 *   CPI                = EV / costo real incurrido (AC)      > 1: bajo presupuesto
 *   HH ganadas         = Σ min(ejecutado, metrado) / metrado × HH presupuestadas
 *   Rendimiento HH     = HH ganadas / HH reales              > 1: más productivo que lo cotizado
 *
 * Isomórfico y sin base de datos (lo usan la consulta del panel y las pruebas).
 */
import { d, roundTo, safeDiv, sumD, toNum, ZERO, type Numeric } from "@/lib/engine/decimal";

export interface TaskBaseline {
  wbsItemId: string;
  plannedQty: Numeric;
  plannedLaborHours: Numeric;
  plannedCost: Numeric;
}

export interface TaskActuals {
  executedQty?: Numeric;
  actualHours?: Numeric;
  actualCost?: Numeric;
}

export interface TaskProgress {
  wbsItemId: string;
  plannedQty: number;
  executedQty: number;
  /** Fracción (puede superar 1 si se ejecutó más de lo presupuestado) */
  progress: number;
  plannedHours: number;
  actualHours: number;
  plannedCost: number;
  actualCost: number;
  earnedValue: number;
  earnedHours: number;
  overrun: boolean;
}

export interface WorkOrderProgress {
  tasks: TaskProgress[];
  plannedCost: number;
  earnedValue: number;
  /** Costo real total, incluido lo no imputado a una partida */
  actualCost: number;
  /** Costo real sin partida asignada (gastos comunes de la OT) */
  unassignedCost: number;
  physicalProgress: number;
  cpi: number | null;
  plannedHours: number;
  actualHours: number;
  unassignedHours: number;
  earnedHours: number;
  hoursPerformance: number | null;
  /** Desviación de costo = EV − AC (negativa: sobrecosto) */
  costVariance: number;
}

const r2 = (x: ReturnType<typeof d>) => toNum(roundTo(x, 2));
const r4 = (x: ReturnType<typeof d>) => toNum(roundTo(x, 4));

export function workOrderProgress(
  baseline: TaskBaseline[],
  actuals: Map<string, TaskActuals>,
  unassigned: { cost?: Numeric; hours?: Numeric } = {},
): WorkOrderProgress {
  const tasks = baseline.map<TaskProgress>((t) => {
    const a = actuals.get(t.wbsItemId) ?? {};
    const planned = d(t.plannedQty);
    const executed = d(a.executedQty);
    const capped = executed.greaterThan(planned) ? planned : executed;
    const share = safeDiv(capped, planned);
    return {
      wbsItemId: t.wbsItemId,
      plannedQty: toNum(planned),
      executedQty: toNum(executed),
      progress: r4(safeDiv(executed, planned)),
      plannedHours: r4(d(t.plannedLaborHours)),
      actualHours: r4(d(a.actualHours)),
      plannedCost: r2(d(t.plannedCost)),
      actualCost: r2(d(a.actualCost)),
      earnedValue: r2(share.mul(d(t.plannedCost))),
      earnedHours: r4(share.mul(d(t.plannedLaborHours))),
      overrun: planned.greaterThan(0) && executed.greaterThan(planned),
    };
  });

  const plannedCost = sumD(tasks.map((t) => d(t.plannedCost)));
  const earnedValue = sumD(tasks.map((t) => d(t.earnedValue)));
  const unassignedCost = d(unassigned.cost);
  const unassignedHours = d(unassigned.hours);
  const actualCost = sumD(tasks.map((t) => d(t.actualCost))).plus(unassignedCost);
  const plannedHours = sumD(tasks.map((t) => d(t.plannedHours)));
  const actualHours = sumD(tasks.map((t) => d(t.actualHours))).plus(unassignedHours);
  const earnedHours = sumD(tasks.map((t) => d(t.earnedHours)));

  return {
    tasks,
    plannedCost: r2(plannedCost),
    earnedValue: r2(earnedValue),
    actualCost: r2(actualCost),
    unassignedCost: r2(unassignedCost),
    physicalProgress: r4(safeDiv(earnedValue, plannedCost)),
    cpi: actualCost.greaterThan(0) ? r4(earnedValue.div(actualCost)) : null,
    plannedHours: r4(plannedHours),
    actualHours: r4(actualHours),
    unassignedHours: r4(unassignedHours),
    earnedHours: r4(earnedHours),
    hoursPerformance: actualHours.greaterThan(0) ? r4(earnedHours.div(actualHours)) : null,
    costVariance: r2(earnedValue.minus(actualCost)),
  };
}

/** Suma por clave (acumula costos/horas/cantidades de varias fuentes). */
export function addTo(map: Map<string, TaskActuals>, key: string, field: keyof TaskActuals, value: Numeric) {
  const cur = map.get(key) ?? {};
  cur[field] = toNum(d(cur[field] ?? ZERO).plus(d(value)));
  map.set(key, cur);
}
