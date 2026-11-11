import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { findProcedure } from "@/lib/library/procedures";
import { canSsoma } from "@/lib/ssoma/access";
import { PETAR_TYPES } from "@/lib/ssoma/catalog";
import { buildIperc, compileProcedures, suggestProcedures, type SafetyTask, type UploadedProcedure } from "@/lib/ssoma/safety-file";
import { ipercRowSchema, taskProceduresSchema, type IpercRowInput } from "@/lib/validation/ssoma";
import { BusinessError, toFailure } from "@/server/quotes/budget.service";
import { isWorkOrderClosed } from "@/lib/operations/work-order-status";

/**
 * Legajo técnico de seguridad de la obra (SafetyFile + IpercRow + WbsItemProcedure).
 *
 * Al generar la OT desde la cotización adjudicada se vincula cada partida con
 * sus PETS (los elegidos en la cotización, los de su plantilla APU o, si no hay,
 * los sugeridos por la descripción), se calculan los PETAR que exige la obra y se
 * arma la matriz IPERC inicial con los peligros y controles de cada PETS.
 */

type Tx = Prisma.TransactionClient;
type Failure = { ok: false; error: string };

/** Documentos cargados a la biblioteca (PETS propios del cliente o de SAT). */
export async function uploadedProcedures(db: Tx | typeof prisma): Promise<Map<string, UploadedProcedure>> {
  const docs = await db.libraryDocument.findMany({ where: { isActive: true }, select: { code: true, version: true, title: true, docType: true } });
  return new Map(docs.map((d) => [d.code.toUpperCase(), { code: d.code, version: d.version, title: d.title, docType: d.docType }]));
}

/** Partidas de la OT con sus PETS vinculados (sin vínculos: los de la plantilla APU o los sugeridos). */
export async function safetyTasks(db: Tx | typeof prisma, workOrderId: string, opts: { persistSuggestions: boolean }): Promise<SafetyTask[]> {
  const tasks = await db.workOrderTask.findMany({
    where: { workOrderId },
    orderBy: { sortOrder: "asc" },
    select: {
      wbsItem: {
        select: {
          id: true,
          code: true,
          description: true,
          procedures: { select: { procedureCode: true } },
          apu: { select: { template: { select: { procedures: { select: { procedureCode: true } } } } } },
        },
      },
    },
  });
  const out: SafetyTask[] = [];
  for (const { wbsItem: w } of tasks) {
    let codes = w.procedures.map((p) => p.procedureCode);
    if (codes.length === 0) {
      const fromTemplate = w.apu?.template?.procedures.map((p) => p.procedureCode) ?? [];
      codes = [...new Set([...fromTemplate, ...suggestProcedures(w.description)])];
      if (opts.persistSuggestions && codes.length) {
        await db.wbsItemProcedure.createMany({ data: codes.map((procedureCode) => ({ wbsItemId: w.id, procedureCode, source: "AUTO" })), skipDuplicates: true });
      }
    }
    out.push({ wbsItemId: w.id, code: w.code, description: w.description, procedureCodes: codes });
  }
  return out;
}

/** Compila (o recompila) el legajo dentro de la transacción del llamador. */
export async function compileSafetyFileTx(tx: Tx, workOrderId: string, userId: string, opts: { resetIperc?: boolean } = {}) {
  const tasks = await safetyTasks(tx, workOrderId, { persistSuggestions: true });
  const procedures = compileProcedures(tasks, await uploadedProcedures(tx));
  const petar = PETAR_TYPES.filter((t) => procedures.some((p) => p.petar.includes(t)));
  const data = { procedures: procedures as unknown as Prisma.InputJsonValue, petarTypes: petar, compiledAt: new Date(), compiledById: userId };
  await tx.safetyFile.upsert({ where: { workOrderId }, create: { workOrderId, ...data }, update: data });

  // IPERC: filas nuevas para cada (partida, PETS) que aún no tiene; reset = se rehace completa
  if (opts.resetIperc) await tx.ipercRow.deleteMany({ where: { workOrderId } });
  const existing = await tx.ipercRow.findMany({ where: { workOrderId }, select: { wbsItemId: true, procedureCode: true, sortOrder: true } });
  const have = new Set(existing.map((r) => `${r.wbsItemId}|${r.procedureCode}`));
  let order = existing.reduce((m, r) => Math.max(m, r.sortOrder), 0);
  const drafts = buildIperc(tasks).filter((r) => !have.has(`${r.wbsItemId}|${r.procedureCode}`));
  if (drafts.length) await tx.ipercRow.createMany({ data: drafts.map((r) => ({ ...r, workOrderId, sortOrder: ++order })) });
  return { procedures: procedures.length, petar, ipercAdded: drafts.length };
}

function assertCan(user: CurrentUser, action: "UPDATE" | "CREATE") {
  if (!canSsoma(user, action)) throw new BusinessError("No tiene permiso para modificar el legajo de seguridad.");
}

async function assertOpenWorkOrder(tx: Tx, workOrderId: string) {
  const wo = await tx.workOrder.findUnique({ where: { id: workOrderId }, select: { number: true, status: true } });
  if (!wo) throw new BusinessError("Orden de trabajo inexistente.");
  if (isWorkOrderClosed(wo.status)) throw new BusinessError(`La ${wo.number} está ${wo.status.toLowerCase()}: su legajo ya no se modifica.`);
  return wo;
}

