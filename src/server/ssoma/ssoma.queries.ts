import "server-only";
import type { PetarType, Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { fieldFitness } from "@/lib/hr/tareo";
import { findProcedure, PROCEDURES } from "@/lib/library/procedures";
import { workOrderScope } from "@/lib/operations/scope";
import { colorFor, normalizeColorCode, periodOf, type ColorOfMonth } from "@/lib/ssoma/catalog";
import { ipercLevels, petarFor, type SafetyFileProcedure } from "@/lib/ssoma/safety-file";
import { safetyTasks, uploadedProcedures } from "./safety-file.service";
import { signaturesFor, type SignatureView } from "./signature";

/** Consultas de lectura del módulo SSOMA (páginas y tarjeta del tablero). */

const OPEN_WO = ["PLANIFICADA", "LIBERADA", "EN_EJECUCION"] as const;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (dt: Date) => dt.toISOString().slice(0, 10);
const fullName = (e: { firstName: string; lastName: string }) => `${e.lastName}, ${e.firstName}`;

export interface WorkerSnap {
  id: string;
  dni: string;
  name: string;
  jobTitle: string;
}

export async function colorCode(): Promise<ColorOfMonth[]> {
  const row = await prisma.companySetting.findUnique({ where: { key: "ssoma.colorCode" } });
  return normalizeColorCode(row?.value);
}

/** OT abiertas al alcance del usuario (para los formularios de campo). */
export async function workOrderOptions(user: CurrentUser) {
  const rows = await prisma.workOrder.findMany({
    where: { status: { in: [...OPEN_WO] }, ...workOrderScope(user) },
    orderBy: { number: "desc" },
    select: { id: true, number: true, title: true, status: true, functionalLocation: true },
  });
  return rows;
}
export type WorkOrderOption = Awaited<ReturnType<typeof workOrderOptions>>[number];

/** Partidas de cada OT con sus PETS y los PETAR que exigen (para PETAR y ATS). */
export async function taskOptions(workOrderIds: string[]) {
  const out: Record<string, { wbsItemId: string; code: string; description: string; procedures: string[]; petar: PetarType[]; hazards: { hazard: string; control: string }[] }[]> = {};
  for (const id of workOrderIds) {
    const tasks = await safetyTasks(prisma, id, { persistSuggestions: false });
    out[id] = tasks.map((t) => ({
      wbsItemId: t.wbsItemId,
      code: t.code,
      description: t.description,
      procedures: t.procedureCodes,
      petar: petarFor(t.procedureCodes),
      hazards: t.procedureCodes.flatMap((c) => findProcedure(c)?.hazards.map(([hazard, control]) => ({ hazard, control })) ?? []),
    }));
  }
  return out;
}
export type TaskOption = Awaited<ReturnType<typeof taskOptions>>[string][number];

/** Personal activo con su habilitación en `onDate`; primero la cuadrilla de las OT indicadas. */
export async function employeeOptions(onDate: string, workOrderIds: string[] = []) {
  const [employees, crewRows] = await Promise.all([
    prisma.employee.findMany({
      where: { isActive: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, dni: true, firstName: true, lastName: true, sctrExpiry: true, emoExpiry: true, emoResult: true, jobTitle: { select: { name: true } } },
    }),
    workOrderIds.length
      ? prisma.dailyLogLabor.findMany({ where: { employeeId: { not: null }, dailyLog: { workOrderId: { in: workOrderIds } } }, select: { employeeId: true, dailyLog: { select: { workOrderId: true } } } })
      : Promise.resolve([]),
  ]);
  const crew = new Map<string, Set<string>>();
  for (const r of crewRows) {
    const set = crew.get(r.employeeId!) ?? new Set<string>();
    set.add(r.dailyLog.workOrderId);
    crew.set(r.employeeId!, set);
  }
  return employees.map((e) => {
    const fit = fieldFitness({ sctrExpiry: e.sctrExpiry && iso(e.sctrExpiry), emoExpiry: e.emoExpiry && iso(e.emoExpiry), emoResult: e.emoResult }, onDate);
    return { id: e.id, dni: e.dni, name: fullName(e), jobTitle: e.jobTitle.name, fitOk: fit.ok, fitBlocks: fit.blocks, fitWarnings: fit.warnings, workOrderIds: [...(crew.get(e.id) ?? [])] };
  });
}
export type EmployeeOption = Awaited<ReturnType<typeof employeeOptions>>[number];

// -----------------------------------------------------------------------------
//  Panel SSOMA
// -----------------------------------------------------------------------------

export async function ssomaHub(user: CurrentUser, today: string) {
  const scope = workOrderScope(user);
  const period = periodOf(today);
  const [wos, code, employees, inspections, equipment] = await Promise.all([
    prisma.workOrder.findMany({
      where: { status: { in: [...OPEN_WO] }, ...scope },
      orderBy: { number: "desc" },
      select: {
        id: true,
        number: true,
        title: true,
        status: true,
        quote: { select: { code: true, client: { select: { businessName: true } } } },
        safetyFile: { select: { petarTypes: true, procedures: true, compiledAt: true } },
        ipercRows: { select: { peopleIdx: true, procedureIdx: true, trainingIdx: true, exposureIdx: true, severity: true, residualProb: true, residualSeverity: true } },
        safetyTalks: { where: { talkDate: day(today) }, select: { shift: true, topic: true, attendeeCount: true } },
        workPermits: { where: { workDate: day(today) }, select: { status: true, type: true } },
        safetyAnalyses: { where: { workDate: day(today) }, select: { id: true } },
      },
    }),
    colorCode(),
    prisma.employee.findMany({ where: { isActive: true }, select: { sctrExpiry: true, emoExpiry: true, emoResult: true } }),
    prisma.toolInspection.groupBy({ by: ["result"], where: { period }, _count: { _all: true } }),
    prisma.equipment.findMany({ where: { status: { not: "BAJA" }, resource: { isActive: true, unit: { code: { not: "%MO" } } } }, select: { resourceId: true, status: true } }),
  ]);
  const inspectedNow = new Set(
    (await prisma.toolInspection.findMany({ where: { period, result: "APTO" }, select: { resourceId: true }, distinct: ["resourceId"] })).map((r) => r.resourceId),
  );
  let unfit = 0;
  let expiring = 0;
  for (const e of employees) {
    const f = fieldFitness({ sctrExpiry: e.sctrExpiry && iso(e.sctrExpiry), emoExpiry: e.emoExpiry && iso(e.emoExpiry), emoResult: e.emoResult }, today);
    if (!f.ok) unfit++;
    else if (f.warnings.length) expiring++;
  }
  const rows = wos.map((w) => {
    const levels = w.ipercRows.map((r) => ipercLevels(r));
    const procedures = (w.safetyFile?.procedures as unknown as SafetyFileProcedure[] | undefined) ?? [];
    return {
      id: w.id,
      number: w.number,
      title: w.title,
      status: w.status,
      client: w.quote?.client.businessName ?? null,
      quoteCode: w.quote?.code ?? null,
      hasFile: !!w.safetyFile,
      compiledAt: w.safetyFile?.compiledAt.toISOString() ?? null,
      procedures: procedures.length,
      petarTypes: w.safetyFile?.petarTypes ?? [],
      iperc: levels.length,
      ipercSignificant: levels.filter((l) => (l.residual ?? l.initial).significant).length,
      talkToday: w.safetyTalks[0] ?? null,
      permitsToday: { authorized: w.workPermits.filter((p) => p.status === "AUTORIZADO" || p.status === "CERRADO").length, draft: w.workPermits.filter((p) => p.status === "BORRADOR").length },
      atsToday: w.safetyAnalyses.length,
    };
  });
  const byResult = Object.fromEntries(inspections.map((i) => [i.result, i._count._all]));
  const active = equipment.filter((e) => e.status !== "EN_MANTENIMIENTO");
  return {
    color: colorFor(period, code),
    period,
    rows,
    kpi: {
      openWorkOrders: rows.length,
      inExecution: rows.filter((r) => r.status === "EN_EJECUCION").length,
      talksToday: rows.filter((r) => r.talkToday).length,
      permitsAuthorized: rows.reduce((s, r) => s + r.permitsToday.authorized, 0),
      permitsDraft: rows.reduce((s, r) => s + r.permitsToday.draft, 0),
      atsToday: rows.reduce((s, r) => s + r.atsToday, 0),
      inspectionsApto: byResult.APTO ?? 0,
      inspectionsNoApto: byResult.NO_APTO ?? 0,
      equipmentPending: active.filter((e) => !inspectedNow.has(e.resourceId)).length,
      equipmentInMaintenance: equipment.length - active.length,
      workersUnfit: unfit,
      workersExpiring: expiring,
    },
  };
}

/** Indicadores para la tarjeta del tablero. */
export async function ssomaDashboardCard(user: CurrentUser, today: string) {
  const hub = await ssomaHub(user, today);
  const execNoTalk = hub.rows.filter((r) => r.status === "EN_EJECUCION" && !r.talkToday).map((r) => r.number);
  return { color: hub.color, kpi: hub.kpi, execNoTalk };
}

// -----------------------------------------------------------------------------
//  Legajo técnico de seguridad de la OT
// -----------------------------------------------------------------------------

export async function safetyFileData(workOrderId: string) {
  const wo = await prisma.workOrder.findUnique({
    where: { id: workOrderId },
    select: {
      id: true,
      number: true,
      title: true,
      status: true,
      supervisorId: true,
      functionalLocation: true,
      plannedStart: true,
      plannedEnd: true,
      quote: { select: { id: true, code: true, client: { select: { businessName: true } } } },
      resident: { select: { name: true } },
      supervisor: { select: { name: true } },
      safetyFile: { select: { procedures: true, petarTypes: true, compiledAt: true, compiledBy: { select: { name: true } } } },
    },
  });
  if (!wo) return null;
  const [tasks, links, iperc, uploaded, permits, ats, talks] = await Promise.all([
    safetyTasks(prisma, workOrderId, { persistSuggestions: false }),
    prisma.wbsItemProcedure.findMany({ where: { wbsItem: { workOrderTasks: { some: { workOrderId } } } }, select: { wbsItemId: true, procedureCode: true, source: true } }),
    prisma.ipercRow.findMany({ where: { workOrderId }, orderBy: { sortOrder: "asc" } }),
    uploadedProcedures(prisma),
    prisma.workPermit.groupBy({ by: ["status"], where: { workOrderId }, _count: { _all: true } }),
    prisma.safetyAnalysis.count({ where: { workOrderId } }),
    prisma.safetyTalk.count({ where: { workOrderId } }),
  ]);
  const source = new Map<string, string>();
  for (const l of links) source.set(l.wbsItemId, source.get(l.wbsItemId) === "MANUAL" || l.source === "MANUAL" ? "MANUAL" : "AUTO");
  const procedures = (wo.safetyFile?.procedures as unknown as SafetyFileProcedure[] | undefined) ?? [];

  // Difusión: trabajadores de la obra que firmaron cada PETS (versión vigente)
  const crewIds = new Set(
    (await prisma.dailyLogLabor.findMany({ where: { employeeId: { not: null }, dailyLog: { workOrderId } }, select: { employeeId: true }, distinct: ["employeeId"] })).map((r) => r.employeeId!),
  );
  for (const t of await prisma.safetyTalk.findMany({ where: { workOrderId }, select: { attendeeIds: true } })) t.attendeeIds.forEach((id) => crewIds.add(id));
  const acks = procedures.length
    ? await prisma.procedureAck.findMany({ where: { procedureCode: { in: procedures.map((p) => p.code) } }, select: { procedureCode: true, procedureVersion: true, employeeId: true } })
    : [];
  const ackBy = (p: SafetyFileProcedure) => acks.filter((a) => a.procedureCode === p.code && a.procedureVersion === p.version);

  return {
    wo: {
      id: wo.id,
      number: wo.number,
      title: wo.title,
      status: wo.status,
      supervisorId: wo.supervisorId,
      location: wo.functionalLocation,
      plannedStart: wo.plannedStart ? iso(wo.plannedStart) : null,
      plannedEnd: wo.plannedEnd ? iso(wo.plannedEnd) : null,
      quoteId: wo.quote?.id ?? null,
      quoteCode: wo.quote?.code ?? null,
      client: wo.quote?.client.businessName ?? null,
      resident: wo.resident?.name ?? null,
      supervisor: wo.supervisor?.name ?? null,
    },
    file: wo.safetyFile
      ? { compiledAt: wo.safetyFile.compiledAt.toISOString(), compiledBy: wo.safetyFile.compiledBy.name, petarTypes: wo.safetyFile.petarTypes }
      : null,
    procedures: procedures.map((p) => ({ ...p, acks: ackBy(p).length, crewAcks: ackBy(p).filter((a) => crewIds.has(a.employeeId)).length })),
    crewSize: crewIds.size,
    tasks: tasks.map((t) => ({ ...t, petar: petarFor(t.procedureCodes), source: source.get(t.wbsItemId) ?? "SUGERIDO" })),
    iperc: iperc.map((r) => ({
      id: r.id,
      wbsItemId: r.wbsItemId,
      activity: r.activity,
      task: r.task,
      hazard: r.hazard,
      risk: r.risk,
      peopleIdx: r.peopleIdx,
      procedureIdx: r.procedureIdx,
      trainingIdx: r.trainingIdx,
      exposureIdx: r.exposureIdx,
      severity: r.severity,
      controls: r.controls,
      residualProb: r.residualProb,
      residualSeverity: r.residualSeverity,
      responsible: r.responsible,
      procedureCode: r.procedureCode,
    })),
    procedureOptions: [
      ...PROCEDURES.map((p) => ({ code: p.code, title: p.title, docType: p.docType as string, petar: p.petar ?? [] })),
      ...[...uploaded.values()].filter((u) => !findProcedure(u.code)).map((u) => ({ code: u.code, title: u.title, docType: u.docType, petar: [] as PetarType[] })),
    ],
    counts: {
      permits: Object.fromEntries(permits.map((p) => [p.status, p._count._all])) as Record<string, number>,
      ats,
      talks,
    },
  };
}
export type SafetyFileData = NonNullable<Awaited<ReturnType<typeof safetyFileData>>>;

// -----------------------------------------------------------------------------
//  PETAR y ATS
// -----------------------------------------------------------------------------

export interface RecordFilters {
  workOrderId?: string;
  from?: string;
  to?: string;
}

function dateRange(f: RecordFilters, field: string): Prisma.WorkPermitWhereInput {
  const range: { gte?: Date; lte?: Date } = {};
  if (f.from) range.gte = day(f.from);
  if (f.to) range.lte = day(f.to);
  return Object.keys(range).length ? { [field]: range } : {};
}

export async function permitList(user: CurrentUser, f: RecordFilters & { status?: string }) {
  const rows = await prisma.workPermit.findMany({
    where: {
      workOrder: workOrderScope(user),
      ...(f.workOrderId ? { workOrderId: f.workOrderId } : {}),
      ...(f.status ? { status: f.status as "BORRADOR" } : {}),
      ...dateRange(f, "workDate"),
    },
    orderBy: [{ workDate: "desc" }, { number: "desc" }],
    take: 300,
    select: { id: true, number: true, type: true, workDate: true, status: true, location: true, workerIds: true, workOrder: { select: { number: true } } },
  });
  const sigs = await signaturesFor(prisma, "WorkPermit", rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    type: r.type,
    workDate: iso(r.workDate),
    status: r.status,
    location: r.location,
    workers: r.workerIds.length,
    workOrder: r.workOrder.number,
    signedBy: (sigs.get(r.id) ?? []).map((s) => s.role),
  }));
}

