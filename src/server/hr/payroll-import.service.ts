import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { BusinessError, toFailure } from "@/server/quotes/budget.service";
import { loadPricingContext } from "@/server/masters/pricing-context";
import type { Db } from "@/server/masters/resources.data";
import { nextNumber } from "@/server/sequence";
import { todayInLima } from "@/lib/quotes/new-quote";
import type { LaborRates } from "@/lib/hr/payroll-cost";
import {
  analyzePayrollRows,
  confirmPayrollSchema,
  planPayroll,
  type EmployeeWrite,
  type PayrollContext,
  type PayrollRow,
  type PayrollSummary,
} from "@/lib/hr/payroll-import";
import { parsePayrollWorkbook, type ParsedPayroll } from "@/lib/hr/payroll-parse";

/**
 * Carga masiva de personal desde la planilla mensual (Excel):
 *   1. Vista previa: lee el archivo y arma el plan, sin escribir nada.
 *   2. Confirmación: el navegador vuelve a enviar el MISMO archivo (se verifica
 *      su huella SHA-256 contra la de la vista previa) con las elecciones del
 *      usuario (cargo por texto de la planilla, régimen de los nuevos, filas
 *      excluidas). En UNA transacción se vuelve a planificar con datos frescos,
 *      se crean los cargos nuevos, se hace el upsert por DNI, se liberan las
 *      asignaciones de quien queda cesado y se registra el lote PER-AA-NNNN
 *      con su auditoría.
 * Nunca toca las tarifas de mano de obra (LaborRate) que usan los APU.
 */

type Failure = { ok: false; error: string };

/** Tamaño máximo del Excel (la planilla mensual pesa ~0,6 MB). */
export const MAX_PAYROLL_BYTES = 15 * 1024 * 1024;

const dec = (n: number) => new Prisma.Decimal(n.toString());
const num = (v: Prisma.Decimal | null | undefined) => (v == null ? 0 : v.toNumber());
const numOrNull = (v: Prisma.Decimal | null | undefined) => (v == null ? null : v.toNumber());
const iso = (dt: Date | null | undefined) => (dt ? dt.toISOString().slice(0, 10) : null);
const day = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;

// -----------------------------------------------------------------------------
//  Datos del ERP para el plan
// -----------------------------------------------------------------------------

/** Tasas de la tarifa de mano de obra para el costo empresa (solo MYPE y régimen general). */
export function ratesOf(l: Prisma.LaborRateGetPayload<object> | null): LaborRates | null {
  if (!l || (l.regime !== "MYPE" && l.regime !== "REGIMEN_GENERAL")) return null;
  return {
    regime: l.regime,
    dailyHours: num(l.dailyHours),
    weeklyHours: num(l.weeklyHours),
    gratificationRate: num(l.gratificationRate),
    gratificationBonusRate: num(l.gratificationBonusRate),
    ctsRate: num(l.ctsRate),
    vacationRate: num(l.vacationRate),
    essaludRate: num(l.essaludRate),
    sctrHealthRate: num(l.sctrHealthRate),
    sctrPensionRate: num(l.sctrPensionRate),
    lifeInsuranceRate: num(l.lifeInsuranceRate),
    otherChargesRate: num(l.otherChargesRate),
    monthlyFixedAllowances: num(l.monthlyFixedAllowances),
    eppMonthly: num(l.eppMonthly),
    eppSpecialMonthly: num(l.eppSpecialMonthly),
    covidMonthly: num(l.covidMonthly),
    medicalExamMonthly: num(l.medicalExamMonthly),
  };
}

