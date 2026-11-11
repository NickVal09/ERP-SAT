import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { attendanceHours, fieldFitness } from "@/lib/hr/tareo";
import { todayInLima } from "@/lib/quotes/new-quote";
import { assignmentSchema, attendanceSchema, employeeSchema, jobTitleSchema, trainingSchema, type AssignmentInput, type AttendanceInput, type EmployeeInput, type JobTitleInput, type TrainingInput } from "@/lib/validation/hr";
import { BusinessError, toFailure } from "@/server/quotes/budget.service";
import { workOrderCalendar } from "@/server/operations/schedule.service";

/**
 * Recursos Humanos de obra.
 *   Personal       alta / edición con DNI único, régimen, tarifas, SCTR, EMO
 *   Asignación     a OT abiertas; se BLOQUEA si el SCTR o el EMO están vencidos o
 *                  faltan, o si el EMO es "no apto" (seguridad antes que avance)
 *   Asistencia     la genera el parte diario aprobado; aquí solo lo manual
 *                  (faltas, descansos médicos, vacaciones, permisos o correcciones)
 */

type Failure = { ok: false; error: string };
const day = (iso: string | null | undefined) => (iso ? new Date(`${iso}T00:00:00Z`) : null);
const OPEN = ["PLANIFICADA", "LIBERADA", "EN_EJECUCION", "SUSPENDIDA"] as const;

function uniqueViolation(e: unknown, field: string) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" && JSON.stringify(e.meta ?? {}).includes(field);
}

export async function saveEmployee(user: CurrentUser, input: EmployeeInput): Promise<{ ok: true; id: string } | Failure> {
  try {
    const d = employeeSchema.parse(input);
    if (d.emoDate && d.emoExpiry && d.emoExpiry < d.emoDate) throw new BusinessError("El vencimiento del EMO no puede ser anterior a la fecha del examen.");
    if (d.hourlyRate === 0 && d.dailyRate > 0) d.hourlyRate = Math.round((d.dailyRate / 8) * 10000) / 10000;
    if (d.dailyRate === 0 && d.hourlyRate > 0) d.dailyRate = Math.round(d.hourlyRate * 8 * 10000) / 10000;
    if (d.terminationDate && d.hireDate && d.terminationDate < d.hireDate) throw new BusinessError("La fecha de cese no puede ser anterior a la de ingreso.");
    // Cese ya ocurrido = CESADO (misma regla que la carga masiva). Para un reingreso se borra la fecha de cese.
    if (d.terminationDate && d.terminationDate <= todayInLima()) {
      if (d.isActive && d.id) {
        const prev = await prisma.employee.findUnique({ where: { id: d.id }, select: { isActive: true } });
        if (prev && !prev.isActive) throw new BusinessError("Tiene fecha de cese pasada: bórrela para registrar el reingreso, o deje al colaborador como cesado.");
      }
      d.isActive = false;
    }
    const pension = d.pensionSystem ?? null;
    const data = {
      dni: d.dni.toUpperCase(),
      firstName: d.firstName,
      lastName: d.lastName,
      jobTitleId: d.jobTitleId,
      laborRegime: d.laborRegime,
      hourlyRate: d.hourlyRate,
      dailyRate: d.dailyRate,
      phone: d.phone,
      email: d.email,
      hireDate: day(d.hireDate),
      terminationDate: day(d.terminationDate),
      baseSalary: d.baseSalary ?? null,
      familyAllowance: d.familyAllowance,
      familyAllowanceAmount: d.familyAllowance ? (d.familyAllowanceAmount ?? null) : null,
      pensionSystem: pension,
      afpCommission: pension && pension !== "ONP" ? (d.afpCommission ?? "FLUJO") : null,
      cuspp: pension && pension !== "ONP" ? (d.cuspp?.toUpperCase() ?? null) : null,
      bankName: d.bankName,
      bankAccount: d.bankAccount,
      sctrInsurer: d.sctrInsurer,
      sctrPolicy: d.sctrPolicy,
      sctrExpiry: day(d.sctrExpiry),
      emoDate: day(d.emoDate),
      emoExpiry: day(d.emoExpiry),
      emoResult: d.emoResult ?? null,
      isActive: d.isActive,
      notes: d.notes,
    };
    return await prisma.$transaction(async (tx) => {
      const job = await tx.jobTitle.findUnique({ where: { id: d.jobTitleId }, select: { isActive: true } });
      if (!job) throw new BusinessError("Cargo inexistente.");
      const before = d.id ? await tx.employee.findUnique({ where: { id: d.id } }) : null;
      if (d.id && !before) throw new BusinessError("Colaborador inexistente.");
      const saved = d.id ? await tx.employee.update({ where: { id: d.id }, data }) : await tx.employee.create({ data });
      if (before && before.isActive && !d.isActive) {
        // Baja: se liberan sus asignaciones abiertas
        await tx.assignment.updateMany({ where: { employeeId: saved.id, releasedAt: null }, data: { releasedAt: new Date() } });
      }
      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: d.id ? "UPDATE" : "CREATE",
          entity: "Employee",
          entityId: saved.id,
          before: before ? (JSON.parse(JSON.stringify(before)) as Prisma.InputJsonValue) : undefined,
          after: JSON.parse(JSON.stringify(saved)) as Prisma.InputJsonValue,
        },
      });
      return { ok: true as const, id: saved.id };
    });
  } catch (e) {
    if (uniqueViolation(e, "dni")) return { ok: false, error: "Ya existe un colaborador con ese DNI." };
    return toFailure(e);
  }
}

