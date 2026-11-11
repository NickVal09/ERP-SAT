import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser, PermissionAction } from "@/server/auth/rbac";
import { d, roundTo, toNum } from "@/lib/engine/decimal";
import { outstanding } from "@/lib/inventory/valuation";
import { workOrderProgress, type TaskActuals } from "@/lib/operations/progress";
import type { WorkOrderStatus } from "@/lib/operations/pipeline";
import { todayInLima } from "@/lib/quotes/new-quote";
import { OPEN_WORK_ORDER } from "@/server/inventory/stock.service";
import { COUNTED_LOGS, workOrderActuals } from "./actuals";
import { deliveredToWorkOrder, materialRequirements, type MaterialRequirement } from "./requirements";
import { WORK_ORDER_QUOTE_STATUSES } from "./work-order.service";
import { canAccessWorkOrder, workOrderScope } from "@/lib/operations/scope";
import { fieldFitness } from "@/lib/hr/tareo";
import { canInvoiceWorkOrder, isWorkOrderClosed } from "@/lib/operations/work-order-status";
import { activitiesFromSummary, canEditDailyLog, materialRemaining, readActivities, readMeasurements, type CrewPeriod } from "@/lib/operations/daily-log-fields";
import { equipmentOnSite, issuedMaterials, workOrderCrew } from "./daily-log-resources";

// Consultas de Operaciones (lista de OT, panel de control y parte diario).
// Todo sale convertido a números/strings: listo para componentes cliente.

const iso = (dt: Date | null | undefined) => (dt ? dt.toISOString().slice(0, 10) : null);
const num = (x: Prisma.Decimal | number | null | undefined) => (x == null ? 0 : typeof x === "number" ? x : x.toNumber());
const r2 = (n: number) => toNum(roundTo(d(n), 2));
const isOpen = (status: string) => (OPEN_WORK_ORDER as readonly string[]).includes(status);

// -----------------------------------------------------------------------------
//  Resumen de varias OT (lista, dashboard): caches de las tareas + costos sin partida
// -----------------------------------------------------------------------------

export interface WorkOrderSummary {
  id: string;
  number: string;
  status: WorkOrderStatus;
  physicalProgress: number;
  plannedCost: number;
  earnedValue: number;
  actualCost: number;
  cpi: number | null;
}

/**
 * Costo real sin partida asignada por OT (materiales despachados sin imputar,
 * MO/equipos de partes sin partida, servicios recibidos). Mismas fuentes que
 * `workOrderActuals`, agrupadas en pocas consultas para muchas OT.
 */
async function unassignedCostByWorkOrder(ids: string[]) {
  const out = new Map<string, number>();
  if (ids.length === 0) return out;
  const add = (id: string | null, v: number) => {
    if (id) out.set(id, (out.get(id) ?? 0) + v);
  };
  const logWhere = { wbsItemId: null, dailyLog: { workOrderId: { in: ids }, status: { in: [...COUNTED_LOGS] } } };
  const [movements, labor, equipment, services] = await Promise.all([
    prisma.inventoryMovement.groupBy({
      by: ["workOrderId", "type"],
      where: { workOrderId: { in: ids }, wbsItemId: null, type: { in: ["SALIDA_CAMPO", "DEVOLUCION_CAMPO"] } },
      _sum: { totalCost: true },
    }),
    prisma.dailyLogLabor.findMany({ where: logWhere, select: { cacheCost: true, dailyLog: { select: { workOrderId: true } } } }),
    prisma.dailyLogEquipment.findMany({ where: logWhere, select: { cacheCost: true, dailyLog: { select: { workOrderId: true } } } }),
    prisma.purchaseOrderLine.findMany({
      where: { purchaseOrder: { workOrderId: { in: ids }, status: { not: "ANULADA" } }, resource: { category: { not: "MATERIAL" } }, receivedQty: { gt: 0 } },
      select: { receivedQty: true, unitPrice: true, purchaseOrder: { select: { workOrderId: true, currency: true, exchangeRate: true } } },
    }),
  ]);
  for (const m of movements) add(m.workOrderId, (m.type === "SALIDA_CAMPO" ? 1 : -1) * num(m._sum.totalCost));
  for (const l of [...labor, ...equipment]) add(l.dailyLog.workOrderId, num(l.cacheCost));
  for (const s of services) {
    const rate = s.purchaseOrder.currency === "USD" ? num(s.purchaseOrder.exchangeRate) : 1;
    add(s.purchaseOrder.workOrderId, toNum(roundTo(d(s.receivedQty.toString()).mul(s.unitPrice.toString()).mul(rate), 2)));
  }
  return out;
}

