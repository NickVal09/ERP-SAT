import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import { EQUIPMENT_STATUSES, type EquipmentStatusCode } from "@/lib/inventory/equipment";

export interface EquipmentRow {
  resourceId: string;
  code: string;
  name: string;
  unit: string;
  isActive: boolean;
  ownership: string;
  brand: string | null;
  model: string | null;
  capacity: string | null;
  serialNumber: string | null;
  hourMeter: number | null;
  status: EquipmentStatusCode;
  /** Tarifa horaria que entra al APU (S/ por hm, o % de MO en herramientas) */
  rate: number;
  imageUrl: string | null;
  plateImageUrl: string | null;
}

const select = {
  id: true, code: true, name: true, isActive: true, unitPrice: true, unit: { select: { code: true } },
  equipment: {
    select: {
      ownership: true, brand: true, model: true, capacity: true, serialNumber: true, hourMeter: true, status: true, imageUrl: true, plateImageUrl: true,
    },
  },
} satisfies Prisma.ResourceSelect;

type Loaded = Prisma.ResourceGetPayload<{ select: typeof select }>;

function toRow(r: Loaded): EquipmentRow {
  const e = r.equipment!;
  return {
    resourceId: r.id,
    code: r.code,
    name: r.name,
    unit: r.unit.code,
    isActive: r.isActive,
    ownership: e.ownership,
    brand: e.brand,
    model: e.model,
    capacity: e.capacity,
    serialNumber: e.serialNumber,
    hourMeter: e.hourMeter == null ? null : e.hourMeter.toNumber(),
    status: e.status,
    rate: r.unitPrice.toNumber(),
    imageUrl: e.imageUrl,
    plateImageUrl: e.plateImageUrl,
  };
}

export interface EquipmentFilters {
  q?: string;
  status?: string;
  ownership?: string;
}

/** Catálogo de equipos y herramientas con su ficha de almacén. */
export async function listEquipment(filters: EquipmentFilters) {
  const status = EQUIPMENT_STATUSES.find((s) => s === filters.status);
  const ownership = ["PROPIO", "ALQUILADO", "HERRAMIENTA_MENOR"].find((o) => o === filters.ownership) as "PROPIO" | "ALQUILADO" | "HERRAMIENTA_MENOR" | undefined;
  const q = filters.q?.trim();
  const rows = await prisma.resource.findMany({
    where: {
      category: "EQUIPO_HERRAMIENTA",
      equipment: { is: { ...(status ? { status } : {}), ...(ownership ? { ownership } : {}) } },
      ...(q
        ? {
            OR: [
              { code: { contains: q, mode: "insensitive" } },
              { name: { contains: q, mode: "insensitive" } },
              { equipment: { is: { serialNumber: { contains: q, mode: "insensitive" } } } },
              { equipment: { is: { brand: { contains: q, mode: "insensitive" } } } },
            ],
          }
        : {}),
    },
    orderBy: { code: "asc" },
    select,
  });
  const all = await prisma.equipment.groupBy({ by: ["status"], _count: { _all: true }, where: { resource: { category: "EQUIPO_HERRAMIENTA" } } });
  const counts = Object.fromEntries(EQUIPMENT_STATUSES.map((s) => [s, all.find((a) => a.status === s)?._count._all ?? 0])) as Record<EquipmentStatusCode, number>;
  return { rows: rows.map(toRow), counts };
}

export async function getEquipment(resourceId: string): Promise<EquipmentRow | null> {
  const r = await prisma.resource.findFirst({ where: { id: resourceId, category: "EQUIPO_HERRAMIENTA", equipment: { isNot: null } }, select });
  return r ? toRow(r) : null;
}

/** Despacho a obra e inspecciones pre-uso del equipo (cinta de color del mes). */
export async function equipmentSafety(resourceId: string, period: string) {
  const [eq, inspections, workOrders] = await Promise.all([
    prisma.equipment.findUnique({ where: { resourceId }, select: { status: true, location: true, currentWorkOrder: { select: { id: true, number: true, title: true } } } }),
    prisma.toolInspection.findMany({
      where: { resourceId },
      orderBy: [{ inspectedOn: "desc" }, { createdAt: "desc" }],
      take: 12,
      select: { id: true, inspectedOn: true, period: true, color: true, result: true, notes: true, inspector: { select: { name: true } } },
    }),
    prisma.workOrder.findMany({ where: { status: { in: ["PLANIFICADA", "LIBERADA", "EN_EJECUCION"] } }, orderBy: { number: "desc" }, select: { id: true, number: true, title: true } }),
  ]);
  if (!eq) return null;
  const current = inspections.find((i) => i.period === period) ?? null;
  return {
    status: eq.status,
    location: eq.location,
    workOrder: eq.currentWorkOrder,
    current: current ? { result: current.result, color: current.color, date: current.inspectedOn.toISOString().slice(0, 10) } : null,
    inspections: inspections.map((i) => ({ id: i.id, date: i.inspectedOn.toISOString().slice(0, 10), period: i.period, color: i.color, result: i.result, notes: i.notes, inspector: i.inspector.name })),
    workOrders,
  };
}
