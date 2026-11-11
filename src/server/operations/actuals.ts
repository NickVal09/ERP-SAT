import "server-only";
import type { Prisma } from "@prisma/client";
import type { prisma } from "@/server/db";
import { d, roundTo, toNum } from "@/lib/engine/decimal";
import { addTo, type TaskActuals } from "@/lib/operations/progress";

// Real de una OT a partir de sus fuentes (sin sesión; lo usan servicios, el panel y scripts):
//   avance y HH   ← partes diarios registrados o aprobados
//   costo MO/Eq.  ← partes diarios (costo calculado al registrar)
//   materiales    ← kardex: salidas a obra − devoluciones (costo promedio)
//   servicios     ← OC de la OT con conformidad (subcontratos y alquileres), sin partida

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Partes que cuentan para el avance, las HH y el costo: solo los APROBADOS.
 * El supervisor envía el parte; la aprobación (residente o gerente técnico) lo
 * formaliza: mueve la Curva S, genera la salida de materiales y el tareo.
 */
export const COUNTED_LOGS = ["APROBADO"] as const;

const limaDay = (dt: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(dt);

/**
 * Costo real con fecha (para la Curva S): MO y equipos a la fecha del parte
 * aprobado, materiales a la fecha del movimiento del kardex y servicios a la
 * fecha de su última conformidad (fecha de actualización de la OC).
 */
export async function workOrderCostTimeline(db: Db, workOrderId: string) {
  const logWhere = { dailyLog: { workOrderId, status: { in: [...COUNTED_LOGS] } } };
  const [labor, equipment, movements, serviceLines, progress] = await Promise.all([
    db.dailyLogLabor.findMany({ where: logWhere, select: { cacheCost: true, dailyLog: { select: { logDate: true } } } }),
    db.dailyLogEquipment.findMany({ where: logWhere, select: { cacheCost: true, dailyLog: { select: { logDate: true } } } }),
    db.inventoryMovement.findMany({ where: { workOrderId, type: { in: ["SALIDA_CAMPO", "DEVOLUCION_CAMPO"] } }, select: { type: true, totalCost: true, movedAt: true } }),
    db.purchaseOrderLine.findMany({
      where: { purchaseOrder: { workOrderId, status: { not: "ANULADA" } }, resource: { category: { not: "MATERIAL" } }, receivedQty: { gt: 0 } },
      select: { receivedQty: true, unitPrice: true, purchaseOrder: { select: { currency: true, exchangeRate: true, updatedAt: true } } },
    }),
    db.dailyLogProgress.findMany({ where: logWhere, select: { wbsItemId: true, executedQty: true, dailyLog: { select: { logDate: true } } } }),
  ]);
  const iso = (dt: Date) => dt.toISOString().slice(0, 10);
  const costs: { date: string; amount: number }[] = [];
  for (const x of [...labor, ...equipment]) costs.push({ date: iso(x.dailyLog.logDate), amount: x.cacheCost.toNumber() });
  for (const m of movements) costs.push({ date: limaDay(m.movedAt), amount: (m.type === "SALIDA_CAMPO" ? 1 : -1) * m.totalCost.toNumber() });
  for (const s of serviceLines) {
    const rate = s.purchaseOrder.currency === "USD" ? (s.purchaseOrder.exchangeRate?.toNumber() ?? 0) : 1;
    costs.push({ date: limaDay(s.purchaseOrder.updatedAt), amount: toNum(roundTo(d(s.receivedQty.toString()).mul(s.unitPrice.toString()).mul(rate), 2)) });
  }
  return {
    costs,
    progress: progress.map((p) => ({ taskId: p.wbsItemId, date: iso(p.dailyLog.logDate), qty: p.executedQty.toNumber() })),
  };
}

export interface CostBreakdown {
  labor: number;
  equipment: number;
  materials: number;
  services: number;
}

export async function workOrderActuals(db: Db, workOrderId: string) {
  const logWhere = { dailyLog: { workOrderId, status: { in: [...COUNTED_LOGS] } } };
  const [progress, labor, equipment, movements, serviceLines] = await Promise.all([
    db.dailyLogProgress.findMany({ where: logWhere, select: { wbsItemId: true, executedQty: true } }),
    db.dailyLogLabor.findMany({
      where: logWhere,
      select: { wbsItemId: true, headcount: true, normalHours: true, overtime25Hours: true, overtime35Hours: true, cacheCost: true },
    }),
    db.dailyLogEquipment.findMany({ where: logWhere, select: { wbsItemId: true, cacheCost: true } }),
    db.inventoryMovement.findMany({
      where: { workOrderId, type: { in: ["SALIDA_CAMPO", "DEVOLUCION_CAMPO"] } },
      select: { wbsItemId: true, type: true, totalCost: true },
    }),
    db.purchaseOrderLine.findMany({
      where: { purchaseOrder: { workOrderId, status: { not: "ANULADA" } }, resource: { category: { not: "MATERIAL" } }, receivedQty: { gt: 0 } },
      select: { receivedQty: true, unitPrice: true, purchaseOrder: { select: { currency: true, exchangeRate: true } } },
    }),
  ]);

  const byTask = new Map<string, TaskActuals>();
  const UNASSIGNED = "__none__";
  const breakdown: CostBreakdown = { labor: 0, equipment: 0, materials: 0, services: 0 };
  const add = (key: string | null, field: keyof TaskActuals, value: Prisma.Decimal | number | string) => addTo(byTask, key ?? UNASSIGNED, field, value.toString());

  for (const p of progress) add(p.wbsItemId, "executedQty", p.executedQty);
  for (const l of labor) {
    const hours = d(l.normalHours.toString()).plus(l.overtime25Hours.toString()).plus(l.overtime35Hours.toString()).mul(l.headcount);
    add(l.wbsItemId, "actualHours", toNum(hours));
    add(l.wbsItemId, "actualCost", l.cacheCost);
    breakdown.labor += l.cacheCost.toNumber();
  }
  for (const e of equipment) {
    add(e.wbsItemId, "actualCost", e.cacheCost);
    breakdown.equipment += e.cacheCost.toNumber();
  }
  for (const m of movements) {
    const signed = m.type === "SALIDA_CAMPO" ? m.totalCost.toNumber() : -m.totalCost.toNumber();
    add(m.wbsItemId, "actualCost", signed);
    breakdown.materials += signed;
  }
  for (const s of serviceLines) {
    const rate = s.purchaseOrder.currency === "USD" ? (s.purchaseOrder.exchangeRate?.toNumber() ?? 0) : 1;
    const cost = toNum(roundTo(d(s.receivedQty.toString()).mul(s.unitPrice.toString()).mul(rate), 2));
    add(null, "actualCost", cost);
    breakdown.services += cost;
  }

  const unassigned = byTask.get(UNASSIGNED) ?? {};
  byTask.delete(UNASSIGNED);
  const round = (n: number) => toNum(roundTo(d(n), 2));
  return {
    byTask,
    unassigned: { cost: Number(unassigned.actualCost ?? 0), hours: Number(unassigned.actualHours ?? 0) },
    breakdown: { labor: round(breakdown.labor), equipment: round(breakdown.equipment), materials: round(breakdown.materials), services: round(breakdown.services) },
  };
}

/** Recalcula los caches de avance/HH/costo de las tareas (misma transacción que el cambio). */
export async function refreshTaskCaches(tx: Prisma.TransactionClient, workOrderId: string) {
  const { byTask } = await workOrderActuals(tx, workOrderId);
  const tasks = await tx.workOrderTask.findMany({ where: { workOrderId }, select: { id: true, wbsItemId: true } });
  for (const t of tasks) {
    const a = byTask.get(t.wbsItemId) ?? {};
    await tx.workOrderTask.update({
      where: { id: t.id },
      data: {
        cacheExecutedQty: String(a.executedQty ?? 0),
        cacheActualHours: String(toNum(roundTo(d(a.actualHours ?? 0), 4))),
        cacheActualCost: String(toNum(roundTo(d(a.actualCost ?? 0), 4))),
      },
    });
  }
}