/** Colaboradores con los DNI del archivo, cargos, tarifas de mano de obra y parámetros REMYPE. */
export async function loadPayrollContext(db: Db, dnis: readonly string[], today: string): Promise<PayrollContext> {
  const keys = [...new Set(dnis.map((x) => x.toUpperCase()))];
  const [employees, jobTitles, pricing, activeNotInFile] = await Promise.all([
    keys.length
      ? db.employee.findMany({
          where: { dni: { in: keys } },
          select: {
            id: true, dni: true, firstName: true, lastName: true, jobTitleId: true, laborRegime: true, isActive: true, hireDate: true, terminationDate: true,
            baseSalary: true, familyAllowance: true, familyAllowanceAmount: true, pensionSystem: true, afpCommission: true, cuspp: true, bankName: true, bankAccount: true,
            hourlyRate: true, dailyRate: true,
            _count: { select: { assignments: { where: { releasedAt: null } } } },
          },
        })
      : Promise.resolve([]),
    db.jobTitle.findMany({ orderBy: { name: "asc" }, select: { id: true, code: true, name: true, isActive: true, aliases: true, laborResourceId: true } }),
    loadPricingContext(db),
    db.employee.count({ where: { isActive: true, ...(keys.length ? { dni: { notIn: keys } } : {}) } }),
  ]);
  const linked = jobTitles.map((j) => j.laborResourceId).filter((x): x is string => !!x);
  const resources = await db.resource.findMany({
    where: { category: "MANO_DE_OBRA", OR: [{ isActive: true }, { id: { in: linked } }] },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true, unitPrice: true, isActive: true, labor: true },
  });
  return {
    today,
    employees: employees.map((e) => ({
      id: e.id,
      dni: e.dni,
      firstName: e.firstName,
      lastName: e.lastName,
      jobTitleId: e.jobTitleId,
      laborRegime: e.laborRegime,
      isActive: e.isActive,
      hireDate: iso(e.hireDate),
      terminationDate: iso(e.terminationDate),
      baseSalary: numOrNull(e.baseSalary),
      familyAllowance: e.familyAllowance,
      familyAllowanceAmount: numOrNull(e.familyAllowanceAmount),
      pensionSystem: e.pensionSystem,
      afpCommission: e.afpCommission,
      cuspp: e.cuspp,
      bankName: e.bankName,
      bankAccount: e.bankAccount,
      hourlyRate: num(e.hourlyRate),
      dailyRate: num(e.dailyRate),
      openAssignments: e._count.assignments,
    })),
    jobTitles,
    laborResources: resources.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      position: r.labor?.position ?? null,
      unitPrice: num(r.unitPrice),
      isActive: r.isActive,
      rates: ratesOf(r.labor),
    })),
    remype: pricing.remype,
    activeNotInFile,
  };
}

// -----------------------------------------------------------------------------
//  Vista previa
// -----------------------------------------------------------------------------

export interface PayrollPreview {
  fileName: string;
  sha256: string;
  size: number;
  parsed: Omit<ParsedPayroll, "rows">;
  rows: PayrollRow[];
  context: PayrollContext;
  /** Importaciones anteriores del mismo archivo */
  previous: { number: string; createdAt: string; user: string | null; sheet: string }[];
}

async function readWorkbook(data: Buffer, sheet?: string | null) {
  try {
    return await parsePayrollWorkbook(data, sheet);
  } catch {
    throw new BusinessError("No se pudo leer el archivo. Verifique que sea un Excel .xlsx o .xlsm (si es .xls, ábralo y guárdelo como .xlsx).");
  }
}

export async function previewPayrollImport(fileName: string, data: Buffer, sheet?: string | null): Promise<PayrollPreview> {
  if (data.byteLength === 0) throw new BusinessError("El archivo está vacío.");
  if (data.byteLength > MAX_PAYROLL_BYTES) throw new BusinessError("El archivo pasa de 15 MB.");
  const sha256 = createHash("sha256").update(data).digest("hex");
  const { rows, ...parsed } = await readWorkbook(data, sheet);
  const today = todayInLima();
  const dnis = analyzePayrollRows(rows, { today, rmv: 0, familyAllowancePct: 0 })
    .map((r) => r.dni)
    .filter((x): x is string => !!x);
  const [context, previous] = await Promise.all([
    loadPayrollContext(prisma, dnis, today),
    prisma.employeeImport.findMany({
      where: { sha256 },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { number: true, createdAt: true, sheet: true, createdBy: { select: { name: true } } },
    }),
  ]);
  return {
    fileName,
    sha256,
    size: data.byteLength,
    parsed,
    rows,
    context,
    previous: previous.map((p) => ({ number: p.number, createdAt: p.createdAt.toISOString(), user: p.createdBy.name, sheet: p.sheet })),
  };
}

// -----------------------------------------------------------------------------
//  Confirmación
// -----------------------------------------------------------------------------

export interface PayrollImportResult extends PayrollSummary {
  number: string;
  sheet: string;
  jobTitlesCreated: string[];
  aliasesAdded: number;
  assignmentsReleased: number;
}

