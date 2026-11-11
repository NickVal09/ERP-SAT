/**
 * Curva S de la OT: línea base contractual (PV) vs. valor ganado (EV) y costo real (AC).
 *
 *   PV(t) = costo presupuestado de la línea base distribuido en los días hábiles de cada partida
 *   EV(t) = Σ min(metrado aprobado acumulado, metrado) / metrado × costo presupuestado
 *   AC(t) = costo real acumulado (MO y equipos de partes aprobados, materiales del kardex, servicios)
 *   SV = EV − PV   CV = EV − AC   SPI = EV / PV   CPI = EV / AC   EAC = BAC / CPI   VAC = BAC − EAC
 *
 * Solo los partes APROBADOS mueven el EV: la aprobación del residente o del
 * gerente técnico es la que "formaliza" el avance. Isomórfico (sin base de datos).
 */
import { addCalendarDays, dateKey, DEFAULT_WEEKEND_MASK, toUtcDate, type DateInput } from "@/lib/engine/calendar";
import { d, roundTo, toNum } from "@/lib/engine/decimal";
import { buildSCurve } from "@/lib/engine/scurve";

export interface BaselineTaskInput {
  id: string;
  start: string;
  end: string;
  cost: number;
  qty: number;
}

export interface EvmPoint {
  date: string;
  pv: number;
  /** null después de la fecha de corte */
  ev: number | null;
  ac: number | null;
  pvPct: number;
  evPct: number | null;
}

export interface EvmIndicators {
  date: string;
  bac: number;
  pv: number;
  ev: number;
  ac: number;
  plannedPct: number;
  earnedPct: number;
  sv: number;
  cv: number;
  spi: number | null;
  cpi: number | null;
  eac: number | null;
  vac: number | null;
}

export interface EvmSeries {
  points: EvmPoint[];
  /** "day" o "week" según la extensión del proyecto */
  step: "day" | "week";
  indicators: EvmIndicators;
}

const r2 = (n: number) => toNum(roundTo(d(n), 2));
const MAX_DAILY_POINTS = 240;

export function earnedValueSeries(input: {
  baseline: BaselineTaskInput[];
  progress: { taskId: string; date: string; qty: number }[];
  costs: { date: string; amount: number }[];
  /** Fecha de corte (hoy) */
  cutoff: string;
  weekendMask?: string;
  holidays?: DateInput[];
}): EvmSeries {
  const mask = input.weekendMask ?? DEFAULT_WEEKEND_MASK;
  const holidays = input.holidays ?? [];
  const tasks = input.baseline.map((t) => ({ id: t.id, plannedStart: t.start, plannedEnd: t.end, budgetCost: t.cost, plannedQty: t.qty }));
  const progress = [
    ...input.progress.map((p) => ({ taskId: p.taskId, date: p.date, executedQty: p.qty, actualCost: 0 })),
    ...input.costs.map((c) => ({ taskId: "", date: c.date, executedQty: 0, actualCost: c.amount })),
  ];
  const bac = r2(input.baseline.reduce((s, t) => s + t.cost, 0));

  // Rango: desde el inicio de la línea base (o el primer registro) hasta el fin o el corte, lo que sea mayor
  const dates = [...input.baseline.flatMap((t) => [t.start, t.end]), ...progress.map((p) => p.date)];
  if (dates.length === 0) dates.push(input.cutoff);
  const first = dates.reduce((a, b) => (a < b ? a : b));
  const lastData = dates.reduce((a, b) => (a > b ? a : b));
  const last = lastData > input.cutoff ? lastData : input.cutoff;
  const from = toUtcDate(first);
  // Un día antes del inicio: la curva arranca en cero
  const start = addCalendarDays(from, -1);
  const span = Math.round((toUtcDate(last).getTime() - start.getTime()) / 86_400_000);
  const step: "day" | "week" = span > MAX_DAILY_POINTS ? "week" : "day";
  const periods: string[] = [];
  for (let i = 0; i <= span; i += step === "day" ? 1 : 7) periods.push(dateKey(addCalendarDays(start, i)));
  if (periods[periods.length - 1] !== last) periods.push(last);
  if (input.cutoff >= periods[0]! && !periods.includes(input.cutoff)) periods.push(input.cutoff);
  periods.sort();

  const curve = buildSCurve({ tasks, progress, periods, weekendMask: mask, holidays });
  const points: EvmPoint[] = curve.map((p) => {
    const future = p.periodDate > input.cutoff;
    return {
      date: p.periodDate,
      pv: p.plannedValue,
      ev: future ? null : p.earnedValue,
      ac: future ? null : p.actualCost,
      pvPct: p.plannedPct,
      evPct: future ? null : p.actualPct,
    };
  });

  const atCut = buildSCurve({ tasks, progress, periods: [input.cutoff], weekendMask: mask, holidays })[0]!;
  const cpi = atCut.actualCost > 0 ? toNum(roundTo(d(atCut.earnedValue).div(atCut.actualCost), 4)) : null;
  const eac = cpi && cpi > 0 ? r2(bac / cpi) : null;
  return {
    points,
    step,
    indicators: {
      date: input.cutoff,
      bac,
      pv: atCut.plannedValue,
      ev: atCut.earnedValue,
      ac: atCut.actualCost,
      plannedPct: atCut.plannedPct,
      earnedPct: atCut.actualPct,
      sv: r2(atCut.earnedValue - atCut.plannedValue),
      cv: r2(atCut.earnedValue - atCut.actualCost),
      spi: atCut.plannedValue > 0 ? toNum(roundTo(d(atCut.earnedValue).div(atCut.plannedValue), 4)) : null,
      cpi,
      eac,
      vac: eac == null ? null : r2(bac - eac),
    },
  };
}