export async function addTraining(user: CurrentUser, input: TrainingInput): Promise<{ ok: true } | Failure> {
  try {
    const d = trainingSchema.parse(input);
    if (d.expiresAt && d.expiresAt < d.completedAt) throw new BusinessError("El vencimiento no puede ser anterior a la fecha de la capacitación.");
    const t = await prisma.employeeTraining.create({
      data: { employeeId: d.employeeId, name: d.name, provider: d.provider, hours: d.hours ?? null, completedAt: day(d.completedAt)!, expiresAt: day(d.expiresAt) },
    });
    await prisma.auditLog.create({ data: { userId: user.id, action: "CREATE", entity: "EmployeeTraining", entityId: t.id, after: { employeeId: d.employeeId, name: d.name } } });
    return { ok: true };
  } catch (e) {
    return toFailure(e);
  }
}

export async function deleteTraining(user: CurrentUser, trainingId: string): Promise<{ ok: true } | Failure> {
  try {
    const t = await prisma.employeeTraining.delete({ where: { id: trainingId } });
    await prisma.auditLog.create({ data: { userId: user.id, action: "DELETE", entity: "EmployeeTraining", entityId: t.id, before: { employeeId: t.employeeId, name: t.name } } });
    return { ok: true };
  } catch (e) {
    return toFailure(e);
  }
}

