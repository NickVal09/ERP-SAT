import "server-only";
import type { EmoResult, Prisma } from "@prisma/client";
import type { prisma } from "@/server/db";
import type { CrewPeriod } from "@/lib/operations/daily-log-fields";
import { deliveredToWorkOrder } from "./requirements";

/**
 * Recursos que un parte diario puede declarar: SOLO los de su OT.
 *
 *   Personal   ← cuadrilla de la OT (crew_assignments) vigente en la fecha del parte
 *   Equipos    ← equipos e instrumentos despachados a la OT (Equipment.currentWorkOrderId, estado EN_OBRA)
 *   Materiales ← lo despachado a la OT con vale de salida (kardex: SALIDA_CAMPO − DEVOLUCION_CAMPO)
 *                menos lo ya consumido en otros partes de la misma OT
 *
 * Kardex: el stock sale del almacén UNA vez, con el vale de salida (despacho). El
 * parte solo declara el consumo de ese material en la jornada (control de lo
 * instalado vs. lo que queda en poder de la cuadrilla); su aprobación no genera
 * otra salida. Sin sesión: lo usan la consulta del formulario y los servicios.
 */

type Db = Prisma.TransactionClient | typeof prisma;

const iso = (dt: Date | null | undefined) => (dt ? dt.toISOString().slice(0, 10) : null);
const limaDay = (dt: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(dt);
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export interface CrewMember {
  employeeId: string;
  dni: string;
  name: string;
  jobTitle: string;
  laborResourceId: string | null;
  isActive: boolean;
  sctrExpiry: string | null;
  emoExpiry: string | null;
  emoResult: EmoResult | null;
  /** Periodos de asignación a la OT (incluye los liberados: valen para partes de fechas anteriores) */
  periods: CrewPeriod[];
}

/** Cuadrilla de la OT con sus periodos de asignación. */
export async function workOrderCrew(db: Db, workOrderId: string): Promise<CrewMember[]> {
  const rows = await db.assignment.findMany({
    where: { workOrderId },
    orderBy: [{ employee: { lastName: "asc" } }, { startDate: "asc" }],
    select: {
      startDate: true, endDate: true, releasedAt: true,
      employee: {
        select: {
          id: true, dni: true, firstName: true, lastName: true, isActive: true, sctrExpiry: true, emoExpiry: true, emoResult: true,
          jobTitle: { select: { name: true, laborResourceId: true } },
        },
      },
    },
  });
  const byEmployee = new Map<string, CrewMember>();
  for (const a of rows) {
    const e = a.employee;
    const cur = byEmployee.get(e.id) ?? {
      employeeId: e.id, dni: e.dni, name: `${e.lastName}, ${e.firstName}`, jobTitle: e.jobTitle.name, laborResourceId: e.jobTitle.laborResourceId,
      isActive: e.isActive, sctrExpiry: iso(e.sctrExpiry), emoExpiry: iso(e.emoExpiry), emoResult: e.emoResult, periods: [],
    };
    cur.periods.push({ start: iso(a.startDate)!, end: iso(a.endDate), releasedOn: a.releasedAt ? limaDay(a.releasedAt) : null });
    byEmployee.set(e.id, cur);
  }
  return [...byEmployee.values()];
}

export interface SiteEquipment {
  resourceId: string;
  code: string;
  name: string;
  unit: string;
  /** Marca · modelo · serie / capacidad (instrumentos de calibración: Fluke 726, 744…) */
  detail: string | null;
}

/** Equipos e instrumentos despachados a la OT (EN_OBRA), con tarifa horaria. */
export async function equipmentOnSite(db: Db, workOrderId: string): Promise<SiteEquipment[]> {
  const rows = await db.equipment.findMany({
    where: { currentWorkOrderId: workOrderId, resource: { category: "EQUIPO_HERRAMIENTA", unit: { code: { not: "%MO" } } } },
    orderBy: { resource: { code: "asc" } },
    select: { brand: true, model: true, serialNumber: true, capacity: true, resource: { select: { id: true, code: true, name: true, unit: { select: { code: true } } } } },
  });
  return rows.map((e) => ({
    resourceId: e.resource.id,
    code: e.resource.code,
    name: e.resource.name,
    unit: e.resource.unit.code,
    detail: [e.brand, e.model, e.serialNumber ? `S/N ${e.serialNumber}` : null, e.capacity].filter(Boolean).join(" · ") || null,
  }));
}

export interface IssuedMaterial {
  resourceId: string;
  code: string;
  name: string;
  unit: string;
  /** Despachado neto a la OT (salidas − devoluciones) */
  issued: number;
  /** Costo neto cargado a la OT por ese despacho (kardex, costo promedio) */
  issuedCost: number;
  /** Consumido en OTROS partes de la OT (cualquier estado) */
  consumedElsewhere: number;
  /** Consumido en otros partes ya APROBADOS (consumo definitivo) */
  consumedApproved: number;
  /** Vales de salida con que llegó a la OT */
  documents: string[];
}

/** Consumo declarado en los partes de la OT por material (opcionalmente sin un parte). */
export async function consumedInDailyLogs(db: Db, workOrderId: string, opts: { excludeLogId?: string | null } = {}) {
  const rows = await db.dailyLogMaterial.findMany({
    where: { dailyLog: { workOrderId, ...(opts.excludeLogId ? { id: { not: opts.excludeLogId } } : {}) } },
    select: { resourceId: true, quantity: true, dailyLog: { select: { status: true } } },
  });
  const out = new Map<string, { all: number; approved: number }>();
  for (const r of rows) {
    const cur = out.get(r.resourceId) ?? { all: 0, approved: 0 };
    const q = r.quantity.toNumber();
    cur.all = round6(cur.all + q);
    if (r.dailyLog.status === "APROBADO") cur.approved = round6(cur.approved + q);
    out.set(r.resourceId, cur);
  }
  return out;
}

/**
 * Materiales despachados a la OT con su saldo sin consumir. `excludeLogId`: el
 * parte que se edita (su propio consumo no descuenta). `include`: materiales que
 * deben figurar aunque no se hayan despachado (filas de partes antiguos).
 */
export async function issuedMaterials(db: Db, workOrderId: string, opts: { excludeLogId?: string | null; include?: string[] } = {}): Promise<Map<string, IssuedMaterial>> {
  const [delivered, consumed, vouchers] = await Promise.all([
    deliveredToWorkOrder(db, workOrderId),
    consumedInDailyLogs(db, workOrderId, { excludeLogId: opts.excludeLogId }),
    db.inventoryMovement.findMany({
      where: { workOrderId, type: "SALIDA_CAMPO", documentRef: { not: null } },
      distinct: ["resourceId", "documentRef"],
      orderBy: { movedAt: "asc" },
      select: { resourceId: true, documentRef: true },
    }),
  ]);
  const ids = [...new Set([...delivered.keys(), ...(opts.include ?? [])])];
  const resources = ids.length
    ? await db.resource.findMany({ where: { id: { in: ids }, category: "MATERIAL" }, select: { id: true, code: true, name: true, unit: { select: { code: true } } } })
    : [];
  const docs = new Map<string, string[]>();
  for (const v of vouchers) docs.set(v.resourceId, [...(docs.get(v.resourceId) ?? []), v.documentRef!]);
  const out = new Map<string, IssuedMaterial>();
  for (const r of resources.sort((a, b) => a.code.localeCompare(b.code, "es", { numeric: true }))) {
    const d = delivered.get(r.id);
    const c = consumed.get(r.id);
    out.set(r.id, {
      resourceId: r.id,
      code: r.code,
      name: r.name,
      unit: r.unit.code,
      issued: d?.quantity ?? 0,
      issuedCost: d?.cost ?? 0,
      consumedElsewhere: c?.all ?? 0,
      consumedApproved: c?.approved ?? 0,
      documents: docs.get(r.id) ?? [],
    });
  }
  return out;
}
