import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import { explodeResources, policyForMethod } from "@/lib/engine/apu-engine";
import { payrollCost, payrollCostFormula } from "@/lib/hr/payroll-cost";
import { consolidateTareo, fieldFitness, tareoWeek } from "@/lib/hr/tareo";
import { loadPricingContext } from "@/server/masters/pricing-context";
import { ratesOf } from "@/server/hr/payroll-import.service";
import { loadBudgetSource } from "@/server/quotes/budget.queries";

// Consultas de RR. HH.: personal con sus habilitaciones, ficha, tareo semanal y
// requerimiento de personal (HH del presupuesto) frente a lo asignado en una OT.

const iso = (dt: Date | null | undefined) => (dt ? dt.toISOString().slice(0, 10) : null);
const num = (x: Prisma.Decimal | number | null | undefined) => (x == null ? 0 : typeof x === "number" ? x : x.toNumber());
const r2 = (n: number) => Math.round(n * 100) / 100;
const OPEN = ["PLANIFICADA", "LIBERADA", "EN_EJECUCION", "SUSPENDIDA"] as const;

const fitnessOf = (e: { sctrExpiry: Date | null; emoExpiry: Date | null; emoResult: "APTO" | "APTO_CON_RESTRICCIONES" | "NO_APTO" | null; isActive: boolean }, today: string) =>
  fieldFitness({ sctrExpiry: iso(e.sctrExpiry), emoExpiry: iso(e.emoExpiry), emoResult: e.emoResult, isActive: e.isActive }, today);

export type EmployeeFilter = "activos" | "alertas" | "bajas" | "todos";

