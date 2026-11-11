/**
 * Red de días hábiles (equivalente a NETWORKDAYS.INTL / WORKDAY.INTL de Excel).
 *
 * Todas las fechas se tratan como fechas de calendario en UTC (sin hora), para
 * que el resultado no dependa de la zona horaria del servidor o del navegador.
 * Máscara de no laborables: 7 caracteres Lun→Dom, "1" = no laborable.
 *   "0000011" = Lun–Vie   ·   "0000001" = Lun–Sáb (obra típica)   ·   "0000000" = 7×7
 */
import { d, toNum, type Numeric } from "./decimal";

const MS_PER_DAY = 86_400_000;
export const DEFAULT_WEEKEND_MASK = "0000001";

export type DateInput = Date | string;

/** Normaliza a medianoche UTC. Acepta "YYYY-MM-DD" o Date. */
export function toUtcDate(value: DateInput): Date {
  if (typeof value === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (!m) throw new RangeError(`Fecha inválida: ${value}`);
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  }
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

export function dateKey(value: DateInput): string {
  return toUtcDate(value).toISOString().slice(0, 10);
}

export function addCalendarDays(value: DateInput, days: number): Date {
  return new Date(toUtcDate(value).getTime() + days * MS_PER_DAY);
}

function validateMask(mask: string) {
  if (!/^[01]{7}$/.test(mask)) throw new RangeError(`Máscara de fin de semana inválida: "${mask}"`);
  if (mask === "1111111") throw new RangeError("La máscara no puede marcar los 7 días como no laborables");
}

/** Índice Lun=0 … Dom=6 */
function weekdayIndex(date: Date): number {
  return (date.getUTCDay() + 6) % 7;
}

export function isWorkingDay(date: DateInput, mask = DEFAULT_WEEKEND_MASK, holidays: Set<string> = new Set()): boolean {
  const dt = toUtcDate(date);
  return mask[weekdayIndex(dt)] === "0" && !holidays.has(dateKey(dt));
}

export function holidaySet(holidays: DateInput[] = []): Set<string> {
  return new Set(holidays.map(dateKey));
}

/**
 * NETWORKDAYS.INTL: días hábiles entre `start` y `end`, AMBOS inclusive.
 * Si start > end devuelve el valor negativo (igual que Excel).
 */
export function networkDays(start: DateInput, end: DateInput, mask = DEFAULT_WEEKEND_MASK, holidays: DateInput[] = []): number {
  validateMask(mask);
  let a = toUtcDate(start);
  let b = toUtcDate(end);
  let sign = 1;
  if (a > b) {
    [a, b] = [b, a];
    sign = -1;
  }
  const hol = holidaySet(holidays);
  const totalDays = Math.round((b.getTime() - a.getTime()) / MS_PER_DAY) + 1;
  const workPerWeek = [...mask].filter((c) => c === "0").length;

  // Semanas completas en O(1); el resto día a día.
  const fullWeeks = Math.floor(totalDays / 7);
  let count = fullWeeks * workPerWeek;
  const startIdx = weekdayIndex(a);
  for (let i = 0; i < totalDays % 7; i++) {
    if (mask[(startIdx + i) % 7] === "0") count++;
  }
  // Feriados que caen en día laborable dentro del rango
  for (const key of hol) {
    const h = toUtcDate(key);
    if (h >= a && h <= b && mask[weekdayIndex(h)] === "0") count--;
  }
  return count * sign;
}

/**
 * WORKDAY.INTL: fecha resultante de avanzar `days` días hábiles desde `start`
 * (excluye `start`). `days` negativo retrocede.
 */
export function workday(start: DateInput, days: number, mask = DEFAULT_WEEKEND_MASK, holidays: DateInput[] = []): Date {
  validateMask(mask);
  const hol = holidaySet(holidays);
  let current = toUtcDate(start);
  const step = days >= 0 ? 1 : -1;
  let remaining = Math.abs(Math.trunc(days));
  while (remaining > 0) {
    current = addCalendarDays(current, step);
    if (isWorkingDay(current, mask, hol)) remaining--;
  }
  return current;
}

/** Primer día hábil ≥ `date`. */
export function nextWorkingDay(date: DateInput, mask = DEFAULT_WEEKEND_MASK, holidays: DateInput[] = []): Date {
  const hol = holidaySet(holidays);
  let current = toUtcDate(date);
  for (let i = 0; i < 366 && !isWorkingDay(current, mask, hol); i++) current = addCalendarDays(current, 1);
  return current;
}

/**
 * Duración de una partida en días hábiles:
 *   ceil( metrado / (rendimiento × n° cuadrillas) ),  mínimo 1 si hay metrado.
 */
export function taskDurationDays(quantity: Numeric, dailyOutput: Numeric, crews: Numeric = 1): number {
  const q = d(quantity);
  const capacity = d(dailyOutput).mul(d(crews));
  if (q.lessThanOrEqualTo(0)) return 0;
  if (capacity.lessThanOrEqualTo(0)) throw new RangeError("El rendimiento y las cuadrillas deben ser mayores a 0");
  return Math.max(1, toNum(q.div(capacity).ceil()));
}

/** Programa una tarea: inicio = primer día hábil ≥ start; fin inclusive. */
export function scheduleTask(start: DateInput, durationDays: number, mask = DEFAULT_WEEKEND_MASK, holidays: DateInput[] = []) {
  const s = nextWorkingDay(start, mask, holidays);
  const e = durationDays <= 1 ? s : workday(s, durationDays - 1, mask, holidays);
  return { start: s, end: e };
}

/** Meses de calendario (días corridos / 30) — base de GG con unidad "mes". */
export function calendarMonths(start: DateInput, end: DateInput): number {
  const days = Math.round((toUtcDate(end).getTime() - toUtcDate(start).getTime()) / MS_PER_DAY) + 1;
  return Math.max(0, days) / 30;
}
