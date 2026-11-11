/**
 * Cronograma por el método de la ruta crítica (CPM) sobre días hábiles.
 *
 *   Duración (días hábiles) = ceil( metrado / (rendimiento diario × cuadrillas) ), mínimo 1
 *   FS: inicio sucesora ≥ fin predecesora + 1 + desfase      SS: inicio sucesora ≥ inicio predecesora + desfase
 *   Holgura total = inicio tardío − inicio temprano   ·   crítica: holgura 0
 *
 * Se trabaja en "índices de día hábil" (0 = primer día hábil ≥ inicio del
 * proyecto) y al final se convierten a fechas con el calendario laboral
 * (máscara de fin de semana + feriados). Isomórfico y sin base de datos.
 */
import { addCalendarDays, dateKey, DEFAULT_WEEKEND_MASK, holidaySet, isWorkingDay, nextWorkingDay, taskDurationDays, type DateInput } from "./calendar";
import type { Numeric } from "./decimal";

export type DependencyKind = "FS" | "SS";

export interface ScheduleLink {
  predecessorId: string;
  type?: DependencyKind;
  lagDays?: number;
}

export interface ScheduleTaskInput {
  id: string;
  durationDays: number;
  predecessors: ScheduleLink[];
}

export interface ScheduledTask {
  id: string;
  durationDays: number;
  /** Fechas "YYYY-MM-DD" (fin inclusive) */
  start: string;
  end: string;
  earlyStart: number;
  earlyFinish: number;
  lateStart: number;
  lateFinish: number;
  totalFloat: number;
  critical: boolean;
}

export interface ScheduleResult {
  tasks: ScheduledTask[];
  start: string;
  end: string;
  /** Días hábiles del proyecto (del primer inicio al último fin) */
  workingDays: number;
  /** Ids en orden topológico */
  order: string[];
}

export class ScheduleError extends Error {
  override name = "ScheduleError";
}

/** Duración de una partida a partir del APU; sin rendimiento (precio directo) devuelve `fallback`. */
export function durationFromApu(quantity: Numeric, dailyOutput: Numeric | null | undefined, crews = 1, fallback = 1): number {
  if (dailyOutput == null || Number(dailyOutput) <= 0) return Math.max(1, fallback);
  return Math.max(1, taskDurationDays(quantity, dailyOutput, Math.max(1, crews)));
}

/** Encadena las partidas en el orden dado (cada una empieza al terminar la anterior). */
export function sequentialLinks<T extends { id: string }>(tasks: T[]): Map<string, ScheduleLink[]> {
  const out = new Map<string, ScheduleLink[]>();
  tasks.forEach((t, i) => out.set(t.id, i === 0 ? [] : [{ predecessorId: tasks[i - 1]!.id, type: "FS", lagDays: 0 }]));
  return out;
}

/** Orden topológico (Kahn). Lanza ScheduleError si hay un ciclo o una predecesora inexistente. */
function topoOrder(tasks: ScheduleTaskInput[], label: (id: string) => string): string[] {
  const ids = new Set(tasks.map((t) => t.id));
  const indeg = new Map<string, number>();
  const succ = new Map<string, string[]>();
  for (const t of tasks) {
    indeg.set(t.id, 0);
    succ.set(t.id, []);
  }
  for (const t of tasks) {
    for (const p of t.predecessors) {
      if (!ids.has(p.predecessorId)) throw new ScheduleError(`${label(t.id)}: la predecesora no pertenece al cronograma.`);
      if (p.predecessorId === t.id) throw new ScheduleError(`${label(t.id)} no puede ser su propia predecesora.`);
      indeg.set(t.id, indeg.get(t.id)! + 1);
      succ.get(p.predecessorId)!.push(t.id);
    }
  }
  // Cola estable: respeta el orden de entrada entre tareas sin dependencias entre sí
  const position = new Map(tasks.map((t, i) => [t.id, i]));
  const ready = tasks.filter((t) => indeg.get(t.id) === 0).map((t) => t.id);
  const order: string[] = [];
  while (ready.length) {
    ready.sort((a, b) => position.get(a)! - position.get(b)!);
    const id = ready.shift()!;
    order.push(id);
    for (const s of succ.get(id)!) {
      indeg.set(s, indeg.get(s)! - 1);
      if (indeg.get(s) === 0) ready.push(s);
    }
  }
  if (order.length !== tasks.length) {
    const stuck = tasks.filter((t) => !order.includes(t.id)).map((t) => label(t.id));
    throw new ScheduleError(`Las dependencias forman un ciclo: ${stuck.join(", ")}.`);
  }
  return order;
}

