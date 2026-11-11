import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { dateKey, DEFAULT_WEEKEND_MASK, networkDays, nextWorkingDay } from "@/lib/engine/calendar";
import { durationFromApu, scheduleProject, ScheduleError, sequentialLinks, type ScheduleLink } from "@/lib/engine/schedule";
import { todayInLima } from "@/lib/quotes/new-quote";
import { BusinessError, toFailure } from "@/server/quotes/budget.service";
import { isWorkOrderClosed } from "@/lib/operations/work-order-status";

/**
 * Cronograma de la OT (Gantt) y su línea base contractual.
 *
 *   Adjudicación ──► duración de cada partida = metrado / (rendimiento APU × cuadrillas)
 *                ──► partidas encadenadas fin-inicio en el orden del presupuesto
 *                ──► fechas con el calendario laboral de la cotización (domingos y feriados)
 *                ──► Línea Base Contractual v1 (inmutable)
 *   Reprogramar  ──► cambia cuadrillas, duraciones y predecesoras de las fechas VIGENTES;
 *                    la línea base no cambia (la Curva S planificada se mide contra ella).
 */

type Tx = Prisma.TransactionClient;
type Db = Tx | typeof prisma;
type Failure = { ok: false; error: string };
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (dt: Date) => dt.toISOString().slice(0, 10);

export interface WorkCalendarInfo {
  id: string | null;
  name: string | null;
  weekendMask: string;
  holidays: { date: string; name: string }[];
}

/** Calendario del cronograma: el de la OT, si no el de la cotización, si no el predeterminado. */
export async function workOrderCalendar(db: Db, workOrderId: string): Promise<WorkCalendarInfo> {
  const wo = await db.workOrder.findUnique({ where: { id: workOrderId }, select: { calendarId: true, quote: { select: { calendarId: true } } } });
  const id = wo?.calendarId ?? wo?.quote?.calendarId ?? null;
  const cal =
    (id ? await db.workCalendar.findUnique({ where: { id }, include: { holidays: { orderBy: { date: "asc" } } } }) : null) ??
    (await db.workCalendar.findFirst({ where: { isDefault: true }, include: { holidays: { orderBy: { date: "asc" } } } }));
  if (!cal) return { id: null, name: null, weekendMask: DEFAULT_WEEKEND_MASK, holidays: [] };
  return { id: cal.id, name: cal.name, weekendMask: cal.weekendMask, holidays: cal.holidays.map((h) => ({ date: iso(h.date), name: h.name })) };
}

async function tasksWithLinks(db: Db, workOrderId: string) {
  return db.workOrderTask.findMany({
    where: { workOrderId },
    orderBy: [{ sortOrder: "asc" }],
    select: {
      id: true, wbsItemId: true, sortOrder: true, plannedQty: true, plannedCost: true, dailyOutput: true, crews: true, durationDays: true,
      plannedStart: true, plannedEnd: true,
      wbsItem: { select: { code: true, description: true, unit: { select: { code: true } } } },
      predecessors: { select: { predecessorId: true, type: true, lagDays: true } },
    },
  });
}

/** Programa las partidas de la OT con sus dependencias actuales y guarda las fechas vigentes. */
export async function planWorkOrderTx(tx: Tx, workOrderId: string, startIso: string) {
  const cal = await workOrderCalendar(tx, workOrderId);
  const tasks = await tasksWithLinks(tx, workOrderId);
  const codes = new Map(tasks.map((t) => [t.id, t.wbsItem.code]));
  let result;
  try {
    result = scheduleProject({
      tasks: tasks.map((t) => ({
        id: t.id,
        durationDays: t.durationDays,
        predecessors: t.predecessors.map((p) => ({ predecessorId: p.predecessorId, type: p.type, lagDays: p.lagDays })),
      })),
      start: startIso,
      weekendMask: cal.weekendMask,
      holidays: cal.holidays.map((h) => h.date),
      label: (id) => `Partida ${codes.get(id) ?? id}`,
    });
  } catch (e) {
    if (e instanceof ScheduleError) throw new BusinessError(e.message);
    throw e;
  }
  for (const t of result.tasks) {
    await tx.workOrderTask.update({ where: { id: t.id }, data: { plannedStart: day(t.start), plannedEnd: day(t.end) } });
  }
  return { ...result, calendar: cal };
}