export async function loadEmployees(opts: { q?: string; filter?: EmployeeFilter; jobTitleId?: string }, today: string) {
  const q = opts.q?.trim();
  const where: Prisma.EmployeeWhereInput = {
    ...(opts.filter === "bajas" ? { isActive: false } : opts.filter === "todos" ? {} : { isActive: true }),
    ...(opts.jobTitleId ? { jobTitleId: opts.jobTitleId } : {}),
    ...(q ? { OR: [{ dni: { contains: q } }, { firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const rows = await prisma.employee.findMany({
    where,
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: {
      id: true, dni: true, firstName: true, lastName: true, laborRegime: true, hourlyRate: true, dailyRate: true, isActive: true,
      sctrExpiry: true, emoExpiry: true, emoResult: true,
      jobTitle: { select: { name: true, specialty: true } },
      assignments: { where: { releasedAt: null }, select: { workOrder: { select: { id: true, number: true } } } },
      _count: { select: { trainings: true } },
    },
  });
  const list = rows.map((e) => {
    const f = fitnessOf(e, today);
    return {
      id: e.id,
      dni: e.dni,
      name: `${e.lastName}, ${e.firstName}`,
      jobTitle: e.jobTitle.name,
      specialty: e.jobTitle.specialty,
      regime: e.laborRegime,
      hourlyRate: num(e.hourlyRate),
      dailyRate: num(e.dailyRate),
      isActive: e.isActive,
      sctrExpiry: iso(e.sctrExpiry),
      emoExpiry: iso(e.emoExpiry),
      emoResult: e.emoResult,
      fitness: { ok: f.ok, sctr: f.sctr, emo: f.emo, blocks: f.blocks, warnings: f.warnings },
      workOrders: e.assignments.map((a) => a.workOrder),
      trainings: e._count.trainings,
    };
  });
  return opts.filter === "alertas" ? list.filter((e) => !e.fitness.ok || e.fitness.warnings.length > 0) : list;
}

export async function loadHrSummary(today: string) {
  const all = await loadEmployees({ filter: "activos" }, today);
  return {
    active: all.length,
    blocked: all.filter((e) => !e.fitness.ok).length,
    expiring: all.filter((e) => e.fitness.ok && e.fitness.warnings.length > 0).length,
    assigned: all.filter((e) => e.workOrders.length > 0).length,
  };
}

export async function loadEmployeeForm() {
  const [jobTitles, laborResources] = await Promise.all([
    prisma.jobTitle.findMany({ orderBy: { name: "asc" }, select: { id: true, code: true, name: true, specialty: true, isActive: true, laborResourceId: true, laborResource: { select: { code: true, name: true, unitPrice: true } }, _count: { select: { employees: true } } } }),
    prisma.resource.findMany({ where: { category: "MANO_DE_OBRA", isActive: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, unitPrice: true } }),
  ]);
  return {
    jobTitles: jobTitles.map((j) => ({
      id: j.id, code: j.code, name: j.name, specialty: j.specialty, isActive: j.isActive, laborResourceId: j.laborResourceId,
      laborResource: j.laborResource ? `${j.laborResource.code} · ${j.laborResource.name} (S/ ${num(j.laborResource.unitPrice).toFixed(2)}/h)` : null,
      employees: j._count.employees,
    })),
    laborResources: laborResources.map((r) => ({ id: r.id, label: `${r.code} · ${r.name}`, rate: num(r.unitPrice) })),
  };
}

export async function loadEmployee(id: string, today: string) {
  const [e, pricing] = await Promise.all([
    prisma.employee.findUnique({
    where: { id },
    include: {
      jobTitle: { select: { id: true, name: true, specialty: true, laborResource: { select: { code: true, name: true, unitPrice: true, labor: true } } } },
      user: { select: { email: true, name: true } },
      trainings: { orderBy: { completedAt: "desc" } },
      assignments: {
        orderBy: { startDate: "desc" },
        select: { id: true, startDate: true, endDate: true, plannedHours: true, releasedAt: true, notes: true, workOrder: { select: { id: true, number: true, title: true, status: true } } },
      },
      attendance: {
        where: { date: { gte: new Date(Date.parse(`${today}T00:00:00Z`) - 45 * 86_400_000) } },
        orderBy: { date: "desc" },
        select: { id: true, date: true, status: true, normalHours: true, overtime25Hours: true, overtime35Hours: true, holidayHours: true, source: true, notes: true, workOrder: { select: { number: true } }, dailyLog: { select: { id: true, number: true } } },
      },
    },
    }),
    loadPricingContext(prisma),
  ]);
  if (!e) return null;
  const f = fitnessOf(e, today);
  const res = e.jobTitle.laborResource;
  const familyAmount = e.familyAllowance ? num(e.familyAllowanceAmount) : 0;
  const cost =
    e.baseSalary != null && num(e.baseSalary) > 0
      ? payrollCost({ regime: e.laborRegime, baseSalary: num(e.baseSalary), familyAllowance: familyAmount, rates: ratesOf(res?.labor ?? null), remype: pricing.remype })
      : null;
  return {
    form: {
      id: e.id,
      dni: e.dni,
      firstName: e.firstName,
      lastName: e.lastName,
      jobTitleId: e.jobTitleId,
      laborRegime: e.laborRegime,
      hourlyRate: num(e.hourlyRate),
      dailyRate: num(e.dailyRate),
      phone: e.phone,
      email: e.email,
      hireDate: iso(e.hireDate),
      terminationDate: iso(e.terminationDate),
      baseSalary: e.baseSalary == null ? null : num(e.baseSalary),
      familyAllowance: e.familyAllowance,
      familyAllowanceAmount: e.familyAllowanceAmount == null ? null : num(e.familyAllowanceAmount),
      pensionSystem: e.pensionSystem,
      afpCommission: e.afpCommission,
      cuspp: e.cuspp,
      bankName: e.bankName,
      bankAccount: e.bankAccount,
      sctrInsurer: e.sctrInsurer,
      sctrPolicy: e.sctrPolicy,
      sctrExpiry: iso(e.sctrExpiry),
      emoDate: iso(e.emoDate),
      emoExpiry: iso(e.emoExpiry),
      emoResult: e.emoResult,
      isActive: e.isActive,
      notes: e.notes,
    },
    name: `${e.lastName}, ${e.firstName}`,
    jobTitle: e.jobTitle.name,
    user: e.user ? `${e.user.name} (${e.user.email})` : null,
    fitness: { ok: f.ok, sctr: f.sctr, emo: f.emo, blocks: f.blocks, warnings: f.warnings },
    /** Costo hora-hombre según la planilla (sueldo + AF) frente a la tarifa APU del cargo */
    payroll: cost
      ? {
          ...cost,
          formula: payrollCostFormula(cost),
          familyAllowance: familyAmount,
          apu: res ? { code: res.code, name: res.name, hourly: num(res.unitPrice) } : null,
          tareo: { hourly: num(e.hourlyRate), daily: num(e.dailyRate) },
        }
      : null,
    trainings: e.trainings.map((t) => ({ id: t.id, name: t.name, provider: t.provider, hours: t.hours == null ? null : num(t.hours), completedAt: iso(t.completedAt)!, expiresAt: iso(t.expiresAt) })),
    assignments: e.assignments.map((a) => ({
      id: a.id, start: iso(a.startDate)!, end: iso(a.endDate), plannedHours: num(a.plannedHours), released: !!a.releasedAt, notes: a.notes,
      workOrder: { id: a.workOrder.id, number: a.workOrder.number, title: a.workOrder.title, status: a.workOrder.status },
    })),
    attendance: e.attendance.map((r) => ({
      id: r.id, date: iso(r.date)!, status: r.status, source: r.source, notes: r.notes,
      hours: r2(num(r.normalHours) + num(r.overtime25Hours) + num(r.overtime35Hours) + num(r.holidayHours)),
      detail: { normal: num(r.normalHours), ot25: num(r.overtime25Hours), ot35: num(r.overtime35Hours), holiday: num(r.holidayHours) },
      workOrder: r.workOrder?.number ?? null,
      dailyLog: r.dailyLog ? { id: r.dailyLog.id, number: r.dailyLog.number } : null,
    })),
  };
}

/** Tareo semanal (lunes a domingo) consolidado de la asistencia (partes aprobados + registros manuales). */
export async function loadTareo(anyDate: string, workOrderId?: string | null) {
  const week = tareoWeek(anyDate);
  const where: Prisma.AttendanceRecordWhereInput = {
    date: { gte: new Date(`${week.start}T00:00:00Z`), lte: new Date(`${week.end}T00:00:00Z`) },
    ...(workOrderId ? { workOrderId } : {}),
  };
  const [records, holidays, workOrders] = await Promise.all([
    prisma.attendanceRecord.findMany({
      where,
      select: {
        id: true, employeeId: true, date: true, status: true, normalHours: true, overtime25Hours: true, overtime35Hours: true, holidayHours: true, source: true,
        workOrder: { select: { number: true } },
        employee: { select: { id: true, dni: true, firstName: true, lastName: true, laborRegime: true, hourlyRate: true, jobTitle: { select: { name: true } } } },
      },
    }),
    prisma.holiday.findMany({
      where: { calendar: { isDefault: true }, date: { gte: new Date(`${week.start}T00:00:00Z`), lte: new Date(`${week.end}T00:00:00Z`) } },
      select: { date: true, name: true },
    }),
    prisma.workOrder.findMany({ where: { status: { in: [...OPEN, "TERMINADA"] } }, orderBy: { number: "desc" }, select: { id: true, number: true, title: true } }),
  ]);
  const employees = new Map(
    records.map((r) => [
      r.employee.id,
      { id: r.employee.id, dni: r.employee.dni, name: `${r.employee.lastName}, ${r.employee.firstName}`, jobTitle: r.employee.jobTitle.name, regime: r.employee.laborRegime, hourlyRate: num(r.employee.hourlyRate) },
    ]),
  );
  const rows = consolidateTareo(
    week.start,
    [...employees.values()],
    records.map((r) => ({
      employeeId: r.employeeId,
      date: iso(r.date)!,
      status: r.status,
      normalHours: num(r.normalHours),
      overtime25Hours: num(r.overtime25Hours),
      overtime35Hours: num(r.overtime35Hours),
      holidayHours: num(r.holidayHours),
      workOrder: r.workOrder?.number ?? null,
    })),
  );
  const totals = rows.reduce(
    (t, r) => ({ normal: t.normal + r.normal, ot25: t.ot25 + r.ot25, ot35: t.ot35 + r.ot35, holiday: t.holiday + r.holiday, total: t.total + r.total, amount: t.amount + r.amount }),
    { normal: 0, ot25: 0, ot35: 0, holiday: 0, total: 0, amount: 0 },
  );
  return {
    week,
    holidays: holidays.map((h) => ({ date: iso(h.date)!, name: h.name })),
    rows,
    totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, r2(v)])) as typeof totals,
    manual: records.filter((r) => r.source === "MANUAL").length,
    workOrders,
  };
}

/** Colaboradores activos para marcar asistencia manual. */
export async function loadActiveEmployeeOptions() {
  const rows = await prisma.employee.findMany({ where: { isActive: true }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }], select: { id: true, dni: true, firstName: true, lastName: true, jobTitle: { select: { name: true } } } });
  return rows.map((e) => ({ id: e.id, label: `${e.lastName}, ${e.firstName} · ${e.jobTitle.name} · DNI ${e.dni}` }));
}