/** Fechas hábiles a partir de `start` (índice 0 = primer día hábil ≥ start). */
export function workingDates(start: DateInput, count: number, mask = DEFAULT_WEEKEND_MASK, holidays: DateInput[] = []): string[] {
  const hol = holidaySet(holidays);
  const out: string[] = [];
  let cur = nextWorkingDay(start, mask, holidays);
  for (let guard = 0; out.length < count && guard < count * 7 + 400; guard++) {
    if (isWorkingDay(cur, mask, hol)) out.push(dateKey(cur));
    cur = addCalendarDays(cur, 1);
  }
  return out;
}

export function scheduleProject(input: {
  tasks: ScheduleTaskInput[];
  start: DateInput;
  weekendMask?: string;
  holidays?: DateInput[];
  /** Nombre legible para los mensajes de error (p. ej. el código de la partida) */
  label?: (id: string) => string;
}): ScheduleResult {
  const label = input.label ?? ((id: string) => id);
  const mask = input.weekendMask ?? DEFAULT_WEEKEND_MASK;
  const holidays = input.holidays ?? [];
  if (input.tasks.length === 0) {
    const s = dateKey(nextWorkingDay(input.start, mask, holidays));
    return { tasks: [], start: s, end: s, workingDays: 0, order: [] };
  }
  for (const t of input.tasks) {
    if (!Number.isInteger(t.durationDays) || t.durationDays < 1) throw new ScheduleError(`${label(t.id)}: la duración debe ser un entero de al menos 1 día.`);
    for (const p of t.predecessors) {
      if (!Number.isInteger(p.lagDays ?? 0) || Math.abs(p.lagDays ?? 0) > 365) throw new ScheduleError(`${label(t.id)}: el desfase debe ser un entero entre −365 y 365 días.`);
    }
  }
  const order = topoOrder(input.tasks, label);
  const byId = new Map(input.tasks.map((t) => [t.id, t]));

  // Pasada hacia adelante
  const es = new Map<string, number>();
  const ef = new Map<string, number>();
  for (const id of order) {
    const t = byId.get(id)!;
    let start = 0;
    for (const p of t.predecessors) {
      const lag = p.lagDays ?? 0;
      const candidate = (p.type ?? "FS") === "SS" ? es.get(p.predecessorId)! + lag : ef.get(p.predecessorId)! + 1 + lag;
      start = Math.max(start, candidate);
    }
    es.set(id, start);
    ef.set(id, start + t.durationDays - 1);
  }
  const projectEnd = Math.max(...ef.values());

  // Pasada hacia atrás
  const successors = new Map<string, { id: string; link: ScheduleLink }[]>(input.tasks.map((t) => [t.id, []]));
  for (const t of input.tasks) for (const p of t.predecessors) successors.get(p.predecessorId)!.push({ id: t.id, link: p });
  const ls = new Map<string, number>();
  const lf = new Map<string, number>();
  for (const id of [...order].reverse()) {
    const t = byId.get(id)!;
    let finish = projectEnd;
    for (const s of successors.get(id)!) {
      const lag = s.link.lagDays ?? 0;
      const candidate = (s.link.type ?? "FS") === "SS" ? ls.get(s.id)! - lag + t.durationDays - 1 : ls.get(s.id)! - 1 - lag;
      finish = Math.min(finish, candidate);
    }
    lf.set(id, finish);
    ls.set(id, finish - t.durationDays + 1);
  }

  const dates = workingDates(input.start, projectEnd + 1, mask, holidays);
  const at = (i: number) => dates[Math.max(0, Math.min(i, dates.length - 1))]!;
  const tasks = input.tasks.map<ScheduledTask>((t) => {
    const float = ls.get(t.id)! - es.get(t.id)!;
    return {
      id: t.id,
      durationDays: t.durationDays,
      start: at(es.get(t.id)!),
      end: at(ef.get(t.id)!),
      earlyStart: es.get(t.id)!,
      earlyFinish: ef.get(t.id)!,
      lateStart: ls.get(t.id)!,
      lateFinish: lf.get(t.id)!,
      totalFloat: float,
      critical: float === 0,
    };
  });
  return { tasks, start: at(0), end: at(projectEnd), workingDays: projectEnd + 1, order };
}
