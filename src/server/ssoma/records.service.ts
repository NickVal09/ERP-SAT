import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { fieldFitness } from "@/lib/hr/tareo";
import { findProcedure } from "@/lib/library/procedures";
import { canAccessWorkOrder } from "@/lib/operations/scope";
import { canSignAs, canSsoma, PETAR_SIGNERS, SIGNER_LABEL } from "@/lib/ssoma/access";
import { checklistIssues, colorFor, inspectionResult, normalizeColorCode, PETAR_CHECKLIST, PETAR_LABEL, periodOf, TOOL_CHECKLIST, type ColorOfMonth } from "@/lib/ssoma/catalog";
import {
  ackSchema,
  atsSchema,
  colorCodeSchema,
  inductionSchema,
  inspectionSchema,
  permitCloseSchema,
  permitSchema,
  permitSignSchema,
  ppeSchema,
  talkSchema,
} from "@/lib/validation/ssoma";
import { BusinessError, toFailure } from "@/server/quotes/budget.service";
import { nextNumber } from "@/server/sequence";
import { parseSignature, saveSignature } from "./signature";
import { uploadedProcedures } from "./safety-file.service";

/**
 * Registros SSOMA de campo: PETAR (permiso de trabajo de alto riesgo), ATS,
 * charla de 5 minutos, inspección pre-uso con cinta del mes, entrega de EPP,
 * inducción y difusión de PETS. Cada registro queda en la bitácora (AuditLog).
 */

type Tx = Prisma.TransactionClient;
type Failure = { ok: false; error: string };
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (dt: Date) => dt.toISOString().slice(0, 10);
const json = (v: unknown) => v as Prisma.InputJsonValue;

export const COLOR_CODE_KEY = "ssoma.colorCode";

export async function loadColorCode(db: Tx | typeof prisma): Promise<ColorOfMonth[]> {
  const row = await db.companySetting.findUnique({ where: { key: COLOR_CODE_KEY } });
  return normalizeColorCode(row?.value);
}

function assertCan(user: CurrentUser, action: "CREATE" | "UPDATE" | "APPROVE", what: string) {
  if (!canSsoma(user, action)) throw new BusinessError(`No tiene permiso para ${what}.`);
}

/** OT abierta y al alcance del usuario (el supervisor de campo solo las suyas). */
async function openWorkOrder(tx: Tx, user: CurrentUser, workOrderId: string) {
  const wo = await tx.workOrder.findUnique({ where: { id: workOrderId }, select: { id: true, number: true, status: true, supervisorId: true } });
  if (!wo) throw new BusinessError("Orden de trabajo inexistente.");
  if (!canAccessWorkOrder(user, wo)) throw new BusinessError(`La ${wo.number} no está asignada a usted.`);
  if (!["PLANIFICADA", "LIBERADA", "EN_EJECUCION"].includes(wo.status)) throw new BusinessError(`La ${wo.number} está ${wo.status.toLowerCase()}: no admite registros de campo.`);
  return wo;
}

/** Trabajadores activos con su nombre para el registro; `checkFitOn` exige SCTR/EMO vigentes ese día. */
async function workersSnapshot(tx: Tx, ids: string[], checkFitOn?: string) {
  const unique = [...new Set(ids)];
  const rows = await tx.employee.findMany({
    where: { id: { in: unique } },
    select: { id: true, dni: true, firstName: true, lastName: true, isActive: true, sctrExpiry: true, emoExpiry: true, emoResult: true, jobTitle: { select: { name: true } } },
  });
  if (rows.length !== unique.length) throw new BusinessError("Uno de los trabajadores no existe.");
  const unfit: string[] = [];
  for (const e of rows) {
    if (!e.isActive) throw new BusinessError(`${e.lastName}, ${e.firstName} está dado de baja.`);
    if (checkFitOn) {
      const fit = fieldFitness({ sctrExpiry: e.sctrExpiry && iso(e.sctrExpiry), emoExpiry: e.emoExpiry && iso(e.emoExpiry), emoResult: e.emoResult }, checkFitOn);
      if (!fit.ok) unfit.push(`${e.lastName}, ${e.firstName} (${fit.blocks.join(", ")})`);
    }
  }
  if (unfit.length) throw new BusinessError(`Personal no habilitado el ${checkFitOn}: ${unfit.join("; ")}. Actualice su ficha en RR. HH. o retírelo.`);
  const byId = new Map(rows.map((e) => [e.id, e]));
  return unique.map((id) => {
    const e = byId.get(id)!;
    return { id: e.id, dni: e.dni, name: `${e.lastName}, ${e.firstName}`, jobTitle: e.jobTitle.name };
  });
}