/**
 * Requerimiento de personal de la OT: HH del presupuesto (explosión de los APU de
 * la cotización, por recurso de mano de obra) frente a las HH asignadas y las
 * trabajadas por los colaboradores de cada cargo; y los candidatos para asignar.
 */
export async function loadCrewPlan(workOrderId: string, today: string) {
  const wo = await prisma.workOrder.findUnique({ where: { id: workOrderId }, select: { quoteId: true } });
  if (!wo) return null;
  const [budget, assignments, attendance, candidates, jobTitles] = await Promise.all([
    wo.quoteId
      ? loadBudgetSource(prisma, wo.quoteId).then(({ input }) => explodeResources(input.wbs, { quoteDailyHours: input.dailyHours, policy: policyForMethod(input.method) }).lines.filter((l) => l.category === "MANO_DE_OBRA" && !l.isPercentage))
      : Promise.resolve([]),
    prisma.assignment.findMany({ where: { workOrderId, releasedAt: null }, select: { plannedHours: true, employee: { select: { jobTitle: { select: { laborResourceId: true } } } } } }),
    prisma.attendanceRecord.findMany({
      where: { workOrderId },
      select: { normalHours: true, overtime25Hours: true, overtime35Hours: true, holidayHours: true, employee: { select: { jobTitle: { select: { laborResourceId: true } } } } },
    }),
    prisma.employee.findMany({
      where: { isActive: true, assignments: { none: { workOrderId, releasedAt: null } } },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, dni: true, firstName: true, lastName: true, isActive: true, sctrExpiry: true, emoExpiry: true, emoResult: true, jobTitle: { select: { name: true, laborResourceId: true } }, assignments: { where: { releasedAt: null }, select: { workOrder: { select: { number: true } } } } },
    }),
    prisma.jobTitle.findMany({ where: { laborResourceId: { not: null } }, select: { name: true, laborResourceId: true } }),
  ]);
  const resources = await prisma.resource.findMany({ where: { id: { in: budget.map((b) => b.resourceId) } }, select: { id: true, code: true, name: true } });
  const resName = new Map(resources.map((r) => [r.id, r]));
  const titlesBy = new Map<string, string[]>();
  for (const j of jobTitles) titlesBy.set(j.laborResourceId!, [...(titlesBy.get(j.laborResourceId!) ?? []), j.name]);

  const assigned = new Map<string, { hours: number; people: number }>();
  for (const a of assignments) {
    const k = a.employee.jobTitle.laborResourceId ?? "otros";
    const cur = assigned.get(k) ?? { hours: 0, people: 0 };
    assigned.set(k, { hours: cur.hours + num(a.plannedHours), people: cur.people + 1 });
  }
  const worked = new Map<string, number>();
  for (const r of attendance) {
    const k = r.employee.jobTitle.laborResourceId ?? "otros";
    worked.set(k, (worked.get(k) ?? 0) + num(r.normalHours) + num(r.overtime25Hours) + num(r.overtime35Hours) + num(r.holidayHours));
  }
  const requirements = budget
    .map((b) => ({
      resourceId: b.resourceId,
      code: resName.get(b.resourceId)?.code ?? "?",
      name: resName.get(b.resourceId)?.name ?? "Recurso",
      jobTitles: titlesBy.get(b.resourceId) ?? [],
      budgetHours: r2(b.totalQuantity),
      assignedHours: r2(assigned.get(b.resourceId)?.hours ?? 0),
      people: assigned.get(b.resourceId)?.people ?? 0,
      workedHours: r2(worked.get(b.resourceId) ?? 0),
    }))
    .sort((a, b) => b.budgetHours - a.budgetHours);

  return {
    requirements,
    candidates: candidates.map((e) => {
      const f = fitnessOf(e, today);
      return {
        id: e.id,
        dni: e.dni,
        name: `${e.lastName}, ${e.firstName}`,
        jobTitle: e.jobTitle.name,
        laborResourceId: e.jobTitle.laborResourceId,
        busyIn: e.assignments.map((a) => a.workOrder.number),
        fitness: { ok: f.ok, blocks: f.blocks, warnings: f.warnings },
      };
    }),
  };
}

export type CrewPlan = NonNullable<Awaited<ReturnType<typeof loadCrewPlan>>>;
export type EmployeeDetail = NonNullable<Awaited<ReturnType<typeof loadEmployee>>>;
export type EmployeeListRow = Awaited<ReturnType<typeof loadEmployees>>[number];
export type TareoData = Awaited<ReturnType<typeof loadTareo>>;
