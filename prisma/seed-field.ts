/**
 * Datos demo de Operaciones de campo y RR. HH.: cargos vinculados a los recursos
 * de mano de obra del APU, personal con SCTR / EMO (incluye casos vencidos y por
 * vencer para ver las alertas), la ficha del supervisor de campo demo y su
 * asignación aa una OT abierta.
 *
 * Idempotente: no modifica cargos ni fichas que ya existan (se editan en RR. HH.).
 * DNI ficticios (prefijo 990…).
 */
import { Prisma, type EmoResult, type LaborRegime, type PrismaClient } from "@prisma/client";

const dec = (n: number) => new Prisma.Decimal(n.toString());
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
function addDays(iso: string, n: number) {
  const d = day(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** [código, cargo, especialidad, recurso MO del APU] */
const JOB_TITLES: [string, string, string, string | null][] = [
  ["ELE-OP", "Operario electricista", "Electricidad", "MO-0001"],
  ["ELE-OF", "Oficial electricista", "Electricidad", "MO-0002"],
  ["AYU", "Ayudante", "General", "MO-0003"],
  ["ING-RES", "Ingeniero residente", "Supervisión", "MO-0010"],
  ["SSOMA", "Supervisor SSOMA", "Seguridad", "MO-0011"],
  ["SUP-CAMPO", "Supervisor de campo", "Supervisión", null],
];

interface DemoEmployee {
  dni: string;
  firstName: string;
  lastName: string;
  job: string;
  regime: LaborRegime;
  hourly: number;
  /** días desde hoy hasta el vencimiento (negativo = vencido) */
  sctrIn: number;
  emoIn: number;
  emoResult: EmoResult;
  trainings: string[];
  supervisorUser?: boolean;
}

const BASIC = ["Inducción SSOMA", "Riesgo eléctrico (NFPA 70E)"];
const ALTURA = [...BASIC, "Trabajos en altura"];

const EMPLOYEES: DemoEmployee[] = [
  { dni: "99000001", firstName: "Juan Carlos", lastName: "Quispe Mamani", job: "ELE-OP", regime: "CONSTRUCCION_CIVIL", hourly: 11.1, sctrIn: 140, emoIn: 300, emoResult: "APTO", trainings: [...ALTURA, "Bloqueo y etiquetado (LOTO)"] },
  { dni: "99000002", firstName: "Luis Alberto", lastName: "Huamán Torres", job: "ELE-OP", regime: "CONSTRUCCION_CIVIL", hourly: 11.1, sctrIn: 10, emoIn: 260, emoResult: "APTO", trainings: ALTURA },
  { dni: "99000003", firstName: "Miguel Ángel", lastName: "Flores Ccori", job: "ELE-OP", regime: "CONSTRUCCION_CIVIL", hourly: 11.1, sctrIn: -6, emoIn: 200, emoResult: "APTO", trainings: BASIC },
  { dni: "99000004", firstName: "José Antonio", lastName: "Rojas Paredes", job: "ELE-OF", regime: "CONSTRUCCION_CIVIL", hourly: 8.7, sctrIn: 140, emoIn: 320, emoResult: "APTO", trainings: ALTURA },
  { dni: "99000005", firstName: "Pedro Pablo", lastName: "Gutiérrez Salas", job: "ELE-OF", regime: "CONSTRUCCION_CIVIL", hourly: 8.7, sctrIn: 140, emoIn: 180, emoResult: "APTO_CON_RESTRICCIONES", trainings: BASIC },
  { dni: "99000006", firstName: "Raúl", lastName: "Mendoza Apaza", job: "ELE-OF", regime: "CONSTRUCCION_CIVIL", hourly: 8.7, sctrIn: 140, emoIn: -15, emoResult: "APTO", trainings: BASIC },
  { dni: "99000007", firstName: "Carlos Enrique", lastName: "Vargas Lazo", job: "AYU", regime: "CONSTRUCCION_CIVIL", hourly: 7.8, sctrIn: 140, emoIn: 330, emoResult: "APTO", trainings: ALTURA },
  { dni: "99000008", firstName: "Wilmer", lastName: "Condori Huanca", job: "AYU", regime: "CONSTRUCCION_CIVIL", hourly: 7.8, sctrIn: 140, emoIn: 330, emoResult: "APTO", trainings: BASIC },
  { dni: "99000009", firstName: "Elmer", lastName: "Ticona Ramos", job: "AYU", regime: "CONSTRUCCION_CIVIL", hourly: 7.8, sctrIn: 140, emoIn: 12, emoResult: "APTO", trainings: BASIC },
  { dni: "99000010", firstName: "Rosa María", lastName: "Chávez León", job: "SSOMA", regime: "REGIMEN_GENERAL", hourly: 26, sctrIn: 200, emoIn: 300, emoResult: "APTO", trainings: [...ALTURA, "Primeros auxilios", "Uso de extintores"] },
  { dni: "99000011", firstName: "Supervisor", lastName: "de Campo (demo)", job: "SUP-CAMPO", regime: "REGIMEN_GENERAL", hourly: 22, sctrIn: 200, emoIn: 300, emoResult: "APTO", trainings: [...ALTURA, "Bloqueo y etiquetado (LOTO)"], supervisorUser: true },
];

export async function seedFieldData(prisma: PrismaClient, today: string) {
  const out = { jobTitles: 0, employees: 0, assignedWorkOrder: null as string | null, crew: 0 };

  // --- Cargos ---------------------------------------------------------------------
  const resources = await prisma.resource.findMany({ where: { code: { in: JOB_TITLES.map((j) => j[3]).filter((c): c is string => !!c) } }, select: { id: true, code: true } });
  const resourceId = new Map(resources.map((r) => [r.code, r.id]));
  const jobId = new Map<string, string>();
  for (const [code, name, specialty, mo] of JOB_TITLES) {
    const existing = await prisma.jobTitle.findFirst({ where: { OR: [{ code }, { name }] } });
    const j = existing ?? (await prisma.jobTitle.create({ data: { code, name, specialty, laborResourceId: mo ? (resourceId.get(mo) ?? null) : null } }));
    if (!existing) out.jobTitles++;
    jobId.set(code, j.id);
  }

  // --- Personal --------------------------------------------------------------------
  const supervisor = await prisma.user.findUnique({ where: { email: "supervisor@sat.local" }, select: { id: true } });
  const employeeId = new Map<string, string>();
  for (const e of EMPLOYEES) {
    const existing = await prisma.employee.findUnique({ where: { dni: e.dni } });
    if (existing) {
      employeeId.set(e.dni, existing.id);
      continue;
    }
    const linkUser = e.supervisorUser && supervisor && !(await prisma.employee.findUnique({ where: { userId: supervisor.id } }));
    const created = await prisma.employee.create({
      data: {
        dni: e.dni,
        firstName: e.firstName,
        lastName: e.lastName,
        jobTitleId: jobId.get(e.job)!,
        laborRegime: e.regime,
        hourlyRate: dec(e.hourly),
        dailyRate: dec(Math.round(e.hourly * 8 * 100) / 100),
        hireDate: day(addDays(today, -400)),
        sctrInsurer: "Rímac Seguros (demo)",
        sctrPolicy: "SCTR-DEMO-2026",
        sctrExpiry: day(addDays(today, e.sctrIn)),
        emoDate: day(addDays(today, e.emoIn - 365)),
        emoExpiry: day(addDays(today, e.emoIn)),
        emoResult: e.emoResult,
        userId: linkUser ? supervisor!.id : null,
        notes: e.emoResult === "APTO_CON_RESTRICCIONES" ? "Restricción médica: no levantar cargas mayores a 15 kg." : null,
        trainings: {
          create: e.trainings.map((name, i) => ({
            name,
            provider: "SAT INDUSTRIALES (interno)",
            hours: dec(name === "Inducción SSOMA" ? 8 : 4),
            completedAt: day(addDays(today, -300 + i * 20)),
            expiresAt: name === "Trabajos en altura" ? day(addDays(today, 65 + i * 20)) : null,
          })),
        },
      },
    });
    employeeId.set(e.dni, created.id);
    out.employees++;
  }

  // --- Supervisor demo en una OT abierta y cuadrilla nominal habilitada -----------------
  if (supervisor) {
    const already = await prisma.workOrder.findFirst({ where: { supervisorId: supervisor.id }, select: { number: true } });
    if (already) out.assignedWorkOrder = already.number;
    else {
      const wo = await prisma.workOrder.findFirst({
        where: { supervisorId: null, status: { in: ["PLANIFICADA", "LIBERADA", "EN_EJECUCION"] } },
        orderBy: { number: "asc" },
        select: { id: true, number: true, plannedStart: true },
      });
      if (wo) {
        await prisma.workOrder.update({ where: { id: wo.id }, data: { supervisorId: supervisor.id } });
        out.assignedWorkOrder = wo.number;
        const admin = await prisma.user.findFirst({ where: { roles: { some: { role: { code: "ADMIN" } } } }, select: { id: true } });
        const hasCrew = await prisma.assignment.count({ where: { workOrderId: wo.id } });
        if (admin && hasCrew === 0) {
          // Solo personal habilitado (SCTR y EMO vigentes, EMO apto)
          const crew = ["99000001", "99000004", "99000007", "99000011"].map((dni) => employeeId.get(dni)).filter((x): x is string => !!x);
          for (const id of crew) {
            await prisma.assignment.create({ data: { employeeId: id, workOrderId: wo.id, startDate: wo.plannedStart ?? day(today), plannedHours: dec(0), createdById: admin.id, notes: "Asignación demo" } });
            out.crew++;
          }
        }
      }
    }
  }
  return out;
}