/** Fija una nueva versión de la línea base con la programación vigente (la primera es la contractual). */
export async function fixBaselineTx(tx: Tx, workOrderId: string, userId: string, notes: string | null) {
  const cal = await workOrderCalendar(tx, workOrderId);
  const tasks = await tasksWithLinks(tx, workOrderId);
  if (tasks.length === 0) throw new BusinessError("La OT no tiene partidas que programar.");
  if (tasks.some((t) => !t.plannedStart || !t.plannedEnd)) throw new BusinessError("Primero programe el cronograma (hay partidas sin fechas).");
  const start = tasks.reduce((a, t) => (t.plannedStart! < a ? t.plannedStart! : a), tasks[0]!.plannedStart!);
  const end = tasks.reduce((a, t) => (t.plannedEnd! > a ? t.plannedEnd! : a), tasks[0]!.plannedEnd!);
  const last = await tx.scheduleBaseline.findFirst({ where: { workOrderId }, orderBy: { version: "desc" }, select: { version: true } });
  const codes = new Map(tasks.map((t) => [t.id, t.wbsItem.code]));
  const s = iso(start);
  const e = iso(end);
  const baseline = await tx.scheduleBaseline.create({
    data: {
      workOrderId,
      version: (last?.version ?? 0) + 1,
      calendarName: cal.name,
      weekendMask: cal.weekendMask,
      holidays: cal.holidays.filter((h) => h.date >= s && h.date <= e) as unknown as Prisma.InputJsonValue,
      startDate: start,
      endDate: end,
      workingDays: networkDays(s, e, cal.weekendMask, cal.holidays.map((h) => h.date)),
      budgetCost: tasks.reduce((sum, t) => sum.plus(t.plannedCost), new Prisma.Decimal(0)),
      notes,
      fixedById: userId,
      tasks: {
        create: tasks.map((t) => ({
          wbsItemId: t.wbsItemId,
          sortOrder: t.sortOrder,
          code: t.wbsItem.code,
          description: t.wbsItem.description,
          unit: t.wbsItem.unit?.code ?? null,
          plannedQty: t.plannedQty,
          dailyOutput: t.dailyOutput,
          crews: t.crews,
          durationDays: t.durationDays,
          plannedStart: t.plannedStart!,
          plannedEnd: t.plannedEnd!,
          plannedCost: t.plannedCost,
          predecessors: t.predecessors.map((p) => codes.get(p.predecessorId)!).filter(Boolean),
        })),
      },
    },
  });
  return baseline;
}

/**
 * Al adjudicar: duraciones desde el APU, partidas encadenadas en el orden del
 * presupuesto, fechas con el calendario y Línea Base Contractual v1.
 */
export async function initScheduleTx(tx: Tx, workOrderId: string, quote: { id: string; startDate: Date | null }, userId: string) {
  const [tasks, apus] = await Promise.all([
    tx.workOrderTask.findMany({ where: { workOrderId }, orderBy: { sortOrder: "asc" }, select: { id: true, wbsItemId: true, plannedQty: true, wbsItem: { select: { crews: true } } } }),
    tx.apuHeader.findMany({ where: { wbsItem: { quoteId: quote.id } }, select: { wbsItemId: true, dailyOutput: true } }),
  ]);
  const output = new Map(apus.map((a) => [a.wbsItemId, a.dailyOutput]));
  for (const t of tasks) {
    const dailyOutput = output.get(t.wbsItemId) ?? null;
    const crews = Math.max(1, t.wbsItem.crews);
    await tx.workOrderTask.update({
      where: { id: t.id },
      data: { dailyOutput, crews, durationDays: durationFromApu(t.plannedQty.toString(), dailyOutput?.toString() ?? null, crews) },
    });
  }
  const links = sequentialLinks(tasks);
  for (const t of tasks) {
    for (const l of links.get(t.id)!) await tx.taskDependency.create({ data: { predecessorId: l.predecessorId, successorId: t.id, type: "FS", lagDays: 0 } });
  }
  const cal = await workOrderCalendar(tx, workOrderId);
  const startIso = quote.startDate ? iso(quote.startDate) : dateKey(nextWorkingDay(todayInLima(), cal.weekendMask, cal.holidays.map((h) => h.date)));
  const plan = await planWorkOrderTx(tx, workOrderId, startIso);
  const baseline = await fixBaselineTx(tx, workOrderId, userId, "Línea base contractual (adjudicación)");
  return { start: plan.start, end: plan.end, workingDays: plan.workingDays, baselineId: baseline.id };
}

// -----------------------------------------------------------------------------
//  Reprogramación (residente) y nueva línea base (gerencia)
// -----------------------------------------------------------------------------

export interface ReplanInput {
  workOrderId: string;
  startDate: string;
  tasks: { taskId: string; crews: number; durationDays: number; predecessorIds: string[]; lagDays: number; type: "FS" | "SS" }[];
}