function employeeData(w: EmployeeWrite, jobTitleId: string): Prisma.EmployeeUncheckedUpdateInput {
  return {
    jobTitleId,
    baseSalary: dec(w.baseSalary),
    familyAllowance: w.familyAllowance,
    familyAllowanceAmount: w.familyAllowanceAmount == null ? null : dec(w.familyAllowanceAmount),
    hourlyRate: dec(w.hourlyRate),
    dailyRate: dec(w.dailyRate),
    isActive: w.isActive,
    ...(w.hireDate !== undefined ? { hireDate: day(w.hireDate) } : {}),
    ...(w.terminationDate !== undefined ? { terminationDate: day(w.terminationDate) } : {}),
    ...(w.pensionSystem ? { pensionSystem: w.pensionSystem, afpCommission: w.afpCommission ?? null } : {}),
    ...(w.cuspp ? { cuspp: w.cuspp } : {}),
    ...(w.bankName ? { bankName: w.bankName } : {}),
    ...(w.bankAccount ? { bankAccount: w.bankAccount } : {}),
  };
}

/**
 * Registra la importación revisada. Todo o nada: una sola transacción con el
 * correlativo PER (que además serializa importaciones simultáneas).
 * `canUpdate`: el usuario puede modificar fichas y cargos (RR. HH. › Modificar).
 */
