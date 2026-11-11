import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { activitiesFromSummary, canEditDailyLog, readActivities, readMeasurements } from "@/lib/operations/daily-log-fields";
import { canAccessWorkOrder, isFieldSupervisorOnly } from "@/lib/operations/scope";
import { isWorkOrderClosed } from "@/lib/operations/work-order-status";
import { OPEN_WORK_ORDER } from "@/server/inventory/stock.service";
import type { Can } from "./operations.queries";

// Detalle del parte diario / Informe diario de campo (pantalla y documentos Word/PDF).
// Todo convertido a números y strings. Los partes antiguos (sin los campos del
// formato SAT-CPP-IF) salen con null y listas vacías; sus actividades se toman del resumen.

const iso = (dt: Date | null | undefined) => (dt ? dt.toISOString().slice(0, 10) : null);
const num = (x: Prisma.Decimal | number | null | undefined) => (x == null ? 0 : typeof x === "number" ? x : x.toNumber());
const r2 = (n: number) => Math.round(n * 100) / 100;

export async function loadDailyLogDetail(dailyLogId: string, user: CurrentUser, can: Can) {
  const log = await prisma.dailyWorkLog.findUnique({
    where: { id: dailyLogId },
    include: {
      workOrder: {
        select: {
          id: true, number: true, title: true, status: true, functionalLocation: true, supervisorId: true, residentId: true, equipmentTag: true,
          resident: { select: { name: true } },
          supervisor: { select: { name: true } },
          quote: {
            select: {
              code: true, revision: true, title: true, location: true,
              client: { select: { businessName: true, ruc: true } },
              contact: { select: { name: true, position: true } },
            },
          },
          tasks: { select: { wbsItemId: true, plannedQty: true, cacheExecutedQty: true } },
        },
      },
      reportedBy: { select: { name: true, jobTitle: true } },
      approvedBy: { select: { name: true, jobTitle: true } },
      reviewedBy: { select: { name: true } },
      progress: { include: { wbsItem: { select: { code: true, description: true, unit: { select: { code: true } } } } } },
      labor: {
        include: {
          resource: { select: { code: true, name: true } },
          wbsItem: { select: { code: true } },
          employee: { select: { dni: true, jobTitle: { select: { name: true } } } },
        },
      },
      equipment: {
        include: {
          resource: { select: { code: true, name: true, equipment: { select: { brand: true, model: true, serialNumber: true } } } },
          wbsItem: { select: { code: true } },
        },
      },
      materials: {
        include: {
          resource: { select: { code: true, name: true, unit: { select: { code: true } } } },
          warehouse: { select: { code: true } },
          wbsItem: { select: { code: true } },
          inventoryMovement: { select: { documentRef: true } },
        },
      },
      photos: { orderBy: { sortOrder: "asc" }, select: { id: true, url: true, caption: true, fileKey: true, mimeType: true, width: true, height: true, sizeBytes: true, createdAt: true } },
    },
  });
  if (!log || !canAccessWorkOrder(user, log.workOrder)) return null;

  // Acumulado anterior: partes APROBADOS de fechas previas (o del turno día, si este es de noche)
  const previous = log.progress.length
    ? await prisma.dailyLogProgress.groupBy({
        by: ["wbsItemId"],
        where: {
          wbsItemId: { in: log.progress.map((p) => p.wbsItemId) },
          dailyLog: {
            workOrderId: log.workOrderId,
            status: "APROBADO",
            id: { not: log.id },
            OR: [{ logDate: { lt: log.logDate } }, ...(log.shift === "NOCHE" ? [{ logDate: log.logDate, shift: "DIA" as const }] : [])],
          },
        },
        _sum: { executedQty: true },
      })
    : [];
  const previousQty = new Map(previous.map((p) => [p.wbsItemId, num(p._sum.executedQty)]));

  // Vales de salida con que llegó a la OT cada material consumido (el consumo no genera otra salida)
  const vouchers = log.materials.length
    ? await prisma.inventoryMovement.findMany({
        where: { workOrderId: log.workOrderId, type: "SALIDA_CAMPO", resourceId: { in: log.materials.map((m) => m.resourceId) }, documentRef: { not: null } },
        distinct: ["resourceId", "documentRef"],
        orderBy: { movedAt: "asc" },
        select: { resourceId: true, documentRef: true },
      })
    : [];
  const vouchersByResource = new Map<string, string[]>();
  for (const v of vouchers) vouchersByResource.set(v.resourceId, [...(vouchersByResource.get(v.resourceId) ?? []), v.documentRef!]);

  const planned = new Map(log.workOrder.tasks.map((t) => [t.wbsItemId, { plannedQty: num(t.plannedQty), approvedQty: num(t.cacheExecutedQty) }]));
  const progress = log.progress
    .map((p) => {
      const before = previousQty.get(p.wbsItemId) ?? 0;
      return {
        code: p.wbsItem.code,
        description: p.wbsItem.description,
        unit: p.wbsItem.unit?.code ?? "",
        executedQty: num(p.executedQty),
        /** Acumulado aprobado antes de este parte */
        previousQty: before,
        /** Acumulado anterior + metrado del día */
        cumulativeQty: before + num(p.executedQty),
        plannedQty: planned.get(p.wbsItemId)?.plannedQty ?? 0,
        approvedQty: planned.get(p.wbsItemId)?.approvedQty ?? 0,
        notes: p.notes,
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code, "es", { numeric: true }));
  const labor = log.labor.map((l) => {
    const hours = num(l.normalHours) + num(l.overtime25Hours) + num(l.overtime35Hours);
    return {
      worker: l.workerName ?? "",
      dni: l.employee?.dni ?? null,
      position: l.employee?.jobTitle.name ?? l.resource.name,
      wbs: l.wbsItem?.code ?? null,
      headcount: l.headcount,
      normalHours: num(l.normalHours),
      overtime25Hours: num(l.overtime25Hours),
      overtime35Hours: num(l.overtime35Hours),
      manHours: r2(hours * l.headcount),
      cost: num(l.cacheCost),
    };
  });
  const isReporter = log.reportedById === user.id;
  const supervisorOnly = isFieldSupervisorOnly(user.roles);
  const isAdmin = user.roles.includes("ADMIN");
  const woOpen = (OPEN_WORK_ORDER as readonly string[]).includes(log.workOrder.status);
  const activities = readActivities(log.activities);

  return {
    id: log.id,
    number: log.number,
    status: log.status,
    date: iso(log.logDate)!,
    shift: log.shift,
    shiftStart: log.shiftStart,
    shiftEnd: log.shiftEnd,
    // Datos generales del informe de campo (SAT-CPP-IF); partes antiguos: el TAG de la OT
    equipmentTag: log.equipmentTag ?? log.workOrder.equipmentTag ?? null,
    maintenanceType: log.maintenanceType,
    workshop: log.workshop,
    checks: {
      equipmentRunning: log.equipmentRunning,
      lotoExecuted: log.lotoExecuted,
      toolsComplete: log.toolsComplete,
      sparesAvailable: log.sparesAvailable,
    },
    /** Actividades numeradas (partes antiguos: una por línea del resumen) */
    activities: activities ?? activitiesFromSummary(log.summary),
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
    reviewNote: log.reviewNote,
    reviewedBy: log.reviewedBy?.name ?? null,
    reviewedAt: log.reviewedAt?.toISOString() ?? null,
    submittedAt: log.submittedAt?.toISOString() ?? null,
    approvedAt: log.approvedAt?.toISOString() ?? null,
    reportedBy: { name: log.reportedBy.name, jobTitle: log.reportedBy.jobTitle },
    approvedBy: log.approvedBy ? { name: log.approvedBy.name, jobTitle: log.approvedBy.jobTitle } : null,
    workOrder: {
      id: log.workOrder.id,
      number: log.workOrder.number,
      title: log.workOrder.title,
      status: log.workOrder.status,
      location: log.workOrder.functionalLocation ?? log.workOrder.quote?.location ?? null,
      /** Nombre del proyecto (título de la cotización adjudicada) */
      project: log.workOrder.quote?.title ?? log.workOrder.title,
      resident: log.workOrder.resident?.name ?? null,
      supervisor: log.workOrder.supervisor?.name ?? null,
      quote: log.workOrder.quote ? `${log.workOrder.quote.code} Rev ${log.workOrder.quote.revision}` : null,
      client: log.workOrder.quote?.client.businessName ?? null,
      clientRuc: log.workOrder.quote?.client.ruc ?? null,
      /** Contacto del cliente en la cotización (supervisión del cliente) */
      clientContact: log.workOrder.quote?.contact ? [log.workOrder.quote.contact.name, log.workOrder.quote.contact.position].filter(Boolean).join(" — ") : null,
    },
    progress,
    labor,
    equipment: log.equipment.map((e) => {
      const f = e.resource.equipment;
      return {
        name: `${e.resource.code} · ${e.resource.name}`,
        /** Marca · modelo · serie (trazabilidad de instrumentos de calibración) */
        detail: f ? [f.brand, f.model, f.serialNumber ? `S/N ${f.serialNumber}` : null].filter(Boolean).join(" · ") || null : null,
        wbs: e.wbsItem?.code ?? null,
        operatingHours: num(e.operatingHours),
        standbyHours: num(e.standbyHours),
        cost: num(e.cacheCost),
      };
    }),
    materials: log.materials.map((m) => {
      // Partes antiguos: la salida la generó la aprobación (su vale); ahora: los vales del despacho a la OT
      const documents = m.inventoryMovement?.documentRef ? [m.inventoryMovement.documentRef] : (vouchersByResource.get(m.resourceId) ?? []);
      return {
        name: `${m.resource.code} · ${m.resource.name}`,
        unit: m.resource.unit.code,
        warehouse: m.warehouse?.code ?? "—",
        wbs: m.wbsItem?.code ?? null,
        quantity: num(m.quantity),
        cost: num(m.cacheCost),
        documents,
        documentRef: documents.length ? documents.join(", ") : null,
      };
    }),
    photos: log.photos.map((p) => ({ id: p.id, url: p.url, caption: p.caption, fileKey: p.fileKey, mimeType: p.mimeType, width: p.width, height: p.height, sizeBytes: p.sizeBytes, takenAt: p.createdAt.toISOString() })),
    totals: {
      manHours: r2(labor.reduce((s, l) => s + l.manHours, 0)),
      workers: labor.reduce((s, l) => s + l.headcount, 0),
      laborCost: r2(labor.reduce((s, l) => s + l.cost, 0)),
      equipmentHours: r2(log.equipment.reduce((s, e) => s + num(e.operatingHours), 0)),
    },
    can: {
      edit: woOpen && can("daily_log", "UPDATE") && canEditDailyLog(user, log, log.workOrder),
      review: log.status === "ENVIADO" && can("daily_log", "APPROVE") && !supervisorOnly,
      reviewBlocked: isReporter && !isAdmin ? "Lo revisa una persona distinta de quien lo registró" : null,
      delete: log.status !== "APROBADO" && can("daily_log", "UPDATE") && !isWorkOrderClosed(log.workOrder.status) && (!supervisorOnly || isReporter),
    },
  };
}

export type DailyLogDetail = NonNullable<Awaited<ReturnType<typeof loadDailyLogDetail>>>;