export async function replanSchedule(user: CurrentUser, input: ReplanInput): Promise<{ ok: true; start: string; end: string; workingDays: number } | Failure> {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM work_orders WHERE id = ${input.workOrderId} FOR UPDATE`;
      const wo = await tx.workOrder.findUnique({ where: { id: input.workOrderId }, select: { number: true, status: true } });
      if (!wo) throw new BusinessError("Orden de trabajo inexistente.");
      if (isWorkOrderClosed(wo.status)) throw new BusinessError(`La ${wo.number} está cerrada: el cronograma ya no se modifica.`);
      const current = await tasksWithLinks(tx, input.workOrderId);
      const ids = new Set(current.map((t) => t.id));
      if (input.tasks.length !== current.length || input.tasks.some((t) => !ids.has(t.taskId))) throw new BusinessError("El cronograma cambió mientras lo editaba: recargue la página.");

      for (const t of input.tasks) {
        const cur = current.find((c) => c.id === t.taskId)!;
        // Con rendimiento del APU la duración sale de las cuadrillas; sin él (precio directo) se fija a mano
        const durationDays = cur.dailyOutput ? durationFromApu(cur.plannedQty.toString(), cur.dailyOutput.toString(), t.crews) : t.durationDays;
        await tx.workOrderTask.update({ where: { id: t.taskId }, data: { crews: t.crews, durationDays } });
      }
      await tx.taskDependency.deleteMany({ where: { successorId: { in: [...ids] } } });
      const links: { predecessorId: string; successorId: string; type: "FS" | "SS"; lagDays: number }[] = [];
      for (const t of input.tasks) {
        for (const p of new Set(t.predecessorIds)) {
          if (!ids.has(p)) throw new BusinessError("Una predecesora no pertenece a la orden de trabajo.");
          links.push({ predecessorId: p, successorId: t.taskId, type: t.type, lagDays: t.lagDays });
        }
      }
      if (links.length) await tx.taskDependency.createMany({ data: links });
      const plan = await planWorkOrderTx(tx, input.workOrderId, input.startDate);
      await tx.auditLog.create({
        data: { userId: user.id, action: "UPDATE", entity: "WorkOrderSchedule", entityId: input.workOrderId, after: { start: plan.start, end: plan.end, workingDays: plan.workingDays, links: links.length } },
      });
      return { ok: true as const, start: plan.start, end: plan.end, workingDays: plan.workingDays };
    });
  } catch (e) {
    return toFailure(e);
  }
}

/** Nueva versión de la línea base (p. ej. tras una ampliación de plazo aprobada por el cliente). */
export async function rebaseline(user: CurrentUser, workOrderId: string, reason: string): Promise<{ ok: true; version: number } | Failure> {
  try {
    if (reason.trim().length < 5) throw new BusinessError("Indique el motivo de la nueva línea base (p. ej. ampliación de plazo aprobada).");
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM work_orders WHERE id = ${workOrderId} FOR UPDATE`;
      const b = await fixBaselineTx(tx, workOrderId, user.id, reason.trim());
      await tx.auditLog.create({ data: { userId: user.id, action: "CREATE", entity: "ScheduleBaseline", entityId: b.id, after: { workOrderId, version: b.version, reason: reason.trim() } } });
      return { ok: true as const, version: b.version };
    });
  } catch (e) {
    return toFailure(e);
  }
}

/** Para OT creadas antes del módulo de cronograma: programa desde el APU y fija la línea base v1. */
export async function initScheduleForExisting(user: CurrentUser, workOrderId: string): Promise<{ ok: true } | Failure> {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM work_orders WHERE id = ${workOrderId} FOR UPDATE`;
      const wo = await tx.workOrder.findUnique({ where: { id: workOrderId }, select: { quoteId: true, plannedStart: true, _count: { select: { baselines: true } } } });
      if (!wo) throw new BusinessError("Orden de trabajo inexistente.");
      if (wo._count.baselines > 0) throw new BusinessError("La OT ya tiene línea base.");
      if (!wo.quoteId) throw new BusinessError("La OT no viene de una cotización: no hay APU del cual calcular duraciones.");
      // Orden del presupuesto
      const tasks = await tx.workOrderTask.findMany({ where: { workOrderId }, select: { id: true, wbsItem: { select: { code: true, sortOrder: true } } } });
      tasks.sort((a, b) => a.wbsItem.code.localeCompare(b.wbsItem.code, "es", { numeric: true }) || a.wbsItem.sortOrder - b.wbsItem.sortOrder);
      for (const [i, t] of tasks.entries()) await tx.workOrderTask.update({ where: { id: t.id }, data: { sortOrder: i } });
      await tx.taskDependency.deleteMany({ where: { successor: { workOrderId } } });
      await initScheduleTx(tx, workOrderId, { id: wo.quoteId, startDate: wo.plannedStart }, user.id);
      return { ok: true as const };
    });
  } catch (e) {
    return toFailure(e);
  }
}

export type { ScheduleLink };