export async function permitDetail(id: string) {
  const p = await prisma.workPermit.findUnique({
    where: { id },
    include: { workOrder: { select: { id: true, number: true, title: true, status: true, supervisorId: true } }, createdBy: { select: { name: true } } },
  });
  if (!p) return null;
  const [sigs, tasks] = await Promise.all([
    signaturesFor(prisma, "WorkPermit", [p.id]),
    prisma.wbsItem.findMany({ where: { id: { in: p.wbsItemIds } }, select: { id: true, code: true, description: true } }),
  ]);
  return {
    id: p.id,
    number: p.number,
    type: p.type,
    status: p.status,
    workDate: iso(p.workDate),
    startTime: p.startTime,
    endTime: p.endTime,
    location: p.location,
    description: p.description,
    workers: p.workers as unknown as WorkerSnap[],
    checklist: p.checklist as unknown as { key: string; label: string; answer: "SI" | "NO" | "NA" | null }[],
    ppe: p.ppe,
    authorizedAt: p.authorizedAt?.toISOString() ?? null,
    closedAt: p.closedAt?.toISOString() ?? null,
    closeNote: p.closeNote,
    createdBy: p.createdBy.name,
    createdAt: p.createdAt.toISOString(),
    workOrder: p.workOrder,
    tasks: tasks.map((t) => `${t.code} ${t.description}`),
    signatures: sigs.get(p.id) ?? ([] as SignatureView[]),
  };
}
export type PermitDetail = NonNullable<Awaited<ReturnType<typeof permitDetail>>>;