export async function confirmPayrollImport(
  user: CurrentUser,
  fileName: string,
  data: Buffer,
  raw: unknown,
  opts: { canUpdate: boolean },
): Promise<{ ok: true; result: PayrollImportResult } | Failure> {
  try {
    const input = confirmPayrollSchema.parse(raw);
    const sha256 = createHash("sha256").update(data).digest("hex");
    if (sha256 !== input.sha256) throw new BusinessError("El archivo no es el mismo de la vista previa (cambió su contenido). Vuelva a previsualizarlo.");
    const { rows, ...parsed } = await readWorkbook(data, input.sheet);
    if (parsed.sheet !== input.sheet) throw new BusinessError(`El archivo ya no tiene la hoja «${input.sheet.trim()}».`);
    if (parsed.problem) throw new BusinessError(parsed.problem);

    const pricing = await loadPricingContext(prisma);
    const today = todayInLima();
    const analyzed = analyzePayrollRows(rows, { today, rmv: Number(pricing.remype.rmv), familyAllowancePct: Number(pricing.remype.familyAllowancePct) });
    const dnis = analyzed.map((r) => r.dni).filter((x): x is string => !!x);

    return await prisma.$transaction(
      async (tx) => {
        // El correlativo bloquea su fila hasta el fin: dos importaciones no se cruzan
        const number = await nextNumber(tx, "PER");
        const ctx = await loadPayrollContext(tx, dnis, today);
        const plan = planPayroll(analyzed, ctx, { cargos: input.cargos, regime: input.regime, excluded: input.excluded });
        const s = plan.summary;
        const toWrite = plan.rows.filter((r) => r.status === "NUEVO" || r.status === "ACTUALIZA");
        const usedKeys = new Set(toWrite.map((r) => r.cargoKey));
        const cargos = plan.cargos.filter((c) => usedKeys.has(c.key));

        const badCargo = cargos.find((c) => c.errors.length);
        if (badCargo) throw new BusinessError(`Cargo «${badCargo.raw}»: ${badCargo.errors[0]}`);
        if (toWrite.length === 0) throw new BusinessError("No hay nada que importar: todas las filas están sin cambios, excluidas o con error.");
        if (input.expected && (input.expected.create !== s.create || input.expected.update !== s.update || input.expected.jobTitles !== s.jobTitlesToCreate)) {
          throw new BusinessError(
            `El personal del ERP cambió desde la vista previa (ahora: ${s.create} nuevo(s), ${s.update} actualización(es), ${s.jobTitlesToCreate} cargo(s) nuevo(s)). ` +
              "Otro usuario registró o modificó colaboradores: vuelva a previsualizar el archivo.",
          );
        }
        const createsJobs = cargos.some((c) => c.action === "CREAR" || c.addAlias);
        if ((s.update > 0 || createsJobs) && !opts.canUpdate) {
          throw new BusinessError("Actualizar fichas existentes o crear cargos requiere permiso de modificación en RR. HH.");
        }

        // 1. Cargos nuevos y alias recordados
        const jobIdByKey = new Map<string, string>();
        const jobTitlesCreated: string[] = [];
        let aliasesAdded = 0;
        for (const c of cargos) {
          if (c.action === "CREAR") {
            if (c.laborResource) {
              const r = await tx.resource.findUnique({ where: { id: c.laborResource.id }, select: { category: true } });
              if (r?.category !== "MANO_DE_OBRA") throw new BusinessError(`La tarifa elegida para «${c.raw}» no es de mano de obra.`);
            }
            const job = await tx.jobTitle.create({
              data: { code: c.jobTitle.code, name: c.jobTitle.name, laborResourceId: c.laborResource?.id ?? null, aliases: [c.key] },
            });
            await tx.auditLog.create({ data: { userId: user.id, action: "CREATE", entity: "JobTitle", entityId: job.id, after: json({ code: job.code, name: job.name, laborResourceId: job.laborResourceId, origen: number }) } });
            jobIdByKey.set(c.key, job.id);
            jobTitlesCreated.push(job.name);
          } else {
            jobIdByKey.set(c.key, c.jobTitle.id!);
            if (c.addAlias) {
              await tx.jobTitle.update({ where: { id: c.jobTitle.id! }, data: { aliases: { push: c.key } } });
              await tx.auditLog.create({ data: { userId: user.id, action: "UPDATE", entity: "JobTitle", entityId: c.jobTitle.id!, after: json({ aliasAgregado: c.key, origen: number }) } });
              aliasesAdded++;
            }
          }
        }

        // 2. Upsert por DNI
        let assignmentsReleased = 0;
        const note = (row: number) => clip(`Alta por carga masiva ${number} (${fileName}, hoja ${input.sheet.trim()}, fila ${row}).`, 2000);
        for (const r of toWrite) {
          const w = r.write!;
          const jobTitleId = jobIdByKey.get(r.cargoKey!)!;
          if (r.status === "NUEVO") {
            const created = await tx.employee.create({
              data: {
                ...(employeeData(w, jobTitleId) as Prisma.EmployeeUncheckedCreateInput),
                dni: w.dni,
                firstName: w.firstName!,
                lastName: w.lastName!,
                laborRegime: w.laborRegime ?? input.regime,
                notes: note(r.row),
              },
            });
            await tx.auditLog.create({ data: { userId: user.id, action: "CREATE", entity: "Employee", entityId: created.id, after: json({ ...created, origen: number, fila: r.row }) } });
            continue;
          }
          const before = await tx.employee.findUniqueOrThrow({ where: { id: r.existing!.id } });
          const updated = await tx.employee.update({ where: { id: before.id }, data: employeeData(w, jobTitleId) });
          if (before.isActive && !updated.isActive) {
            const rel = await tx.assignment.updateMany({ where: { employeeId: updated.id, releasedAt: null }, data: { releasedAt: new Date() } });
            assignmentsReleased += rel.count;
          }
          await tx.auditLog.create({
            data: { userId: user.id, action: "UPDATE", entity: "Employee", entityId: updated.id, before: json(before), after: json({ ...updated, origen: number, fila: r.row, cambios: r.changes.map((c) => c.label) }) },
          });
        }

        const result: PayrollImportResult = { ...s, number, sheet: input.sheet, jobTitlesCreated, aliasesAdded, assignmentsReleased };
        const imp = await tx.employeeImport.create({
          data: { number, fileName: clip(fileName, 255), sha256, sheet: input.sheet, summary: json(result), createdById: user.id },
        });
        await tx.auditLog.create({
          data: { userId: user.id, action: "CREATE", entity: "EmployeeImport", entityId: imp.id, after: json({ number, fileName: imp.fileName, sha256, sheet: input.sheet, regime: input.regime, summary: result }) },
        });
        return { ok: true as const, result };
      },
      { timeout: 120_000, maxWait: 20_000 },
    );
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { ok: false, error: "Otro usuario registró colaboradores o cargos con los mismos datos al mismo tiempo. Vuelva a previsualizar y confirme de nuevo." };
    }
    if (e instanceof Error && e.name === "ZodError") return { ok: false, error: "Datos de confirmación inválidos: vuelva a previsualizar el archivo." };
    return toFailure(e);
  }
}

// -----------------------------------------------------------------------------
//  Historial
// -----------------------------------------------------------------------------

export interface PayrollImportHistoryRow {
  id: string;
  number: string;
  createdAt: string;
  fileName: string;
  sheet: string;
  user: string | null;
  rows: number;
  created: number;
  updated: number;
  ceased: number;
}

export async function listRecentPayrollImports(limit = 10): Promise<PayrollImportHistoryRow[]> {
  const rows = await prisma.employeeImport.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true, number: true, createdAt: true, fileName: true, sheet: true, summary: true, createdBy: { select: { name: true } } },
  });
  return rows.map((r) => {
    const s = (r.summary ?? {}) as Partial<PayrollImportResult>;
    return {
      id: r.id,
      number: r.number,
      createdAt: r.createdAt.toISOString(),
      fileName: r.fileName,
      sheet: r.sheet.trim(),
      user: r.createdBy.name,
      rows: s.rows ?? 0,
      created: s.create ?? 0,
      updated: s.update ?? 0,
      ceased: s.ceased ?? 0,
    };
  });
}