const SUMMARY_TASKS = {
  select: { wbsItemId: true, plannedQty: true, plannedLaborHours: true, plannedCost: true, cacheExecutedQty: true, cacheActualHours: true, cacheActualCost: true },
} as const;

type TaskCacheRow = {
  wbsItemId: string;
  plannedQty: Prisma.Decimal;
  plannedLaborHours: Prisma.Decimal;
  plannedCost: Prisma.Decimal;
  cacheExecutedQty: Prisma.Decimal;
  cacheActualHours: Prisma.Decimal;
  cacheActualCost: Prisma.Decimal;
};

function summarize(wo: { id: string; number: string; status: WorkOrderStatus; tasks: TaskCacheRow[] }, unassignedCost: number): WorkOrderSummary {
  const actuals = new Map<string, TaskActuals>(
    wo.tasks.map((t) => [t.wbsItemId, { executedQty: t.cacheExecutedQty.toString(), actualHours: t.cacheActualHours.toString(), actualCost: t.cacheActualCost.toString() }]),
  );
  const p = workOrderProgress(
    wo.tasks.map((t) => ({ wbsItemId: t.wbsItemId, plannedQty: t.plannedQty.toString(), plannedLaborHours: t.plannedLaborHours.toString(), plannedCost: t.plannedCost.toString() })),
    actuals,
    { cost: unassignedCost },
  );
  return { id: wo.id, number: wo.number, status: wo.status, physicalProgress: p.physicalProgress, plannedCost: p.plannedCost, earnedValue: p.earnedValue, actualCost: p.actualCost, cpi: p.cpi };
}

/** Indicadores de avance/costo de varias OT sin recalcular sus fuentes (usa los caches de las tareas). */
export async function workOrderSummaries(where: Prisma.WorkOrderWhereInput = {}) {
  const orders = await prisma.workOrder.findMany({ where, select: { id: true, number: true, status: true, tasks: SUMMARY_TASKS } });
  const unassigned = await unassignedCostByWorkOrder(orders.map((o) => o.id));
  return new Map(orders.map((o) => [o.id, summarize(o, unassigned.get(o.id) ?? 0)]));
}

// -----------------------------------------------------------------------------
//  Lista de OT
// -----------------------------------------------------------------------------

/** Permiso del usuario actual (la página pasa `(r, a) => hasPermission(user, r, a)`; así la consulta no depende de la sesión). */
export type Can = (resource: string, action: PermissionAction) => boolean;

