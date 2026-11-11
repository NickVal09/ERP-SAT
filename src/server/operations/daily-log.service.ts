import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { laborCostForHours } from "@/lib/engine/apu-engine";
import { d, roundTo, toNum } from "@/lib/engine/decimal";
import { canAccessWorkOrder, isFieldSupervisorOnly } from "@/lib/operations/scope";
import { attendanceHours, fieldFitness } from "@/lib/hr/tareo";
import {
  activitiesToSummary,
  assignmentCovers,
  canEditDailyLog,
  isDailyLogEditableStatus,
  materialOverdraws,
  normalizeActivities,
  normalizeMeasurement,
} from "@/lib/operations/daily-log-fields";
import { isWorkOrderClosed } from "@/lib/operations/work-order-status";
import { todayInLima } from "@/lib/quotes/new-quote";
import type { DailyLogData } from "@/lib/validation/operations";
import { OPEN_WORK_ORDER } from "@/server/inventory/stock.service";
import { BusinessError, toFailure } from "@/server/quotes/budget.service";
import { nextNumber } from "@/server/sequence";
import { dailyLogGate, gateForDailyLog } from "@/server/ssoma/gate.service";
import { refreshTaskCaches } from "./actuals";
import { equipmentOnSite, issuedMaterials, workOrderCrew } from "./daily-log-resources";
import { evidenceKey, evidenceUrl, MAX_PHOTOS, removeEvidence, writeEvidence, type PreparedPhoto } from "./evidence";
import { workOrderCalendar } from "./schedule.service";
import { startWorkOrderTx } from "./work-order.service";

/**
 * Parte diario / Informe diario de campo (formato SAT-CPP-IF-1026-003).
 *
 *   Supervisor ── guardar borrador ──► BORRADOR ── enviar ──► ENVIADO
 *   Residente / Gerente técnico ── aprobar ──► APROBADO: cuenta en la Curva S y el avance,
 *        registra el consumo de los materiales despachados y el tareo de los trabajadores
 *                               └─ observar ──► OBSERVADO ── se corrige y reenvía
 *
 * Mientras no esté APROBADO, el parte se puede modificar (quien lo registró, el
 * supervisor o el residente de la OT, o un administrador). Guardar como borrador
 * un parte ENVIADO lo devuelve a BORRADOR (hay que reenviarlo); el número se conserva.
 *
 * Recursos: solo los de la OT (cuadrilla vigente en la fecha, equipos despachados
 * a la obra y materiales despachados con vale de salida). Kardex: el material sale
 * del almacén con el vale de salida; el parte declara su consumo y no genera
 * otra salida (ver daily-log-resources.ts).
 */

type Tx = Prisma.TransactionClient;
type Failure = { ok: false; error: string };
const dec = (n: number) => new Prisma.Decimal(n.toString());
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (dt: Date) => dt.toISOString().slice(0, 10);
const qtyFmt = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });
const q = (n: number) => qtyFmt.format(n);

async function lockWorkOrder(tx: Tx, workOrderId: string) {
  await tx.$queryRaw`SELECT id FROM work_orders WHERE id = ${workOrderId} FOR UPDATE`;
  const wo = await tx.workOrder.findUnique({ where: { id: workOrderId } });
  if (!wo) throw new BusinessError("Orden de trabajo inexistente.");
  return wo;
}

function assertAccess(user: CurrentUser, wo: { number: string; supervisorId: string | null }) {
  if (!canAccessWorkOrder(user, wo)) throw new BusinessError(`La ${wo.number} no está asignada a usted como supervisor.`);
}

// -----------------------------------------------------------------------------
//  Guardar (crear o modificar) y enviar
// -----------------------------------------------------------------------------