async function assertTasks(tx: Tx, workOrderId: string, wbsItemIds: string[]) {
  if (wbsItemIds.length === 0) return;
  const n = await tx.workOrderTask.count({ where: { workOrderId, wbsItemId: { in: wbsItemIds } } });
  if (n !== new Set(wbsItemIds).size) throw new BusinessError("Una de las partidas no pertenece a la orden de trabajo.");
}

// -----------------------------------------------------------------------------
//  PETAR
// -----------------------------------------------------------------------------

export async function createPermit(user: CurrentUser, raw: unknown): Promise<{ ok: true; id: string; number: string } | Failure> {
  try {
    assertCan(user, "CREATE", "emitir PETAR");
    const input = permitSchema.parse(raw);
    if (input.startTime && input.endTime && input.startTime >= input.endTime) throw new BusinessError("La hora de fin debe ser posterior a la de inicio.");
    return await prisma.$transaction(async (tx) => {
      const wo = await openWorkOrder(tx, user, input.workOrderId);
      await assertTasks(tx, wo.id, input.wbsItemIds);
      const workers = await workersSnapshot(tx, input.workerIds, input.workDate);
      const items = PETAR_CHECKLIST[input.type];
      // Condición crítica en NO (o sin responder): el trabajo no procede y el permiso no se emite
      const issues = checklistIssues(items, input.checklist);
      if (issues.length) throw new BusinessError(`No se emite el PETAR: ${issues.join("; ")}. Corrija las condiciones antes de iniciar el trabajo.`);
      const checklist = items.map((it) => ({ key: it.key, label: it.label, answer: input.checklist[it.key] ?? null }));
      const number = await nextNumber(tx, "PETAR", day(input.workDate));
      const permit = await tx.workPermit.create({
        data: {
          number,
          workOrderId: wo.id,
          type: input.type,
          workDate: day(input.workDate),
          startTime: input.startTime ?? null,
          endTime: input.endTime ?? null,
          location: input.location,
          description: input.description,
          wbsItemIds: [...new Set(input.wbsItemIds)],
          workerIds: workers.map((w) => w.id),
          workers: json(workers),
          checklist: json(checklist),
          ppe: input.ppe,
          createdById: user.id,
        },
      });
      await tx.auditLog.create({ data: { userId: user.id, action: "CREATE", entity: "WorkPermit", entityId: permit.id, after: { number, type: input.type, workOrder: wo.number, date: input.workDate, workers: workers.length } } });
      return { ok: true as const, id: permit.id, number };
    });
  } catch (e) {
    return toFailure(e);
  }
}