export async function loadWorkOrderList(can: Can, scope?: Prisma.WorkOrderWhereInput) {
  const [orders, pendingQuotes] = await Promise.all([
    prisma.workOrder.findMany({
      where: scope,
      orderBy: { number: "desc" },
      take: 300,
      select: {
        id: true, number: true, status: true, title: true, plannedStart: true, plannedEnd: true, actualStart: true, actualEnd: true,
        invoiceRef: true, invoicedAt: true,
        quote: { select: { id: true, code: true, revision: true, client: { select: { businessName: true } } } },
        supervisor: { select: { name: true } },
        tasks: SUMMARY_TASKS,
        _count: { select: { dailyLogs: { where: { status: "ENVIADO" } } } },
      },
    }),
    prisma.projectQuote.findMany({
      // El supervisor de campo no ve cotizaciones
      where: scope ? { id: "__ninguna__" } : { status: { in: [...WORK_ORDER_QUOTE_STATUSES] }, workOrder: null },
      orderBy: [{ code: "asc" }],
      select: { id: true, code: true, revision: true, title: true, status: true, currency: true, cacheTotal: true, awardedAt: true, client: { select: { businessName: true } } },
    }),
  ]);
  const unassigned = await unassignedCostByWorkOrder(orders.map((o) => o.id));

  return {
    canGenerate: can("work_order", "CREATE"),
    orders: orders.map((o) => {
      const s = summarize(o, unassigned.get(o.id) ?? 0);
      return {
        id: o.id,
        number: o.number,
        status: o.status,
        title: o.title,
        quote: o.quote ? { id: o.quote.id, code: o.quote.code, revision: o.quote.revision } : null,
        client: o.quote?.client.businessName ?? null,
        supervisor: o.supervisor?.name ?? null,
        logsToReview: o._count.dailyLogs,
        plannedStart: iso(o.plannedStart),
        plannedEnd: iso(o.plannedEnd),
        actualStart: iso(o.actualStart),
        actualEnd: iso(o.actualEnd),
        invoiceRef: o.invoiceRef,
        invoicedAt: iso(o.invoicedAt),
        physicalProgress: s.physicalProgress,
        plannedCost: s.plannedCost,
        actualCost: s.actualCost,
        cpi: s.cpi,
      };
    }),
    pendingQuotes: pendingQuotes.map((q) => ({
      id: q.id,
      code: q.code,
      revision: q.revision,
      title: q.title,
      status: q.status,
      client: q.client.businessName,
      currency: q.currency,
      total: num(q.cacheTotal),
      awardedAt: q.awardedAt ? q.awardedAt.toISOString() : null,
    })),
  };
}

export type WorkOrderListData = Awaited<ReturnType<typeof loadWorkOrderList>>;

// -----------------------------------------------------------------------------
//  Panel de control de una OT
// -----------------------------------------------------------------------------