export async function saveDailyLog(
  user: CurrentUser,
  input: DailyLogData,
  uploads: Map<string, PreparedPhoto>,
): Promise<{ ok: true; id: string; number: string | null; status: string; previousStatus: string | null } | Failure> {
  const written: string[] = [];
  let removedKeys: string[] = [];
  try {
    if (input.logDate > todayInLima()) throw new BusinessError("El parte no puede tener fecha futura.");
    if (input.photos.length > MAX_PHOTOS) throw new BusinessError(`Máximo ${MAX_PHOTOS} fotografías por parte.`);
    if (input.shiftStart && input.shiftEnd && input.shiftStart === input.shiftEnd) throw new BusinessError("La hora de inicio y fin del turno no pueden ser iguales.");

    // 1) Archivos nuevos al disco ANTES de la transacción (si falla, se borran)
    const header = await prisma.workOrder.findUnique({ where: { id: input.workOrderId }, select: { number: true, supervisorId: true } });
    if (!header) throw new BusinessError("Orden de trabajo inexistente.");
    assertAccess(user, header);
    const newPhotos: { photo: PreparedPhoto; key: string; caption: string; sortOrder: number }[] = [];
    input.photos.forEach((p, i) => {
      if (p.id) return;
      const photo = p.upload ? uploads.get(p.upload) : undefined;
      if (!photo) throw new BusinessError(`Falta el archivo de la foto ${i + 1}.`);
      newPhotos.push({ photo, key: evidenceKey(header.number, input.logDate, photo), caption: p.caption.trim(), sortOrder: i });
    });
    for (const n of newPhotos) {
      await writeEvidence(n.key, n.photo.bytes);
      written.push(n.key);
    }

    const result = await prisma.$transaction(async (tx) => {
      const wo = await lockWorkOrder(tx, input.workOrderId);
      assertAccess(user, wo);
      if (!OPEN_WORK_ORDER.includes(wo.status as (typeof OPEN_WORK_ORDER)[number])) {
        throw new BusinessError(`La ${wo.number} está ${wo.status.toLowerCase()}: no admite partes diarios nuevos ni modificaciones.`);
      }

      const existing = input.id
        ? await tx.dailyWorkLog.findUnique({
            where: { id: input.id },
            select: {
              id: true, workOrderId: true, status: true, reportedById: true, number: true,
              photos: { select: { id: true, fileKey: true } },
              labor: { select: { employeeId: true, resourceId: true } },
              equipment: { select: { resourceId: true } },
            },
          })
        : null;
      if (input.id) {
        if (!existing || existing.workOrderId !== wo.id) throw new BusinessError("Parte diario inexistente.");
        if (!isDailyLogEditableStatus(existing.status)) throw new BusinessError("Un parte aprobado ya no se modifica.");
        if (!canEditDailyLog(user, existing, wo)) {
          throw new BusinessError("Solo modifican el parte quien lo registró, el supervisor o el residente asignados a la OT, o un administrador.");
        }
      }
      const dup = await tx.dailyWorkLog.findUnique({ where: { workOrderId_logDate_shift: { workOrderId: wo.id, logDate: day(input.logDate), shift: input.shift } }, select: { id: true } });
      if (dup && dup.id !== existing?.id) {
        throw new BusinessError(`Ya existe un parte del ${input.logDate} (turno ${input.shift === "DIA" ? "día" : "noche"}) para la ${wo.number}.`);
      }

      const taskIds = new Set((await tx.workOrderTask.findMany({ where: { workOrderId: wo.id }, select: { wbsItemId: true } })).map((t) => t.wbsItemId));
      const wbsOk = (wbsId?: string | null) => {
        if (wbsId && !taskIds.has(wbsId)) throw new BusinessError("Una partida del parte no pertenece a la orden de trabajo.");
        return wbsId ?? null;
      };
      const progress = input.progress.filter((p) => p.executedQty > 0);
      const materialsIn = input.materials.filter((m) => m.quantity > 0);
      const activities = normalizeActivities(input.activities);
      if (input.submit && progress.length === 0 && input.labor.length === 0 && input.equipment.length === 0 && materialsIn.length === 0 && activities.length === 0) {
        throw new BusinessError("El parte está vacío: registre actividades, avance, personal, equipos o materiales.");
      }

      // Personal: SOLO la cuadrilla de la OT vigente en la fecha del parte (o quien ya figuraba en el parte)
      const [crew, site, materialBalance] = await Promise.all([
        workOrderCrew(tx, wo.id),
        equipmentOnSite(tx, wo.id),
        issuedMaterials(tx, wo.id, { excludeLogId: existing?.id ?? null, include: materialsIn.map((m) => m.resourceId) }),
      ]);
      const crewById = new Map(crew.map((c) => [c.employeeId, c]));
      const keptEmployees = new Set((existing?.labor ?? []).flatMap((l) => (l.employeeId ? [l.employeeId] : [])));
      const keptCrewResources = new Set((existing?.labor ?? []).flatMap((l) => (l.employeeId ? [] : [l.resourceId])));
      const employeeIds = [...new Set(input.labor.flatMap((l) => (l.employeeId ? [l.employeeId] : [])))];
      const employees = await tx.employee.findMany({
        where: { id: { in: employeeIds } },
        select: { id: true, firstName: true, lastName: true, isActive: true, sctrExpiry: true, emoExpiry: true, emoResult: true, jobTitle: { select: { name: true, laborResourceId: true } } },
      });
      const empById = new Map(employees.map((e) => [e.id, e]));
      const laborResolved = input.labor.map((l) => {
        if (!l.employeeId) {
          // Cuadrillas genéricas por cargo (sin ficha): solo se conservan las de partes antiguos
          if (!l.resourceId) throw new BusinessError("Cada fila de personal necesita un trabajador de la cuadrilla.");
          if (!keptCrewResources.has(l.resourceId)) {
            throw new BusinessError(`El personal del parte debe ser de la cuadrilla de la ${wo.number}: asigne a los trabajadores en el panel de la OT (Cuadrilla).`);
          }
          return { ...l, resourceId: l.resourceId, employeeId: null as string | null, headcount: l.headcount, workerName: l.workerName?.trim() || null };
        }
        const e = empById.get(l.employeeId);
        if (!e) throw new BusinessError("Un trabajador del parte no existe.");
        const who = `${e.lastName}, ${e.firstName}`;
        if (!e.isActive) throw new BusinessError(`${who} está dado de baja.`);
        const member = crewById.get(e.id);
        if (!(member?.periods.some((p) => assignmentCovers(p, input.logDate)) || keptEmployees.has(e.id))) {
          throw new BusinessError(`${who} no está en la cuadrilla de la ${wo.number} el ${input.logDate}. Asígnelo en el panel de la OT (Cuadrilla) o retírelo del parte.`);
        }
        // Solo personal habilitado en la fecha del parte (SCTR y EMO vigentes, EMO apto)
        const fit = fieldFitness({ sctrExpiry: e.sctrExpiry && iso(e.sctrExpiry), emoExpiry: e.emoExpiry && iso(e.emoExpiry), emoResult: e.emoResult }, input.logDate);
        if (!fit.ok) throw new BusinessError(`${who} no está habilitado para campo el ${input.logDate}: ${fit.blocks.join("; ")}. Actualice su ficha en RR. HH. o retírelo del parte.`);
        const resourceId = l.resourceId || e.jobTitle.laborResourceId;
        if (!resourceId) throw new BusinessError(`${who}: su cargo (${e.jobTitle.name}) no está enlazado a una tarifa de mano de obra; elija el cargo.`);
        return { ...l, resourceId, employeeId: e.id, headcount: 1, workerName: who };
      });
      const seenEmployees = new Map<string, number>();
      for (const l of laborResolved) {
        if (!l.employeeId) continue;
        const h = l.normalHours + l.overtime25Hours + l.overtime35Hours;
        seenEmployees.set(l.employeeId, (seenEmployees.get(l.employeeId) ?? 0) + h);
        if (seenEmployees.get(l.employeeId)! > 24) throw new BusinessError(`${l.workerName}: más de 24 horas en el día.`);
      }

      // Equipos e instrumentos: SOLO los despachados a la OT (o los que ya figuraban en el parte)
      const allowedEquipment = new Set([...site.map((e) => e.resourceId), ...(existing?.equipment ?? []).map((e) => e.resourceId)]);
      const resourceIds = [...new Set([...laborResolved.map((l) => l.resourceId), ...input.equipment.map((e) => e.resourceId), ...materialsIn.map((m) => m.resourceId)])];
      const resources = await tx.resource.findMany({ where: { id: { in: resourceIds } }, include: { labor: true, unit: { select: { code: true } } } });
      const byId = new Map(resources.map((r) => [r.id, r]));

      const labor = laborResolved.map((l) => {
        const r = byId.get(l.resourceId);
        if (!r || r.category !== "MANO_DE_OBRA") throw new BusinessError("El personal debe tener un cargo de mano de obra.");
        const hours = l.normalHours + l.overtime25Hours + l.overtime35Hours;
        if (!(hours > 0)) throw new BusinessError(`${l.workerName ?? r.name}: indique horas trabajadas.`);
        if (hours > 24) throw new BusinessError(`${l.workerName ?? r.name}: más de 24 horas en un turno.`);
        const cost = r.labor
          ? laborCostForHours({ ...r.labor, normalHours: l.normalHours, overtime25Hours: l.overtime25Hours, overtime35Hours: l.overtime35Hours, headcount: l.headcount }).total
          : toNum(roundTo(d(r.baseCost.toString()).mul(hours).mul(l.headcount), 2));
        return {
          resourceId: r.id, wbsItemId: wbsOk(l.wbsItemId), employeeId: l.employeeId, workerName: l.workerName, headcount: l.headcount,
          normalHours: dec(l.normalHours), overtime25Hours: dec(l.overtime25Hours), overtime35Hours: dec(l.overtime35Hours), cacheCost: dec(cost),
        };
      });
      const equipment = input.equipment.map((e) => {
        const r = byId.get(e.resourceId);
        if (!r || r.category !== "EQUIPO_HERRAMIENTA" || r.unit.code === "%MO") throw new BusinessError("Los equipos deben ser recursos con tarifa horaria.");
        if (!allowedEquipment.has(r.id)) {
          throw new BusinessError(`${r.code} ${r.name} no está despachado a la ${wo.number}. Despáchelo desde Almacén › Equipos (inspección pre-uso vigente) o retírelo del parte.`);
        }
        if (!(e.operatingHours + e.standbyHours > 0)) throw new BusinessError(`${r.name}: indique horas de operación.`);
        return {
          resourceId: r.id, wbsItemId: wbsOk(e.wbsItemId), operatingHours: dec(e.operatingHours), standbyHours: dec(e.standbyHours),
          cacheCost: dec(toNum(roundTo(d(r.baseCost.toString()).mul(e.operatingHours), 2))),
        };
      });

      // Materiales: consumo de lo despachado a la OT con vale de salida (≤ saldo sin consumir en otros partes)
      for (const m of materialsIn) {
        const r = byId.get(m.resourceId);
        if (!r || r.category !== "MATERIAL") throw new BusinessError("Los materiales consumidos deben ser recursos de tipo material.");
      }
      const over = materialOverdraws(materialsIn, materialBalance);
      if (over.length) {
        const o = over[0]!;
        const r = byId.get(o.resourceId)!;
        const b = materialBalance.get(o.resourceId);
        throw new BusinessError(
          !b || b.issued <= 0
            ? `${r.code} ${r.name} no se ha despachado a la ${wo.number}: despáchelo con un vale de salida (Almacén › Despachos) antes de declarar su consumo.`
            : `${r.code} ${r.name}: el parte consume ${q(o.requested)} ${r.unit.code} y del material despachado quedan ${q(o.remaining)} sin consumir en otros partes. Despache la diferencia con un vale de salida o corrija la cantidad.`,
        );
      }
      const materials = materialsIn.map((m) => ({ resourceId: m.resourceId, warehouseId: null, wbsItemId: wbsOk(m.wbsItemId), quantity: dec(m.quantity) }));

      // SSOMA: charla de 5 minutos del turno, SCTR/EMO del personal y PETAR de las partidas de alto riesgo
      const gate = await dailyLogGate(tx, {
        workOrderId: wo.id,
        logDate: input.logDate,
        shift: input.shift,
        employeeIds,
        wbsItemIds: [...progress.map((p) => p.wbsItemId), ...labor.map((l) => l.wbsItemId), ...equipment.map((e) => e.wbsItemId)].flatMap((w) => (w ? [w] : [])),
      });
      if (input.submit && !gate.ok) throw new BusinessError(`No se puede enviar el parte — verificación SSOMA: ${gate.blocks.join(" · ")}`);

      const measurements = input.measurements.map(normalizeMeasurement);
      const status = input.submit ? "ENVIADO" : "BORRADOR";
      const fields = {
        logDate: day(input.logDate),
        shift: input.shift,
        shiftStart: input.shiftStart ?? null,
        shiftEnd: input.shiftEnd ?? null,
        status,
        submittedAt: input.submit ? new Date() : null,
        // Informe diario de campo (SAT-CPP-IF)
        equipmentTag: input.equipmentTag?.trim() || null,
        maintenanceType: input.maintenanceType ?? null,
        workshop: input.workshop ?? null,
        equipmentRunning: input.equipmentRunning ?? null,
        lotoExecuted: input.lotoExecuted ?? null,
        toolsComplete: input.toolsComplete ?? null,
        sparesAvailable: input.sparesAvailable ?? null,
        activities: activities.length ? activities : Prisma.DbNull,
        // `summary` sigue en sincronía (numerado) para los reportes que leen el texto
        summary: activitiesToSummary(activities) ?? (input.summary?.trim() || null),
        findings: input.findings?.trim() || null,
        measurements: measurements.length ? (measurements as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        weather: input.weather?.trim() || null,
        interferences: input.interferences?.trim() || null,
        // La charla registrada en SSOMA manda sobre lo digitado en el parte
        talkTopic: gate.talk?.topic ?? (input.talkTopic?.trim() || null),
        talkAttendees: gate.talk?.attendeeCount ?? input.talkAttendees ?? null,
        atsCheck: input.atsCheck ?? null,
        petarCheck: input.petarCheck ?? null,
        safetyNotes: input.safetyNotes?.trim() || null,
        incidents: input.incidents?.trim() || null,
        notes: input.notes?.trim() || null,
      } as const;
      const children = {
        progress: { create: progress.map((p) => ({ wbsItemId: wbsOk(p.wbsItemId)!, executedQty: dec(p.executedQty), notes: p.notes?.trim() || null })) },
        labor: { create: labor },
        equipment: { create: equipment },
        materials: { create: materials },
      };

      let logId: string;
      let number: string | null;
      if (existing) {
        // Fotos: se conservan las que siguen en la lista (con su nuevo pie y orden); el resto se borra
        const keep = new Map(input.photos.flatMap((p, i) => (p.id ? [[p.id, { caption: p.caption.trim(), sortOrder: i }] as const] : [])));
        for (const id of keep.keys()) if (!existing.photos.some((p) => p.id === id)) throw new BusinessError("Una foto no pertenece al parte.");
        removedKeys = existing.photos.filter((p) => !keep.has(p.id)).map((p) => p.fileKey);
        await tx.dailyLogPhoto.deleteMany({ where: { dailyLogId: existing.id, id: { notIn: [...keep.keys()] } } });
        for (const [id, v] of keep) await tx.dailyLogPhoto.update({ where: { id }, data: v });
        await Promise.all([
          tx.dailyLogProgress.deleteMany({ where: { dailyLogId: existing.id } }),
          tx.dailyLogLabor.deleteMany({ where: { dailyLogId: existing.id } }),
          tx.dailyLogEquipment.deleteMany({ where: { dailyLogId: existing.id } }),
          tx.dailyLogMaterial.deleteMany({ where: { dailyLogId: existing.id } }),
        ]);
        await tx.dailyWorkLog.update({ where: { id: existing.id }, data: { ...fields, ...children } });
        logId = existing.id;
        // Reenviar conserva el número del parte
        number = existing.number ?? (await nextNumber(tx, "PD"));
        if (!existing.number) await tx.dailyWorkLog.update({ where: { id: logId }, data: { number } });
      } else {
        number = await nextNumber(tx, "PD");
        const log = await tx.dailyWorkLog.create({ data: { ...fields, ...children, number, workOrderId: wo.id, reportedById: user.id } });
        logId = log.id;
      }
      for (const n of newPhotos) {
        await tx.dailyLogPhoto.create({
          data: {
            id: n.photo.id, dailyLogId: logId, sortOrder: n.sortOrder, caption: n.caption, fileKey: n.key, url: evidenceUrl(n.photo.id),
            mimeType: n.photo.mimeType, sizeBytes: n.photo.bytes.length, width: n.photo.width, height: n.photo.height, sha256: n.photo.sha256, uploadedById: user.id,
          },
        });
      }
      if (input.submit) await startWorkOrderTx(tx, wo, day(input.logDate), user);
      await tx.auditLog.create({
        data: {
          userId: user.id, action: existing ? "UPDATE" : "CREATE", entity: "DailyWorkLog", entityId: logId,
          before: existing ? { status: existing.status, reportedBy: existing.reportedById } : undefined,
          after: {
            number, workOrder: wo.number, date: input.logDate, shift: input.shift, status, activities: activities.length, measurements: measurements.length,
            progress: progress.length, labor: labor.length, equipment: equipment.length, materials: materials.length, photos: input.photos.length,
          },
        },
      });
      return { ok: true as const, id: logId, number, status, previousStatus: existing?.status ?? null };
    });
    if (removedKeys.length) await removeEvidence(removedKeys);
    return result;
  } catch (e) {
    if (written.length) await removeEvidence(written);
    return toFailure(e);
  }
}

// -----------------------------------------------------------------------------
//  Revisión: aprobar u observar
// -----------------------------------------------------------------------------

export async function reviewDailyLog(
  user: CurrentUser,
  input: { dailyLogId: string; decision: "APROBAR" | "OBSERVAR"; note?: string | null },
): Promise<{ ok: true; status: string; materials: number; attendance: number } | Failure> {
  try {
    if (isFieldSupervisorOnly(user.roles)) throw new BusinessError("El supervisor de campo no aprueba partes.");
    return await prisma.$transaction(async (tx) => {
      const head = await tx.dailyWorkLog.findUnique({ where: { id: input.dailyLogId }, select: { workOrderId: true } });
      if (!head) throw new BusinessError("Parte diario inexistente.");
      const wo = await lockWorkOrder(tx, head.workOrderId);
      const log = await tx.dailyWorkLog.findUniqueOrThrow({
        where: { id: input.dailyLogId },
        include: {
          materials: { include: { resource: { select: { code: true, name: true, unit: { select: { code: true } } } } } },
          labor: { where: { employeeId: { not: null } } },
        },
      });
      if (log.status !== "ENVIADO") throw new BusinessError(log.status === "APROBADO" ? "El parte ya fue aprobado." : "Solo se revisa un parte enviado.");
      if (log.reportedById === user.id && !user.roles.includes("ADMIN")) throw new BusinessError("Un parte lo revisa una persona distinta de quien lo registró.");
      const label = log.number ?? iso(log.logDate);

      if (input.decision === "OBSERVAR") {
        const note = input.note?.trim() ?? "";
        if (note.length < 5) throw new BusinessError("Indique la observación para el supervisor (mín. 5 caracteres).");
        await tx.dailyWorkLog.update({ where: { id: log.id }, data: { status: "OBSERVADO", reviewNote: note, reviewedById: user.id, reviewedAt: new Date() } });
        await tx.auditLog.create({ data: { userId: user.id, action: "UPDATE", entity: "DailyWorkLog", entityId: log.id, before: { status: log.status }, after: { status: "OBSERVADO", note } } });
        return { ok: true as const, status: "OBSERVADO", materials: 0, attendance: 0 };
      }

      // 0) Verificación SSOMA (charla, SCTR/EMO, PETAR): se repite al aprobar
      const gate = await gateForDailyLog(tx, log.id);
      if (gate && !gate.ok) throw new BusinessError(`No se puede aprobar el parte — verificación SSOMA: ${gate.blocks.join(" · ")}`);

      // 1) Consumo de materiales: SIN nueva salida del kardex (el stock salió con el vale de salida).
      //    Lo aprobado nunca supera lo despachado a la OT: despachado neto − consumo de otros partes aprobados.
      //    El costo ya está en la OT (kardex); aquí solo se valoriza el consumo a costo promedio del despacho.
      let consumed = 0;
      const pending = log.materials.filter((m) => !m.inventoryMovementId);
      if (pending.length) {
        const balance = await issuedMaterials(tx, wo.id, { excludeLogId: log.id });
        const approvedBalance = new Map([...balance].map(([id, b]) => [id, { issued: b.issued, consumedElsewhere: b.consumedApproved }]));
        const over = materialOverdraws(
          pending.map((m) => ({ resourceId: m.resourceId, quantity: m.quantity.toNumber() })),
          approvedBalance,
        );
        if (over.length) {
          const o = over[0]!;
          const m = pending.find((x) => x.resourceId === o.resourceId)!;
          throw new BusinessError(
            `No se puede aprobar: ${m.resource.code} ${m.resource.name} consume ${q(o.requested)} ${m.resource.unit.code} y del material despachado a la ${wo.number} quedan ${q(o.remaining)} sin consumir en partes aprobados. ` +
              "Despache la diferencia con un vale de salida (Almacén › Despachos) u observe el parte para que corrijan la cantidad.",
          );
        }
        for (const m of pending) {
          const b = balance.get(m.resourceId);
          const avg = b && b.issued > 0 ? b.issuedCost / b.issued : 0;
          await tx.dailyLogMaterial.update({ where: { id: m.id }, data: { cacheCost: dec(toNum(roundTo(d(avg).mul(m.quantity.toString()), 2))) } });
        }
        consumed = pending.length;
      }

      // 2) Tareo: una asistencia por trabajador (domingos y feriados → horas dominicales/feriado)
      const cal = await workOrderCalendar(tx, wo.id);
      const holidays = new Set(cal.holidays.map((h) => h.date));
      const perEmployee = new Map<string, { n: number; h25: number; h35: number }>();
      for (const l of log.labor) {
        const cur = perEmployee.get(l.employeeId!) ?? { n: 0, h25: 0, h35: 0 };
        cur.n += l.normalHours.toNumber();
        cur.h25 += l.overtime25Hours.toNumber();
        cur.h35 += l.overtime35Hours.toNumber();
        perEmployee.set(l.employeeId!, cur);
      }
      for (const [employeeId, h] of perEmployee) {
        const a = attendanceHours(iso(log.logDate), { normal: h.n, ot25: h.h25, ot35: h.h35 }, holidays);
        await tx.attendanceRecord.create({
          data: {
            employeeId, date: log.logDate, workOrderId: wo.id, dailyLogId: log.id, status: "PRESENTE", source: "PARTE",
            normalHours: dec(a.normalHours), overtime25Hours: dec(a.overtime25Hours), overtime35Hours: dec(a.overtime35Hours), holidayHours: dec(a.holidayHours),
            createdById: user.id,
          },
        });
      }

      // 3) Aprobación: desde ahora cuenta en el avance, las HH, el costo y la Curva S
      await tx.dailyWorkLog.update({ where: { id: log.id }, data: { status: "APROBADO", approvedById: user.id, approvedAt: new Date(), reviewedById: user.id, reviewedAt: new Date() } });
      await refreshTaskCaches(tx, wo.id);
      await tx.auditLog.create({
        data: { userId: user.id, action: "APPROVE", entity: "DailyWorkLog", entityId: log.id, before: { status: log.status }, after: { status: "APROBADO", label, materialsConsumed: consumed, attendance: perEmployee.size } },
      });
      return { ok: true as const, status: "APROBADO", materials: consumed, attendance: perEmployee.size };
    });
  } catch (e) {
    return toFailure(e);
  }
}

export async function deleteDailyLog(user: CurrentUser, dailyLogId: string): Promise<{ ok: true } | Failure> {
  let keys: string[] = [];
  try {
    const res = await prisma.$transaction(async (tx) => {
      const log = await tx.dailyWorkLog.findUnique({
        where: { id: dailyLogId },
        select: { status: true, workOrderId: true, logDate: true, number: true, reportedById: true, workOrder: { select: { status: true, number: true, supervisorId: true } }, photos: { select: { fileKey: true } } },
      });
      if (!log) throw new BusinessError("Parte diario inexistente.");
      assertAccess(user, log.workOrder);
      if (log.status === "APROBADO") throw new BusinessError("Un parte aprobado no se elimina.");
      if (isWorkOrderClosed(log.workOrder.status)) throw new BusinessError(`La ${log.workOrder.number} está cerrada: sus partes ya no se eliminan.`);
      if (isFieldSupervisorOnly(user.roles) && log.reportedById !== user.id) throw new BusinessError("Solo puede eliminar sus propios partes.");
      await tx.dailyWorkLog.delete({ where: { id: dailyLogId } });
      await refreshTaskCaches(tx, log.workOrderId);
      await tx.auditLog.create({ data: { userId: user.id, action: "DELETE", entity: "DailyWorkLog", entityId: dailyLogId, before: { number: log.number, date: iso(log.logDate), status: log.status } } });
      keys = log.photos.map((p) => p.fileKey);
      return { ok: true as const };
    });
    if (keys.length) await removeEvidence(keys);
    return res;
  } catch (e) {
    return toFailure(e);
  }
}
