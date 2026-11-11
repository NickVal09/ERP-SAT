import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { scheduleProject, ScheduleError } from "@/lib/engine/schedule";
import { earnedValueSeries } from "@/lib/operations/earned-value";
import { canAccessWorkOrder, isFieldSupervisorOnly } from "@/lib/operations/scope";
import { todayInLima } from "@/lib/quotes/new-quote";
import { workOrderCostTimeline } from "./actuals";
import type { Can } from "./operations.queries";
import { workOrderCalendar } from "./schedule.service";
import { isWorkOrderClosed } from "@/lib/operations/work-order-status";

// Cronograma (Gantt) y Curva S de una OT. Todo convertido a números y "AAAA-MM-DD".

const iso = (dt: Date | null | undefined) => (dt ? dt.toISOString().slice(0, 10) : null);
const num = (x: Prisma.Decimal | number | null | undefined) => (x == null ? 0 : typeof x === "number" ? x : x.toNumber());

export async function loadSchedulePage(workOrderId: string, user: CurrentUser, can: Can) {
  const wo = await prisma.workOrder.findUnique({
    where: { id: workOrderId },
    select: {
      id: true, number: true, title: true, status: true, supervisorId: true, plannedStart: true, plannedEnd: true,
      resident: { select: { name: true } },
      supervisor: { select: { name: true } },
      quote: { select: { code: true, revision: true, client: { select: { businessName: true } } } },
      tasks: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true, wbsItemId: true, sortOrder: true, plannedQty: true, plannedCost: true, dailyOutput: true, crews: true, durationDays: true,
          plannedStart: true, plannedEnd: true, cacheExecutedQty: true,
          wbsItem: { select: { code: true, description: true, unit: { select: { code: true } } } },
          predecessors: { select: { predecessorId: true, type: true, lagDays: true } },
        },
      },
      baselines: {
        orderBy: { version: "desc" },
        select: {
          id: true, version: true, calendarName: true, startDate: true, endDate: true, workingDays: true, budgetCost: true, notes: true, fixedAt: true,
          fixedBy: { select: { name: true } },
        },
      },
    },
  });
  if (!wo || !canAccessWorkOrder(user, wo)) return null;

  const [calendar, timeline, baselineTasks] = await Promise.all([
    workOrderCalendar(prisma, workOrderId),
    workOrderCostTimeline(prisma, workOrderId),
    wo.baselines[0]
      ? prisma.scheduleBaselineTask.findMany({
          where: { baselineId: wo.baselines[0].id },
          select: { wbsItemId: true, plannedStart: true, plannedEnd: true, plannedCost: true, plannedQty: true },
        })
      : Promise.resolve([]),
  ]);
  const holidays = calendar.holidays.map((h) => h.date);
  const today = todayInLima();
  const scheduled = wo.tasks.every((t) => t.plannedStart && t.plannedEnd) && wo.tasks.length > 0;

  // Ruta crítica y holguras: se recalculan con la red vigente (mismas fechas que las guardadas)
  let cpm = new Map<string, { totalFloat: number; critical: boolean }>();
  let cpmError: string | null = null;
  if (scheduled) {
    const start = wo.tasks.reduce((a, t) => (t.plannedStart! < a ? t.plannedStart! : a), wo.tasks[0]!.plannedStart!);
    try {
      const res = scheduleProject({
        tasks: wo.tasks.map((t) => ({ id: t.id, durationDays: t.durationDays, predecessors: t.predecessors.map((p) => ({ predecessorId: p.predecessorId, type: p.type, lagDays: p.lagDays })) })),
        start: iso(start)!,
        weekendMask: calendar.weekendMask,
        holidays,
      });
      cpm = new Map(res.tasks.map((t) => [t.id, { totalFloat: t.totalFloat, critical: t.critical }]));
    } catch (e) {
      if (!(e instanceof ScheduleError)) throw e;
      cpmError = e.message;
    }
  }

  const base = new Map(baselineTasks.map((b) => [b.wbsItemId, b]));
  const tasks = wo.tasks.map((t) => {
    const qty = num(t.plannedQty);
    const done = num(t.cacheExecutedQty);
    const b = base.get(t.wbsItemId);
    return {
      id: t.id,
      wbsItemId: t.wbsItemId,
      code: t.wbsItem.code,
      description: t.wbsItem.description,
      unit: t.wbsItem.unit?.code ?? "",
      qty,
      executedQty: done,
      progress: qty > 0 ? Math.min(1, done / qty) : 0,
      cost: num(t.plannedCost),
      dailyOutput: t.dailyOutput ? num(t.dailyOutput) : null,
      crews: t.crews,
      durationDays: t.durationDays,
      start: iso(t.plannedStart),
      end: iso(t.plannedEnd),
      baselineStart: iso(b?.plannedStart),
      baselineEnd: iso(b?.plannedEnd),
      predecessors: t.predecessors.map((p) => ({ id: p.predecessorId, type: p.type, lagDays: p.lagDays })),
      totalFloat: cpm.get(t.id)?.totalFloat ?? null,
      critical: cpm.get(t.id)?.critical ?? false,
    };
  });

  // Curva S contra la línea base vigente (la última versión); sin línea base, contra lo programado
  const evBase = baselineTasks.length
    ? baselineTasks.map((b) => ({ id: b.wbsItemId, start: iso(b.plannedStart)!, end: iso(b.plannedEnd)!, cost: num(b.plannedCost), qty: num(b.plannedQty) }))
    : scheduled
      ? wo.tasks.map((t) => ({ id: t.wbsItemId, start: iso(t.plannedStart)!, end: iso(t.plannedEnd)!, cost: num(t.plannedCost), qty: num(t.plannedQty) }))
      : [];
  const evm = evBase.length
    ? earnedValueSeries({ baseline: evBase, progress: timeline.progress, costs: timeline.costs, cutoff: today, weekendMask: calendar.weekendMask, holidays })
    : null;

  const supervisorOnly = isFieldSupervisorOnly(user.roles);
  const open = !isWorkOrderClosed(wo.status);
  return {
    workOrder: {
      id: wo.id,
      number: wo.number,
      title: wo.title,
      status: wo.status,
      client: wo.quote?.client.businessName ?? null,
      quote: wo.quote ? `${wo.quote.code} Rev ${wo.quote.revision}` : null,
      resident: wo.resident?.name ?? null,
      supervisor: wo.supervisor?.name ?? null,
    },
    calendar: { name: calendar.name, weekendMask: calendar.weekendMask, holidays: calendar.holidays },
    today,
    scheduled,
    cpmError,
    tasks,
    baselines: wo.baselines.map((b) => ({
      version: b.version,
      calendarName: b.calendarName,
      start: iso(b.startDate)!,
      end: iso(b.endDate)!,
      workingDays: b.workingDays,
      budgetCost: num(b.budgetCost),
      notes: b.notes,
      fixedAt: b.fixedAt.toISOString(),
      fixedBy: b.fixedBy?.name ?? null,
    })),
    current: scheduled
      ? {
          start: tasks.reduce((a, t) => (t.start! < a ? t.start! : a), tasks[0]!.start!),
          end: tasks.reduce((a, t) => (t.end! > a ? t.end! : a), tasks[0]!.end!),
        }
      : null,
    evm,
    can: {
      replan: open && can("work_order", "UPDATE") && !supervisorOnly && scheduled,
      rebaseline: open && can("work_order", "APPROVE") && scheduled,
      init: open && can("work_order", "UPDATE") && !supervisorOnly && wo.baselines.length === 0,
    },
  };
}

export type SchedulePageData = NonNullable<Awaited<ReturnType<typeof loadSchedulePage>>>;