export async function atsList(user: CurrentUser, f: RecordFilters) {
  const rows = await prisma.safetyAnalysis.findMany({
    where: { workOrder: workOrderScope(user), ...(f.workOrderId ? { workOrderId: f.workOrderId } : {}), ...(dateRange(f, "workDate") as Prisma.SafetyAnalysisWhereInput) },
    orderBy: [{ workDate: "desc" }, { number: "desc" }],
    take: 300,
    select: { id: true, number: true, workDate: true, shift: true, activity: true, workerIds: true, steps: true, workOrder: { select: { number: true } }, createdBy: { select: { name: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    workDate: iso(r.workDate),
    shift: r.shift,
    activity: r.activity,
    workers: r.workerIds.length,
    steps: Array.isArray(r.steps) ? r.steps.length : 0,
    workOrder: r.workOrder.number,
    createdBy: r.createdBy.name,
  }));
}

export async function atsDetail(id: string) {
  const a = await prisma.safetyAnalysis.findUnique({
    where: { id },
    include: { workOrder: { select: { id: true, number: true, title: true, supervisorId: true } }, createdBy: { select: { name: true } } },
  });
  if (!a) return null;
  const [sigs, task] = await Promise.all([
    signaturesFor(prisma, "SafetyAnalysis", [a.id]),
    a.wbsItemId ? prisma.wbsItem.findUnique({ where: { id: a.wbsItemId }, select: { code: true, description: true } }) : null,
  ]);
  return {
    id: a.id,
    number: a.number,
    workDate: iso(a.workDate),
    shift: a.shift,
    activity: a.activity,
    location: a.location,
    task: task ? `${task.code} ${task.description}` : null,
    steps: a.steps as unknown as { step: string; hazards: string; controls: string }[],
    ppe: a.ppe,
    workers: a.workers as unknown as WorkerSnap[],
    workOrder: a.workOrder,
    createdBy: a.createdBy.name,
    createdAt: a.createdAt.toISOString(),
    signatures: sigs.get(a.id) ?? [],
  };
}

// -----------------------------------------------------------------------------
//  Charlas, inspecciones, EPP e inducciones
// -----------------------------------------------------------------------------

export async function talkList(user: CurrentUser, f: RecordFilters) {
  const rows = await prisma.safetyTalk.findMany({
    where: { workOrder: workOrderScope(user), ...(f.workOrderId ? { workOrderId: f.workOrderId } : {}), ...(dateRange(f, "talkDate") as Prisma.SafetyTalkWhereInput) },
    orderBy: [{ talkDate: "desc" }, { createdAt: "desc" }],
    take: 300,
    select: { id: true, talkDate: true, shift: true, topic: true, speaker: true, durationMin: true, attendees: true, attendeeCount: true, notes: true, workOrder: { select: { number: true } }, createdBy: { select: { name: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    talkDate: iso(r.talkDate),
    shift: r.shift,
    topic: r.topic,
    speaker: r.speaker,
    durationMin: r.durationMin,
    attendees: r.attendees as unknown as WorkerSnap[],
    attendeeCount: r.attendeeCount,
    notes: r.notes,
    workOrder: r.workOrder.number,
    createdBy: r.createdBy.name,
  }));
}

/** Equipos y herramientas con su inspección del mes (cinta de color) y el historial reciente. */
export async function inspectionData(period: string) {
  const [code, equipment, history] = await Promise.all([
    colorCode(),
    prisma.equipment.findMany({
      // Las líneas «% de la mano de obra» (herramientas manuales del APU) no se inspeccionan
      where: { status: { not: "BAJA" }, resource: { isActive: true, unit: { code: { not: "%MO" } } } },
      orderBy: { resource: { code: "asc" } },
      select: {
        resourceId: true,
        status: true,
        serialNumber: true,
        currentWorkOrder: { select: { number: true } },
        resource: { select: { code: true, name: true, toolInspections: { where: { period }, orderBy: [{ inspectedOn: "desc" }, { createdAt: "desc" }], take: 1, select: { result: true, color: true, inspectedOn: true } } } },
      },
    }),
    prisma.toolInspection.findMany({
      orderBy: [{ inspectedOn: "desc" }, { createdAt: "desc" }],
      take: 100,
      select: { id: true, inspectedOn: true, period: true, color: true, result: true, notes: true, checklist: true, resource: { select: { code: true, name: true } }, inspector: { select: { name: true } } },
    }),
  ]);
  return {
    code,
    color: colorFor(period, code),
    equipment: equipment.map((e) => {
      const last = e.resource.toolInspections[0];
      return {
        resourceId: e.resourceId,
        code: e.resource.code,
        name: e.resource.name,
        serial: e.serialNumber,
        status: e.status,
        workOrder: e.currentWorkOrder?.number ?? null,
        inspection: last ? { result: last.result, color: last.color, date: iso(last.inspectedOn) } : null,
      };
    }),
    history: history.map((h) => ({
      id: h.id,
      date: iso(h.inspectedOn),
      period: h.period,
      color: h.color,
      result: h.result,
      notes: h.notes,
      failed: (h.checklist as { label: string; ok: boolean | null }[]).filter((c) => c.ok === false).map((c) => c.label),
      code: h.resource.code,
      name: h.resource.name,
      inspector: h.inspector.name,
    })),
  };
}

export async function ppeList(employeeId?: string) {
  const rows = await prisma.ppeDelivery.findMany({
    where: employeeId ? { employeeId } : {},
    orderBy: [{ deliveredOn: "desc" }, { createdAt: "desc" }],
    take: 200,
    select: { id: true, deliveredOn: true, reason: true, items: true, notes: true, employee: { select: { firstName: true, lastName: true, dni: true } }, deliveredBy: { select: { name: true } } },
  });
  const sigs = await signaturesFor(prisma, "PpeDelivery", rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    date: iso(r.deliveredOn),
    reason: r.reason,
    items: r.items as unknown as { item: string; qty: number; size: string | null }[],
    notes: r.notes,
    worker: fullName(r.employee),
    dni: r.employee.dni,
    deliveredBy: r.deliveredBy.name,
    signature: sigs.get(r.id)?.[0]?.src ?? null,
  }));
}

export async function inductionList() {
  const rows = await prisma.employeeTraining.findMany({
    where: { kind: "INDUCCION" },
    orderBy: [{ completedAt: "desc" }, { createdAt: "desc" }],
    take: 300,
    select: { id: true, name: true, provider: true, hours: true, completedAt: true, expiresAt: true, employee: { select: { firstName: true, lastName: true, dni: true, isActive: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    provider: r.provider,
    hours: r.hours?.toNumber() ?? null,
    completedAt: iso(r.completedAt),
    expiresAt: r.expiresAt ? iso(r.expiresAt) : null,
    worker: fullName(r.employee),
    dni: r.employee.dni,
    active: r.employee.isActive,
  }));
}

// -----------------------------------------------------------------------------
//  Difusión de PETS
// -----------------------------------------------------------------------------

/** Firmas de difusión por código (versión vigente) para la lista de la biblioteca. */
export async function ackCounts(): Promise<Record<string, number>> {
  const rows = await prisma.procedureAck.groupBy({ by: ["procedureCode", "procedureVersion"], _count: { _all: true } });
  const out: Record<string, number> = {};
  const uploaded = await uploadedProcedures(prisma);
  for (const r of rows) {
    const current = findProcedure(r.procedureCode)?.version ?? uploaded.get(r.procedureCode.toUpperCase())?.version;
    if (current === r.procedureVersion) out[r.procedureCode] = (out[r.procedureCode] ?? 0) + r._count._all;
  }
  return out;
}

export async function procedureAcks(code: string, version: string) {
  const rows = await prisma.procedureAck.findMany({
    where: { procedureCode: code },
    orderBy: [{ ackDate: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      procedureVersion: true,
      ackDate: true,
      employee: { select: { id: true, firstName: true, lastName: true, dni: true } },
      workOrder: { select: { number: true } },
      instructor: { select: { name: true } },
    },
  });
  const sigs = await signaturesFor(prisma, "ProcedureAck", rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    version: r.procedureVersion,
    current: r.procedureVersion === version,
    date: iso(r.ackDate),
    employeeId: r.employee.id,
    worker: fullName(r.employee),
    dni: r.employee.dni,
    workOrder: r.workOrder?.number ?? null,
    instructor: r.instructor.name,
    signature: sigs.get(r.id)?.[0]?.src ?? null,
  }));
}