/** Asigna colaboradores a una OT. Bloquea a quien no esté habilitado (SCTR / EMO) en la fecha de inicio. */
export async function assignEmployees(user: CurrentUser, input: AssignmentInput): Promise<{ ok: true; created: number; warnings: string[] } | Failure> {
  try {
    const d = assignmentSchema.parse(input);
    if (d.endDate && d.endDate < d.startDate) throw new BusinessError("La fecha de término es anterior a la de inicio.");
    return await prisma.$transaction(async (tx) => {
      const wo = await tx.workOrder.findUnique({ where: { id: d.workOrderId }, select: { number: true, status: true } });
      if (!wo) throw new BusinessError("Orden de trabajo inexistente.");
      if (!(OPEN as readonly string[]).includes(wo.status)) throw new BusinessError(`La ${wo.number} no está abierta: no admite asignaciones.`);
      const employees = await tx.employee.findMany({
        where: { id: { in: d.employeeIds } },
        select: { id: true, dni: true, firstName: true, lastName: true, isActive: true, sctrExpiry: true, emoExpiry: true, emoResult: true, assignments: { where: { workOrderId: d.workOrderId, releasedAt: null }, select: { id: true } } },
      });
      if (employees.length !== new Set(d.employeeIds).size) throw new BusinessError("Algún colaborador no existe.");
      const onDate = d.startDate > todayInLima() ? d.startDate : todayInLima();
      const blocked: string[] = [];
      const warnings: string[] = [];
      const iso = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : null);
      for (const e of employees) {
        const f = fieldFitness({ sctrExpiry: iso(e.sctrExpiry), emoExpiry: iso(e.emoExpiry), emoResult: e.emoResult, isActive: e.isActive }, onDate);
        const who = `${e.lastName}, ${e.firstName} (DNI ${e.dni})`;
        if (!f.ok) blocked.push(`${who}: ${f.blocks.join("; ")}`);
        else if (f.warnings.length) warnings.push(`${who}: ${f.warnings.join("; ")}`);
        // Además, el SCTR / EMO no debe vencer antes del fin previsto de la asignación
        if (f.ok && d.endDate) {
          const end = fieldFitness({ sctrExpiry: iso(e.sctrExpiry), emoExpiry: iso(e.emoExpiry), emoResult: e.emoResult }, d.endDate, 0);
          if (!end.ok) warnings.push(`${who}: al ${d.endDate} — ${end.blocks.join("; ")} (renovar antes)`);
        }
      }
      if (blocked.length) throw new BusinessError(`No habilitados para campo:\n${blocked.join("\n")}`);
      const fresh = employees.filter((e) => e.assignments.length === 0);
      if (fresh.length === 0) throw new BusinessError(`Los colaboradores elegidos ya están asignados a la ${wo.number}.`);
      for (const e of fresh) {
        const a = await tx.assignment.create({
          data: { employeeId: e.id, workOrderId: d.workOrderId, startDate: day(d.startDate)!, endDate: day(d.endDate), plannedHours: d.plannedHours, notes: d.notes, createdById: user.id },
        });
        await tx.auditLog.create({ data: { userId: user.id, action: "CREATE", entity: "Assignment", entityId: a.id, after: { employeeId: e.id, workOrderId: d.workOrderId, startDate: d.startDate } } });
      }
      return { ok: true as const, created: fresh.length, warnings };
    });
  } catch (e) {
    return toFailure(e);
  }
}

export async function releaseAssignment(user: CurrentUser, assignmentId: string): Promise<{ ok: true } | Failure> {
  try {
    const a = await prisma.assignment.findUnique({ where: { id: assignmentId }, select: { id: true, releasedAt: true, endDate: true } });
    if (!a) throw new BusinessError("Asignación inexistente.");
    if (a.releasedAt) throw new BusinessError("La asignación ya fue liberada.");
    await prisma.assignment.update({ where: { id: a.id }, data: { releasedAt: new Date(), endDate: a.endDate ?? day(todayInLima()) } });
    await prisma.auditLog.create({ data: { userId: user.id, action: "UPDATE", entity: "Assignment", entityId: a.id, after: { released: true } } });
    return { ok: true };
  } catch (e) {
    return toFailure(e);
  }
}

/**
 * Asistencia manual (tareo): faltas, descansos médicos, vacaciones, permisos u
 * horas fuera de un parte. Las horas de domingo o feriado pasan a "dominical/feriado".
 */