export async function recompileSafetyFile(user: CurrentUser, workOrderId: string, resetIperc: boolean): Promise<({ ok: true } & Awaited<ReturnType<typeof compileSafetyFileTx>>) | Failure> {
  try {
    assertCan(user, "UPDATE");
    return await prisma.$transaction(async (tx) => {
      const wo = await assertOpenWorkOrder(tx, workOrderId);
      const res = await compileSafetyFileTx(tx, workOrderId, user.id, { resetIperc });
      await tx.auditLog.create({ data: { userId: user.id, action: "UPDATE", entity: "SafetyFile", entityId: workOrderId, after: { workOrder: wo.number, ...res, resetIperc } } });
      return { ok: true as const, ...res };
    });
  } catch (e) {
    return toFailure(e);
  }
}

/** Cambia los PETS de una partida (vínculo MANUAL) y actualiza el legajo y la IPERC. */
export async function setTaskProcedures(user: CurrentUser, raw: unknown): Promise<{ ok: true; codes: string[] } | Failure> {
  try {
    assertCan(user, "UPDATE");
    const input = taskProceduresSchema.parse(raw);
    return await prisma.$transaction(async (tx) => {
      await assertOpenWorkOrder(tx, input.workOrderId);
      const task = await tx.workOrderTask.findFirst({ where: { workOrderId: input.workOrderId, wbsItemId: input.wbsItemId }, select: { id: true } });
      if (!task) throw new BusinessError("La partida no pertenece a la orden de trabajo.");
      const uploaded = await uploadedProcedures(tx);
      const codes = [...new Set(input.codes.map((c) => findProcedure(c)?.code ?? uploaded.get(c.toUpperCase())?.code ?? null))];
      if (codes.includes(null)) throw new BusinessError("Uno de los códigos no existe en la biblioteca técnica.");
      const valid = codes as string[];
      const before = await tx.wbsItemProcedure.findMany({ where: { wbsItemId: input.wbsItemId }, select: { procedureCode: true } });
      await tx.wbsItemProcedure.deleteMany({ where: { wbsItemId: input.wbsItemId } });
      if (valid.length) await tx.wbsItemProcedure.createMany({ data: valid.map((procedureCode) => ({ wbsItemId: input.wbsItemId, procedureCode, source: "MANUAL" })) });
      // Filas IPERC de los PETS retirados de esta partida
      const removed = before.map((b) => b.procedureCode).filter((c) => !valid.includes(c));
      if (removed.length) await tx.ipercRow.deleteMany({ where: { workOrderId: input.workOrderId, wbsItemId: input.wbsItemId, procedureCode: { in: removed } } });
      await compileSafetyFileTx(tx, input.workOrderId, user.id);
      await tx.auditLog.create({
        data: { userId: user.id, action: "UPDATE", entity: "WbsItemProcedure", entityId: input.wbsItemId, before: { codes: before.map((b) => b.procedureCode) }, after: { codes: valid } },
      });
      return { ok: true as const, codes: valid };
    });
  } catch (e) {
    return toFailure(e);
  }
}

export async function saveIpercRow(user: CurrentUser, raw: unknown): Promise<{ ok: true; id: string } | Failure> {
  try {
    assertCan(user, "UPDATE");
    const input: IpercRowInput = ipercRowSchema.parse(raw);
    return await prisma.$transaction(async (tx) => {
      await assertOpenWorkOrder(tx, input.workOrderId);
      if (input.wbsItemId) {
        const t = await tx.workOrderTask.findFirst({ where: { workOrderId: input.workOrderId, wbsItemId: input.wbsItemId }, select: { id: true } });
        if (!t) throw new BusinessError("La partida no pertenece a la orden de trabajo.");
      }
      const data = {
        wbsItemId: input.wbsItemId ?? null,
        activity: input.activity,
        task: input.task,
        hazard: input.hazard,
        risk: input.risk,
        peopleIdx: input.peopleIdx,
        procedureIdx: input.procedureIdx,
        trainingIdx: input.trainingIdx,
        exposureIdx: input.exposureIdx,
        severity: input.severity,
        controls: input.controls,
        residualProb: input.residualProb ?? null,
        residualSeverity: input.residualSeverity ?? null,
        responsible: input.responsible,
      };
      let id: string;
      if (input.id) {
        const row = await tx.ipercRow.findUnique({ where: { id: input.id }, select: { workOrderId: true } });
        if (!row || row.workOrderId !== input.workOrderId) throw new BusinessError("Fila IPERC inexistente.");
        await tx.ipercRow.update({ where: { id: input.id }, data });
        id = input.id;
      } else {
        const last = await tx.ipercRow.aggregate({ where: { workOrderId: input.workOrderId }, _max: { sortOrder: true } });
        id = (await tx.ipercRow.create({ data: { ...data, workOrderId: input.workOrderId, sortOrder: (last._max.sortOrder ?? 0) + 1 } })).id;
      }
      await tx.auditLog.create({ data: { userId: user.id, action: input.id ? "UPDATE" : "CREATE", entity: "IpercRow", entityId: id, after: data } });
      return { ok: true as const, id };
    });
  } catch (e) {
    return toFailure(e);
  }
}

export async function deleteIpercRow(user: CurrentUser, id: string): Promise<{ ok: true } | Failure> {
  try {
    assertCan(user, "UPDATE");
    return await prisma.$transaction(async (tx) => {
      const row = await tx.ipercRow.findUnique({ where: { id } });
      if (!row) throw new BusinessError("Fila IPERC inexistente.");
      await assertOpenWorkOrder(tx, row.workOrderId);
      await tx.ipercRow.delete({ where: { id } });
      await tx.auditLog.create({ data: { userId: user.id, action: "DELETE", entity: "IpercRow", entityId: id, before: { hazard: row.hazard, activity: row.activity } } });
      return { ok: true as const };
    });
  } catch (e) {
    return toFailure(e);
  }
}