export async function loadWorkOrderPanel(workOrderId: string, user: CurrentUser, can: Can) {
  const wo = await prisma.workOrder.findUnique({
    where: { id: workOrderId },
    select: {
      id: true, number: true, status: true, title: true, functionalLocation: true, plannedStart: true, plannedEnd: true,
      actualStart: true, actualEnd: true, invoiceRef: true, invoicedAt: true, budgetDirectCost: true, budgetLaborHours: true, quoteId: true,
      residentId: true, supervisorId: true,
      resident: { select: { name: true } },
      supervisor: { select: { name: true } },
      quote: { select: { id: true, code: true, revision: true, title: true, currency: true, exchangeRate: true, cacheTotal: true, client: { select: { businessName: true } } } },
      tasks: {
        select: {
          wbsItemId: true, plannedQty: true, plannedLaborHours: true, plannedCost: true, plannedStart: true, plannedEnd: true,
          wbsItem: { select: { code: true, description: true, sortOrder: true, unit: { select: { code: true } } } },
        },
      },
      baselines: { orderBy: { version: "desc" }, take: 1, select: { version: true, startDate: true, endDate: true, workingDays: true } },
    },
  });
  if (!wo || !canAccessWorkOrder(user, wo)) return null;

  const quoteId = wo.quoteId;
  const canEditTeam = can("work_order", "UPDATE") && !isWorkOrderClosed(wo.status);
  const [team, crew] = await Promise.all([
    canEditTeam
      ? prisma.user.findMany({
          where: { isActive: true, roles: { some: { role: { code: { in: ["RESIDENTE", "SUPERVISOR", "GERENTE_TECNICO"] } } } } },
          orderBy: { name: "asc" },
          select: { id: true, name: true, roles: { select: { role: { select: { code: true } } } } },
        })
      : Promise.resolve([]),
    loadCrew(wo.id, todayInLima()),
  ]);
  const [actuals, req, delivered, reservations, requisitions, purchaseOrders, logs] = await Promise.all([
    workOrderActuals(prisma, wo.id),
    quoteId ? materialRequirements(prisma, quoteId) : Promise.resolve(new Map<string, MaterialRequirement>()),
    deliveredToWorkOrder(prisma, wo.id),
    prisma.reservation.findMany({ where: { workOrderId: wo.id, status: "ACTIVA" }, select: { resourceId: true, quantity: true, issuedQty: true } }),
    prisma.purchaseRequisition.findMany({
      where: { OR: [{ workOrderId: wo.id }, ...(quoteId ? [{ quoteId }] : [])] },
      orderBy: { number: "asc" },
      select: { id: true, number: true, status: true, createdAt: true, isAutoGenerated: true, _count: { select: { lines: true } } },
    }),
    prisma.purchaseOrder.findMany({
      where: { OR: [{ workOrderId: wo.id }, ...(quoteId ? [{ requisition: { quoteId } }] : [])] },
      orderBy: { number: "asc" },
      select: { id: true, number: true, status: true, currency: true, total: true, deliveryDate: true, supplier: { select: { businessName: true } } },
    }),
    prisma.dailyWorkLog.findMany({
      where: { workOrderId: wo.id },
      orderBy: [{ logDate: "desc" }, { shift: "asc" }],
      select: {
        id: true, number: true, logDate: true, shift: true, status: true, reportedById: true, approvedAt: true, weather: true, notes: true, reviewNote: true,
        reportedBy: { select: { name: true } },
        approvedBy: { select: { name: true } },
        labor: { select: { headcount: true, normalHours: true, overtime25Hours: true, overtime35Hours: true, cacheCost: true } },
        equipment: { select: { cacheCost: true } },
        _count: { select: { progress: true, photos: true } },
      },
    }),
  ]);

  // Partidas en el orden del presupuesto
  const tasks = [...wo.tasks].sort((a, b) => a.wbsItem.code.localeCompare(b.wbsItem.code, "es", { numeric: true }) || a.wbsItem.sortOrder - b.wbsItem.sortOrder);
  const progress = workOrderProgress(
    tasks.map((t) => ({ wbsItemId: t.wbsItemId, plannedQty: t.plannedQty.toString(), plannedLaborHours: t.plannedLaborHours.toString(), plannedCost: t.plannedCost.toString() })),
    actuals.byTask,
    actuals.unassigned,
  );
  const byTask = new Map(progress.tasks.map((t) => [t.wbsItemId, t]));

  // Materiales: requerimiento vs reservado vs entregado
  const reserved = new Map<string, number>();
  for (const r of reservations) reserved.set(r.resourceId, (reserved.get(r.resourceId) ?? 0) + outstanding(r.quantity.toString(), r.issuedQty.toString()));
  const materialIds = [...new Set([...req.keys(), ...delivered.keys()])];
  const resources = await prisma.resource.findMany({ where: { id: { in: materialIds } }, select: { id: true, code: true, name: true, unit: { select: { code: true } } } });
  const materials = resources
    .map((r) => {
      const required = req.get(r.id)?.required ?? 0;
      const got = delivered.get(r.id) ?? { quantity: 0, cost: 0 };
      return {
        resourceId: r.id,
        code: r.code,
        name: r.name,
        unit: r.unit.code,
        required,
        quotePrice: req.get(r.id)?.quotePrice ?? 0,
        reserved: reserved.get(r.id) ?? 0,
        delivered: got.quantity,
        deliveredCost: r2(got.cost),
        pending: Math.max(0, toNum(d(required).minus(got.quantity))),
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code));

  const status = wo.status;
  const isAdmin = user.roles.includes("ADMIN");
  return {
    workOrder: {
      id: wo.id,
      number: wo.number,
      status,
      title: wo.title,
      location: wo.functionalLocation,
      resident: wo.resident?.name ?? null,
      residentId: wo.residentId,
      supervisor: wo.supervisor?.name ?? null,
      supervisorId: wo.supervisorId,
      plannedStart: iso(wo.plannedStart),
      plannedEnd: iso(wo.plannedEnd),
      actualStart: iso(wo.actualStart),
      actualEnd: iso(wo.actualEnd),
      invoiceRef: wo.invoiceRef,
      invoicedAt: iso(wo.invoicedAt),
      budgetDirectCost: num(wo.budgetDirectCost),
      budgetLaborHours: num(wo.budgetLaborHours),
    },
    quote: wo.quote
      ? {
          id: wo.quote.id, code: wo.quote.code, revision: wo.quote.revision, title: wo.quote.title, client: wo.quote.client.businessName,
          currency: wo.quote.currency, total: num(wo.quote.cacheTotal),
          /** Línea base convertida a soles con este tipo de cambio (null: cotización en US$ sin T.C.) */
          exchangeRate: wo.quote.currency === "USD" ? (wo.quote.exchangeRate ? num(wo.quote.exchangeRate) : null) : undefined,
        }
      : null,
    indicators: {
      physicalProgress: progress.physicalProgress,
      plannedCost: progress.plannedCost,
      earnedValue: progress.earnedValue,
      actualCost: progress.actualCost,
      unassignedCost: progress.unassignedCost,
      cpi: progress.cpi,
      costVariance: progress.costVariance,
      plannedHours: progress.plannedHours,
      actualHours: progress.actualHours,
      unassignedHours: progress.unassignedHours,
      earnedHours: progress.earnedHours,
      hoursPerformance: progress.hoursPerformance,
      breakdown: actuals.breakdown,
    },
    tasks: tasks.map((t) => {
      const p = byTask.get(t.wbsItemId)!;
      return { ...p, code: t.wbsItem.code, description: t.wbsItem.description, unit: t.wbsItem.unit?.code ?? "" };
    }),
    materials,
    requisitions: requisitions.map((r) => ({ id: r.id, number: r.number, status: r.status, createdAt: r.createdAt.toISOString(), auto: r.isAutoGenerated, lines: r._count.lines })),
    purchaseOrders: purchaseOrders.map((p) => ({
      id: p.id, number: p.number, status: p.status, supplier: p.supplier.businessName, currency: p.currency, total: num(p.total), deliveryDate: iso(p.deliveryDate),
    })),
    schedule: (() => {
      const starts = wo.tasks.flatMap((t) => (t.plannedStart ? [iso(t.plannedStart)!] : []));
      const ends = wo.tasks.flatMap((t) => (t.plannedEnd ? [iso(t.plannedEnd)!] : []));
      const b = wo.baselines[0];
      return {
        start: starts.length ? starts.reduce((a, x) => (x < a ? x : a)) : null,
        end: ends.length ? ends.reduce((a, x) => (x > a ? x : a)) : null,
        baseline: b ? { version: b.version, start: iso(b.startDate)!, end: iso(b.endDate)!, workingDays: b.workingDays } : null,
      };
    })(),
    team: team.map((u) => ({ id: u.id, name: u.name, roles: u.roles.map((r) => r.role.code) })),
    crew,
    logs: logs.map((l) => {
      const hours = l.labor.reduce((s, x) => s + (num(x.normalHours) + num(x.overtime25Hours) + num(x.overtime35Hours)) * x.headcount, 0);
      const cost = [...l.labor, ...l.equipment].reduce((s, x) => s + num(x.cacheCost), 0);
      return {
        id: l.id,
        number: l.number,
        photos: l._count.photos,
        reviewNote: l.reviewNote,
        date: iso(l.logDate)!,
        shift: l.shift,
        status: l.status,
        reportedBy: l.reportedBy.name,
        approvedBy: l.approvedBy?.name ?? null,
        mine: l.reportedById === user.id,
        /** Modificar / guardar borrador (no aprobado; autor, supervisor o residente de la OT, o administrador) */
        canEdit: can("daily_log", "UPDATE") && isOpen(status) && canEditDailyLog(user, l, wo),
        weather: l.weather,
        notes: l.notes,
        partidas: l._count.progress,
        hours: toNum(roundTo(d(hours), 2)),
        cost: r2(cost),
      };
    }),
    can: {
      start: can("work_order", "UPDATE") && (status === "PLANIFICADA" || status === "LIBERADA"),
      conclude: can("work_order", "UPDATE") && status === "EN_EJECUCION",
      close: can("work_order", "APPROVE") && status === "TERMINADA",
      invoice: can("billing", "UPDATE") && canInvoiceWorkOrder(status),
      log: can("daily_log", "CREATE") && isOpen(status),
      approveLog: can("daily_log", "APPROVE"),
      deleteLog: can("daily_log", "UPDATE") && !isWorkOrderClosed(status),
      dispatch: can("inventory", "CREATE") && isOpen(status),
      viewInventory: can("inventory", "VIEW"),
      viewLogistics: can("requisition", "VIEW") || can("purchase_order", "VIEW"),
      editTeam: canEditTeam,
      assignCrew: can("hr", "UPDATE") && isOpen(status),
      viewHr: can("hr", "VIEW"),
      isAdmin,
    },
    today: todayInLima(),
  };
}

/** Cuadrilla asignada a la OT con el estado de sus habilitaciones (SCTR / EMO) a la fecha. */
export async function loadCrew(workOrderId: string, today: string) {
  const rows = await prisma.assignment.findMany({
    where: { workOrderId, releasedAt: null },
    orderBy: [{ employee: { lastName: "asc" } }],
    select: {
      id: true, startDate: true, endDate: true, plannedHours: true,
      employee: {
        select: {
          id: true, dni: true, firstName: true, lastName: true, isActive: true, sctrExpiry: true, emoExpiry: true, emoResult: true,
          jobTitle: { select: { name: true } },
          attendance: { where: { workOrderId }, select: { normalHours: true, overtime25Hours: true, overtime35Hours: true, holidayHours: true } },
        },
      },
    },
  });
  return rows.map((a) => {
    const e = a.employee;
    const fit = fieldFitness({ sctrExpiry: iso(e.sctrExpiry), emoExpiry: iso(e.emoExpiry), emoResult: e.emoResult, isActive: e.isActive }, today);
    const worked = e.attendance.reduce((s, x) => s + num(x.normalHours) + num(x.overtime25Hours) + num(x.overtime35Hours) + num(x.holidayHours), 0);
    return {
      id: a.id,
      employeeId: e.id,
      dni: e.dni,
      name: `${e.lastName}, ${e.firstName}`,
      jobTitle: e.jobTitle.name,
      startDate: iso(a.startDate)!,
      endDate: iso(a.endDate),
      plannedHours: num(a.plannedHours),
      workedHours: r2(worked),
      fitness: { ok: fit.ok, blocks: fit.blocks, warnings: fit.warnings },
    };
  });
}

export type WorkOrderPanelData = NonNullable<Awaited<ReturnType<typeof loadWorkOrderPanel>>>;

// -----------------------------------------------------------------------------
//  Formulario del parte diario (nuevo o modificación de uno no aprobado)
// -----------------------------------------------------------------------------

/** OT abiertas en las que el usuario puede registrar partes (el supervisor: solo las suyas). */
export async function loadOpenWorkOrdersForLog(user: CurrentUser) {
  const rows = await prisma.workOrder.findMany({
    where: { ...workOrderScope(user), status: { in: [...OPEN_WORK_ORDER] } },
    orderBy: { number: "desc" },
    select: { id: true, number: true, title: true, status: true, quote: { select: { client: { select: { businessName: true } } } }, supervisor: { select: { name: true } } },
  });
  return rows.map((w) => ({ id: w.id, number: w.number, title: w.title, status: w.status, client: w.quote?.client.businessName ?? null, supervisor: w.supervisor?.name ?? null }));
}

/**
 * Datos del formulario del parte (nuevo o modificación de uno no aprobado). Los
 * recursos salen SOLO de la OT: cuadrilla asignada, equipos despachados a la obra y
 * materiales despachados con vale de salida (ver daily-log-resources.ts).
 */
export async function loadDailyLogForm(workOrderId: string, user: CurrentUser, logId?: string | null) {
  const wo = await prisma.workOrder.findUnique({
    where: { id: workOrderId },
    select: {
      id: true, number: true, title: true, status: true, type: true, supervisorId: true, residentId: true, equipmentTag: true, functionalLocation: true,
      quote: { select: { code: true, revision: true } },
      supervisor: { select: { name: true } },
      tasks: {
        select: {
          wbsItemId: true, plannedQty: true, plannedLaborHours: true, cacheExecutedQty: true, plannedStart: true, plannedEnd: true,
          wbsItem: { select: { code: true, description: true, sortOrder: true, unit: { select: { code: true } } } },
        },
      },
      dailyLogs: { select: { id: true, logDate: true, shift: true } },
    },
  });
  if (!wo || !canAccessWorkOrder(user, wo)) return null;

  const log = logId
    ? await prisma.dailyWorkLog.findUnique({
        where: { id: logId },
        include: {
          progress: true, labor: true, equipment: true, materials: true,
          photos: { orderBy: { sortOrder: "asc" }, select: { id: true, url: true, caption: true, mimeType: true, sizeBytes: true, width: true, height: true } },
          reviewedBy: { select: { name: true } },
        },
      })
    : null;
  if (logId && (!log || log.workOrderId !== wo.id)) return null;

  const [crew, site, issued, laborResources, previous, logEquipment] = await Promise.all([
    workOrderCrew(prisma, wo.id),
    equipmentOnSite(prisma, wo.id),
    issuedMaterials(prisma, wo.id, { excludeLogId: log?.id ?? null, include: log?.materials.map((m) => m.resourceId) ?? [] }),
    // Cargos (tarifas de mano de obra) para el trabajador cuyo cargo no está enlazado
    prisma.resource.findMany({ where: { category: "MANO_DE_OBRA", isActive: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, unit: { select: { code: true } } } }),
    // Último parte de la OT: horario y encabezado por defecto
    prisma.dailyWorkLog.findFirst({
      where: { workOrderId: wo.id, ...(log ? { id: { not: log.id } } : {}) },
      orderBy: [{ logDate: "desc" }, { shift: "desc" }],
      select: { shiftStart: true, shiftEnd: true, maintenanceType: true, workshop: true, equipmentTag: true },
    }),
    // Equipos de partes antiguos que ya no están en la obra (se conservan al modificar)
    log?.equipment.length
      ? prisma.resource.findMany({ where: { id: { in: log.equipment.map((e) => e.resourceId) } }, select: { id: true, code: true, name: true, unit: { select: { code: true } } } })
      : Promise.resolve([]),
  ]);

  // Trabajadores que ya figuraban en el parte sin estar en la cuadrilla (partes antiguos)
  const crewIds = new Set(crew.map((c) => c.employeeId));
  const legacyIds = [...new Set((log?.labor ?? []).flatMap((l) => (l.employeeId && !crewIds.has(l.employeeId) ? [l.employeeId] : [])))];
  const legacyEmployees = legacyIds.length
    ? await prisma.employee.findMany({
        where: { id: { in: legacyIds } },
        select: { id: true, dni: true, firstName: true, lastName: true, isActive: true, sctrExpiry: true, emoExpiry: true, emoResult: true, jobTitle: { select: { name: true, laborResourceId: true } } },
      })
    : [];
  const siteIds = new Set(site.map((e) => e.resourceId));
  const defaultMaintenance = wo.type === "MANTENIMIENTO_PREVENTIVO" ? "PREVENTIVO" : wo.type === "MANTENIMIENTO_CORRECTIVO" ? "CORRECTIVO" : null;

  const tasks = [...wo.tasks].sort((a, b) => a.wbsItem.code.localeCompare(b.wbsItem.code, "es", { numeric: true }) || a.wbsItem.sortOrder - b.wbsItem.sortOrder);
  return {
    workOrder: {
      id: wo.id, number: wo.number, title: wo.title, status: wo.status, open: isOpen(wo.status),
      quote: wo.quote ? `${wo.quote.code} Rev ${wo.quote.revision}` : null, supervisor: wo.supervisor?.name ?? null,
      equipmentTag: wo.equipmentTag, location: wo.functionalLocation,
    },
    tasks: tasks.map((t) => ({
      wbsItemId: t.wbsItemId,
      code: t.wbsItem.code,
      description: t.wbsItem.description,
      unit: t.wbsItem.unit?.code ?? "",
      plannedQty: num(t.plannedQty),
      executedQty: num(t.cacheExecutedQty),
      plannedStart: iso(t.plannedStart),
      plannedEnd: iso(t.plannedEnd),
    })),
    labor: laborResources.map((r) => ({ id: r.id, code: r.code, name: r.name, unit: r.unit.code })),
    /** Cuadrilla de la OT (periodos de asignación para filtrar por la fecha del parte) */
    crew: [
      ...crew.map((c) => ({ ...c, legacy: false })),
      ...legacyEmployees.map((e) => ({
        employeeId: e.id, dni: e.dni, name: `${e.lastName}, ${e.firstName}`, jobTitle: e.jobTitle.name, laborResourceId: e.jobTitle.laborResourceId,
        isActive: e.isActive, sctrExpiry: iso(e.sctrExpiry), emoExpiry: iso(e.emoExpiry), emoResult: e.emoResult, periods: [] as CrewPeriod[], legacy: true,
      })),
    ],
    /** Equipos e instrumentos despachados a la OT (+ los que ya figuraban en el parte) */
    equipment: [
      ...site.map((e) => ({ ...e, onSite: true })),
      ...logEquipment.filter((r) => !siteIds.has(r.id)).map((r) => ({ resourceId: r.id, code: r.code, name: r.name, unit: r.unit.code, detail: null, onSite: false })),
    ],
    /** Materiales despachados a la OT con vale de salida y su saldo sin consumir en otros partes */
    materials: [...issued.values()].map((m) => ({
      resourceId: m.resourceId, code: m.code, name: m.name, unit: m.unit, issued: m.issued, consumedElsewhere: m.consumedElsewhere,
      remaining: materialRemaining(m.issued, m.consumedElsewhere), documents: m.documents,
    })),
    taken: wo.dailyLogs.filter((l) => l.id !== log?.id).map((l) => `${iso(l.logDate)}|${l.shift}`),
    today: todayInLima(),
    /** Valores por defecto de un parte nuevo (último parte de la OT / datos de la OT) */
    defaults: {
      shiftStart: previous?.shiftStart ?? "07:30",
      shiftEnd: previous?.shiftEnd ?? "17:30",
      maintenanceType: previous?.maintenanceType ?? defaultMaintenance,
      workshop: previous?.workshop ?? null,
      equipmentTag: wo.equipmentTag ?? previous?.equipmentTag ?? null,
    },
    log: log
      ? {
          id: log.id,
          number: log.number,
          status: log.status,
          editable: isOpen(wo.status) && canEditDailyLog(user, log, wo),
          reviewNote: log.reviewNote,
          reviewedBy: log.reviewedBy?.name ?? null,
          logDate: iso(log.logDate)!,
          shift: log.shift,
          shiftStart: log.shiftStart,
          shiftEnd: log.shiftEnd,
          equipmentTag: log.equipmentTag,
          maintenanceType: log.maintenanceType,
          workshop: log.workshop,
          equipmentRunning: log.equipmentRunning,
          lotoExecuted: log.lotoExecuted,
          toolsComplete: log.toolsComplete,
          sparesAvailable: log.sparesAvailable,
          /** Partes antiguos (sin lista): una actividad por línea del resumen */
          activities: readActivities(log.activities) ?? activitiesFromSummary(log.summary),
          findings: log.findings,
          measurements: readMeasurements(log.measurements),
          weather: log.weather,
          summary: log.summary,
          interferences: log.interferences,
          talkTopic: log.talkTopic,
          talkAttendees: log.talkAttendees,
          atsCheck: log.atsCheck,
          petarCheck: log.petarCheck,
          safetyNotes: log.safetyNotes,
          incidents: log.incidents,
          notes: log.notes,
          progress: Object.fromEntries(log.progress.map((p) => [p.wbsItemId, num(p.executedQty)])) as Record<string, number>,
          labor: log.labor.map((l) => ({
            resourceId: l.resourceId, wbsItemId: l.wbsItemId, employeeId: l.employeeId, workerName: l.workerName, headcount: l.headcount,
            normalHours: num(l.normalHours), overtime25Hours: num(l.overtime25Hours), overtime35Hours: num(l.overtime35Hours),
          })),
          equipment: log.equipment.map((e) => ({ resourceId: e.resourceId, wbsItemId: e.wbsItemId, operatingHours: num(e.operatingHours), standbyHours: num(e.standbyHours) })),
          materials: log.materials.map((m) => ({ resourceId: m.resourceId, wbsItemId: m.wbsItemId, quantity: num(m.quantity) })),
          photos: log.photos,
        }
      : null,
  };
}

export type DailyLogFormData = NonNullable<Awaited<ReturnType<typeof loadDailyLogForm>>>;