export async function recordAttendance(user: CurrentUser, input: AttendanceInput): Promise<{ ok: true } | Failure> {
  try {
    const d = attendanceSchema.parse(input);
    const holidays = d.workOrderId
      ? (await workOrderCalendar(prisma, d.workOrderId)).holidays.map((h) => h.date)
      : (await prisma.holiday.findMany({ where: { calendar: { isDefault: true } }, select: { date: true } })).map((h) => h.date.toISOString().slice(0, 10));
    const hours =
      d.status === "PRESENTE"
        ? attendanceHours(d.date, { normal: d.normalHours, ot25: d.overtime25Hours, ot35: d.overtime35Hours }, new Set(holidays))
        : { normalHours: 0, overtime25Hours: 0, overtime35Hours: 0, holidayHours: 0 };
    if (d.status === "PRESENTE" && hours.normalHours + hours.overtime25Hours + hours.overtime35Hours + hours.holidayHours === 0) throw new BusinessError("Indique las horas trabajadas.");
    return await prisma.$transaction(async (tx) => {
      const emp = await tx.employee.findUnique({ where: { id: d.employeeId }, select: { id: true } });
      if (!emp) throw new BusinessError("Colaborador inexistente.");
      if (d.status !== "PRESENTE") {
        const fromLog = await tx.attendanceRecord.count({ where: { employeeId: d.employeeId, date: day(d.date)!, source: "PARTE" } });
        if (fromLog) throw new BusinessError("Ese día tiene horas de un parte diario aprobado; corrija el parte en vez de registrar una ausencia.");
      }
      const existing = await tx.attendanceRecord.findFirst({ where: { employeeId: d.employeeId, date: day(d.date)!, source: "MANUAL", workOrderId: d.workOrderId ?? null } });
      const data = { status: d.status, ...hours, notes: d.notes, workOrderId: d.workOrderId ?? null };
      const rec = existing
        ? await tx.attendanceRecord.update({ where: { id: existing.id }, data })
        : await tx.attendanceRecord.create({ data: { ...data, employeeId: d.employeeId, date: day(d.date)!, source: "MANUAL", createdById: user.id } });
      await tx.auditLog.create({ data: { userId: user.id, action: existing ? "UPDATE" : "CREATE", entity: "AttendanceRecord", entityId: rec.id, after: { employeeId: d.employeeId, date: d.date, status: d.status, ...hours } } });
      return { ok: true as const };
    });
  } catch (e) {
    return toFailure(e);
  }
}

export async function deleteAttendance(user: CurrentUser, recordId: string): Promise<{ ok: true } | Failure> {
  try {
    const r = await prisma.attendanceRecord.findUnique({ where: { id: recordId }, select: { id: true, source: true, employeeId: true, date: true } });
    if (!r) throw new BusinessError("Registro inexistente.");
    if (r.source !== "MANUAL") throw new BusinessError("Las horas de un parte diario aprobado no se borran desde el tareo.");
    await prisma.attendanceRecord.delete({ where: { id: r.id } });
    await prisma.auditLog.create({ data: { userId: user.id, action: "DELETE", entity: "AttendanceRecord", entityId: r.id, before: { employeeId: r.employeeId, date: r.date.toISOString().slice(0, 10) } } });
    return { ok: true };
  } catch (e) {
    return toFailure(e);
  }
}

export async function saveJobTitle(user: CurrentUser, input: JobTitleInput): Promise<{ ok: true } | Failure> {
  try {
    const d = jobTitleSchema.parse(input);
    if (d.laborResourceId) {
      const r = await prisma.resource.findUnique({ where: { id: d.laborResourceId }, select: { category: true } });
      if (r?.category !== "MANO_DE_OBRA") throw new BusinessError("El recurso del cargo debe ser de mano de obra (su tarifa costea las HH en obra).");
    }
    const data = { code: d.code.toUpperCase(), name: d.name, specialty: d.specialty, laborResourceId: d.laborResourceId ?? null, isActive: d.isActive };
    const saved = d.id ? await prisma.jobTitle.update({ where: { id: d.id }, data }) : await prisma.jobTitle.create({ data });
    await prisma.auditLog.create({ data: { userId: user.id, action: d.id ? "UPDATE" : "CREATE", entity: "JobTitle", entityId: saved.id, after: data } });
    return { ok: true };
  } catch (e) {
    if (uniqueViolation(e, "code") || uniqueViolation(e, "name")) return { ok: false, error: "Ya existe un cargo con ese código o nombre." };
    return toFailure(e);
  }
}