/** Firma del supervisor SSOMA o del residente; con ambas firmas el PETAR queda AUTORIZADO. */
export async function signPermit(user: CurrentUser, raw: unknown): Promise<{ ok: true; status: string } | Failure> {
  try {
    assertCan(user, "APPROVE", "firmar PETAR");
    const input = permitSignSchema.parse(raw);
    if (!canSignAs(user, input.role)) throw new BusinessError(`Solo el ${SIGNER_LABEL[input.role].toLowerCase()} firma en este casillero.`);
    const png = parseSignature(input.signature.dataUrl);
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM work_permits WHERE id = ${input.permitId} FOR UPDATE`;
      const p = await tx.workPermit.findUnique({ where: { id: input.permitId } });
      if (!p) throw new BusinessError("PETAR inexistente.");
      if (p.status !== "BORRADOR") throw new BusinessError(`El ${p.number} ya está ${p.status.toLowerCase()}.`);
      await openWorkOrder(tx, user, p.workOrderId);
      const answers = Object.fromEntries((p.checklist as { key: string; answer: "SI" | "NO" | "NA" | null }[]).map((c) => [c.key, c.answer ?? undefined]));
      const issues = checklistIssues(PETAR_CHECKLIST[p.type], answers);
      if (issues.length) throw new BusinessError(`No se puede autorizar el ${p.number}: ${issues.join("; ")}.`);
      const already = await tx.safetySignature.findFirst({ where: { entity: "WorkPermit", entityId: p.id, role: input.role }, select: { signerName: true } });
      if (already) throw new BusinessError(`El casillero ${SIGNER_LABEL[input.role]} ya lo firmó ${already.signerName}.`);
      await saveSignature(tx, { entity: "WorkPermit", entityId: p.id, role: input.role, signerName: input.signature.signerName, userId: user.id, png });
      const roles = new Set((await tx.safetySignature.findMany({ where: { entity: "WorkPermit", entityId: p.id }, select: { role: true } })).map((s) => s.role));
      const authorized = PETAR_SIGNERS.every((r) => roles.has(r));
      if (authorized) await tx.workPermit.update({ where: { id: p.id }, data: { status: "AUTORIZADO", authorizedAt: new Date() } });
      await tx.auditLog.create({
        data: { userId: user.id, action: authorized ? "APPROVE" : "UPDATE", entity: "WorkPermit", entityId: p.id, after: { number: p.number, signedAs: input.role, signer: input.signature.signerName, status: authorized ? "AUTORIZADO" : p.status } },
      });
      return { ok: true as const, status: authorized ? "AUTORIZADO" : p.status };
    });
  } catch (e) {
    return toFailure(e);
  }
}

export async function closePermit(user: CurrentUser, raw: unknown): Promise<{ ok: true; status: string } | Failure> {
  try {
    assertCan(user, "CREATE", "cerrar o anular PETAR");
    const input = permitCloseSchema.parse(raw);
    return await prisma.$transaction(async (tx) => {
      const p = await tx.workPermit.findUnique({ where: { id: input.permitId } });
      if (!p) throw new BusinessError("PETAR inexistente.");
      await openWorkOrder(tx, user, p.workOrderId);
      let status: "CERRADO" | "ANULADO";
      if (input.action === "CERRAR") {
        if (p.status !== "AUTORIZADO") throw new BusinessError("Solo se cierra un PETAR autorizado (al terminar el trabajo).");
        status = "CERRADO";
      } else {
        if (!["BORRADOR", "AUTORIZADO"].includes(p.status)) throw new BusinessError(`El ${p.number} ya está ${p.status.toLowerCase()}.`);
        if (!input.note || input.note.length < 5) throw new BusinessError("Indique el motivo de la anulación.");
        status = "ANULADO";
      }
      await tx.workPermit.update({ where: { id: p.id }, data: { status, closedAt: new Date(), closeNote: input.note } });
      await tx.auditLog.create({ data: { userId: user.id, action: "STATUS_CHANGE", entity: "WorkPermit", entityId: p.id, before: { status: p.status }, after: { status, note: input.note } } });
      return { ok: true as const, status };
    });
  } catch (e) {
    return toFailure(e);
  }
}

// -----------------------------------------------------------------------------
//  ATS y charla de 5 minutos
// -----------------------------------------------------------------------------

export async function createAts(user: CurrentUser, raw: unknown): Promise<{ ok: true; id: string; number: string } | Failure> {
  try {
    assertCan(user, "CREATE", "registrar ATS");
    const input = atsSchema.parse(raw);
    const png = parseSignature(input.signature.dataUrl);
    return await prisma.$transaction(async (tx) => {
      const wo = await openWorkOrder(tx, user, input.workOrderId);
      if (input.wbsItemId) await assertTasks(tx, wo.id, [input.wbsItemId]);
      const workers = await workersSnapshot(tx, input.workerIds, input.workDate);
      const number = await nextNumber(tx, "ATS", day(input.workDate));
      const ats = await tx.safetyAnalysis.create({
        data: {
          number,
          workOrderId: wo.id,
          workDate: day(input.workDate),
          shift: input.shift,
          wbsItemId: input.wbsItemId ?? null,
          activity: input.activity,
          location: input.location,
          steps: json(input.steps),
          ppe: input.ppe,
          workerIds: workers.map((w) => w.id),
          workers: json(workers),
          createdById: user.id,
        },
      });
      await saveSignature(tx, { entity: "SafetyAnalysis", entityId: ats.id, role: "SUPERVISOR", signerName: input.signature.signerName, userId: user.id, png });
      await tx.auditLog.create({ data: { userId: user.id, action: "CREATE", entity: "SafetyAnalysis", entityId: ats.id, after: { number, workOrder: wo.number, date: input.workDate, steps: input.steps.length, workers: workers.length } } });
      return { ok: true as const, id: ats.id, number };
    });
  } catch (e) {
    return toFailure(e);
  }
}

/** Registra (o corrige) la charla de la OT en esa fecha y turno; actualiza el parte del día si existe. */
export async function saveTalk(user: CurrentUser, raw: unknown): Promise<{ ok: true; id: string; updated: boolean } | Failure> {
  try {
    assertCan(user, "CREATE", "registrar charlas");
    const input = talkSchema.parse(raw);
    return await prisma.$transaction(async (tx) => {
      const wo = await openWorkOrder(tx, user, input.workOrderId);
      const attendees = await workersSnapshot(tx, input.attendeeIds);
      const key = { workOrderId_talkDate_shift: { workOrderId: wo.id, talkDate: day(input.talkDate), shift: input.shift } };
      const prev = await tx.safetyTalk.findUnique({ where: key, select: { id: true } });
      const data = {
        topic: input.topic,
        speaker: input.speaker,
        durationMin: input.durationMin,
        attendeeIds: attendees.map((a) => a.id),
        attendees: json(attendees),
        attendeeCount: attendees.length,
        notes: input.notes,
      };
      const talk = prev
        ? await tx.safetyTalk.update({ where: { id: prev.id }, data })
        : await tx.safetyTalk.create({ data: { ...data, workOrderId: wo.id, talkDate: day(input.talkDate), shift: input.shift, createdById: user.id } });
      // El parte del día toma el tema y los asistentes del registro
      await tx.dailyWorkLog.updateMany({
        where: { workOrderId: wo.id, logDate: day(input.talkDate), shift: input.shift, status: { in: ["BORRADOR", "OBSERVADO", "ENVIADO"] } },
        data: { talkTopic: input.topic, talkAttendees: attendees.length },
      });
      await tx.auditLog.create({ data: { userId: user.id, action: prev ? "UPDATE" : "CREATE", entity: "SafetyTalk", entityId: talk.id, after: { workOrder: wo.number, date: input.talkDate, shift: input.shift, topic: input.topic, attendees: attendees.length } } });
      return { ok: true as const, id: talk.id, updated: !!prev };
    });
  } catch (e) {
    return toFailure(e);
  }
}

// -----------------------------------------------------------------------------
//  Inspección pre-uso y código de colores
// -----------------------------------------------------------------------------

export async function createInspection(user: CurrentUser, raw: unknown): Promise<{ ok: true; id: string; result: "APTO" | "NO_APTO"; color: string; withdrawn: boolean } | Failure> {
  try {
    assertCan(user, "CREATE", "registrar inspecciones");
    const input = inspectionSchema.parse(raw);
    return await prisma.$transaction(async (tx) => {
      const r = await tx.resource.findUnique({ where: { id: input.resourceId }, select: { code: true, name: true, category: true, unit: { select: { code: true } }, equipment: { select: { status: true } } } });
      if (!r || r.category !== "EQUIPO_HERRAMIENTA" || r.unit.code === "%MO") throw new BusinessError("Solo se inspeccionan equipos y herramientas con ficha.");
      if (r.equipment?.status === "BAJA") throw new BusinessError(`${r.code} está dado de baja.`);
      const answers = Object.fromEntries(TOOL_CHECKLIST.map((it) => [it.key, input.checklist[it.key] ?? null]));
      const result = inspectionResult(answers);
      if (result === "NO_APTO" && !input.notes) throw new BusinessError("Describa la falla encontrada (observaciones).");
      const period = periodOf(input.inspectedOn);
      const color = colorFor(period, await loadColorCode(tx)).name;
      const row = await tx.toolInspection.create({
        data: {
          resourceId: input.resourceId,
          inspectedOn: day(input.inspectedOn),
          period,
          color,
          result,
          checklist: json(TOOL_CHECKLIST.map((it) => ({ key: it.key, label: it.label, ok: answers[it.key] }))),
          notes: input.notes,
          inspectorId: user.id,
        },
      });
      // NO APTO: el equipo sale de servicio (vuelve a almacén para mantenimiento) y no se despacha
      let withdrawn = false;
      if (result === "NO_APTO" && r.equipment && r.equipment.status !== "EN_MANTENIMIENTO") {
        await tx.equipment.update({ where: { resourceId: input.resourceId }, data: { status: "EN_MANTENIMIENTO", currentWorkOrderId: null } });
        withdrawn = true;
      }
      await tx.auditLog.create({
        data: { userId: user.id, action: "CREATE", entity: "ToolInspection", entityId: row.id, after: { resource: r.code, date: input.inspectedOn, color, result, withdrawn } },
      });
      return { ok: true as const, id: row.id, result, color, withdrawn };
    });
  } catch (e) {
    return toFailure(e);
  }
}

export async function saveColorCode(user: CurrentUser, raw: unknown): Promise<{ ok: true } | Failure> {
  try {
    assertCan(user, "UPDATE", "cambiar el código de colores");
    const code = colorCodeSchema.parse(raw);
    await prisma.$transaction(async (tx) => {
      const before = await loadColorCode(tx);
      await tx.companySetting.upsert({ where: { key: COLOR_CODE_KEY }, create: { key: COLOR_CODE_KEY, value: json(code) }, update: { value: json(code) } });
      await tx.auditLog.create({ data: { userId: user.id, action: "UPDATE", entity: "CompanySetting", entityId: COLOR_CODE_KEY, before: json(before), after: json(code) } });
    });
    return { ok: true };
  } catch (e) {
    return toFailure(e);
  }
}

// -----------------------------------------------------------------------------
//  EPP e inducción
// -----------------------------------------------------------------------------

export async function createPpeDelivery(user: CurrentUser, raw: unknown): Promise<{ ok: true; id: string } | Failure> {
  try {
    assertCan(user, "CREATE", "registrar entregas de EPP");
    const input = ppeSchema.parse(raw);
    const png = parseSignature(input.signature.dataUrl);
    return await prisma.$transaction(async (tx) => {
      const [worker] = await workersSnapshot(tx, [input.employeeId]);
      const row = await tx.ppeDelivery.create({
        data: { employeeId: worker!.id, deliveredOn: day(input.deliveredOn), reason: input.reason, items: json(input.items), notes: input.notes, deliveredById: user.id },
      });
      await saveSignature(tx, { entity: "PpeDelivery", entityId: row.id, role: "TRABAJADOR", signerName: worker!.name, employeeId: worker!.id, png });
      await tx.auditLog.create({ data: { userId: user.id, action: "CREATE", entity: "PpeDelivery", entityId: row.id, after: { worker: worker!.name, date: input.deliveredOn, items: input.items.length, reason: input.reason } } });
      return { ok: true as const, id: row.id };
    });
  } catch (e) {
    return toFailure(e);
  }
}

export async function createInduction(user: CurrentUser, raw: unknown): Promise<{ ok: true; id: string } | Failure> {
  try {
    assertCan(user, "CREATE", "registrar inducciones");
    const input = inductionSchema.parse(raw);
    return await prisma.$transaction(async (tx) => {
      const [worker] = await workersSnapshot(tx, [input.employeeId]);
      const row = await tx.employeeTraining.create({
        data: {
          employeeId: worker!.id,
          kind: "INDUCCION",
          name: input.name,
          provider: input.provider,
          hours: new Prisma.Decimal(input.hours),
          completedAt: day(input.completedAt),
          expiresAt: input.expiresAt ? day(input.expiresAt) : null,
        },
      });
      await tx.auditLog.create({ data: { userId: user.id, action: "CREATE", entity: "EmployeeTraining", entityId: row.id, after: { worker: worker!.name, kind: "INDUCCION", date: input.completedAt, hours: input.hours } } });
      return { ok: true as const, id: row.id };
    });
  } catch (e) {
    return toFailure(e);
  }
}

// -----------------------------------------------------------------------------
//  Difusión de PETS (firma de conocimiento de cada trabajador)
// -----------------------------------------------------------------------------

export async function createAcknowledgements(user: CurrentUser, raw: unknown): Promise<{ ok: true; created: number; skipped: string[] } | Failure> {
  try {
    if (!canSsoma(user, "CREATE") && !user.roles.includes("ADMIN") && !user.permissions.includes("library:CREATE")) {
      throw new BusinessError("No tiene permiso para registrar la difusión de PETS.");
    }
    const input = ackSchema.parse(raw);
    const pngs = input.signatures.map((s) => parseSignature(s.dataUrl));
    return await prisma.$transaction(async (tx) => {
      const builtIn = findProcedure(input.procedureCode);
      const uploaded = builtIn ? null : (await uploadedProcedures(tx)).get(input.procedureCode.toUpperCase());
      const proc = builtIn ?? uploaded;
      if (!proc) throw new BusinessError("El procedimiento no existe en la biblioteca técnica.");
      if (input.workOrderId) await openWorkOrder(tx, user, input.workOrderId);
      const workers = await workersSnapshot(tx, input.signatures.map((s) => s.employeeId));
      const byId = new Map(workers.map((w) => [w.id, w]));
      const existing = new Set(
        (await tx.procedureAck.findMany({ where: { procedureCode: proc.code, procedureVersion: proc.version, employeeId: { in: workers.map((w) => w.id) } }, select: { employeeId: true } })).map((a) => a.employeeId),
      );
      let created = 0;
      const skipped: string[] = [];
      for (const [i, s] of input.signatures.entries()) {
        const w = byId.get(s.employeeId)!;
        if (existing.has(w.id)) {
          skipped.push(w.name);
          continue;
        }
        existing.add(w.id);
        const ack = await tx.procedureAck.create({
          data: { procedureCode: proc.code, procedureVersion: proc.version, employeeId: w.id, workOrderId: input.workOrderId ?? null, ackDate: day(input.ackDate), instructorId: user.id },
        });
        await saveSignature(tx, { entity: "ProcedureAck", entityId: ack.id, role: "TRABAJADOR", signerName: w.name, employeeId: w.id, png: pngs[i]! });
        created++;
      }
      await tx.auditLog.create({ data: { userId: user.id, action: "CREATE", entity: "ProcedureAck", entityId: proc.code, after: { version: proc.version, date: input.ackDate, created, skipped } } });
      return { ok: true as const, created, skipped };
    });
  } catch (e) {
    return toFailure(e);
  }
}

export const PETAR_TITLE = PETAR_LABEL;
