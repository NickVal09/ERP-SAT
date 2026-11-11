import "server-only";
import type { Prisma } from "@prisma/client";
import type { prisma } from "@/server/db";
import { calculateQuote, explodeResources, planSupply, policyForMethod, type QuoteStatus, type StockPosition } from "@/lib/engine/apu-engine";
import { outstanding } from "@/lib/inventory/valuation";
import { deliveredToWorkOrder } from "@/server/operations/requirements";
import { loadCalcInput } from "@/server/quotes/budget.queries";

type Db = Prisma.TransactionClient | typeof prisma;

/** Estados en los que la explosión puede convertirse en SolPed. */
export const REQUISITION_STATUSES: readonly QuoteStatus[] = ["ADJUDICADA", "EN_EJECUCION"];
/** SolPeds que ya no cuentan como pedido del proyecto. */
const VOID_REQUISITION = "ANULADA" as const;

const sum = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);

/**
 * Explosión de insumos de una revisión + cruce con almacén y pedidos:
 *   requerido (SUMIF de los APU) − disponible para el proyecto − OC en tránsito
 *   de otros pedidos − lo ya pedido en SolPeds de esta revisión = pendiente por pedir,
 * donde disponible = stock físico − reservas de OTRAS OT + lo ya entregado a su OT.
 * Lo usan la página de insumos y la generación de SolPed (recalculado en servidor).
 */
export async function computeSupplyPlan(db: Db, quoteId: string) {
  const input = await loadCalcInput(db, quoteId);
  const calc = calculateQuote(input);
  const ex = explodeResources(input.wbs, { quoteDailyHours: input.dailyHours, policy: policyForMethod(input.method) });
  const ids = ex.lines.map((l) => l.resourceId);

  const [resources, stock] = await Promise.all([
    db.resource.findMany({
      where: { id: { in: ids } },
      select: {
        id: true, code: true, name: true, baseCost: true, unit: { select: { code: true } },
        equipment: { select: { ownership: true } }, material: { select: { leadTimeDays: true } },
      },
    }),
    stockPositions(db, quoteId, ids),
  ]);
  const byId = new Map(resources.map((r) => [r.id, r]));
  const owned = new Set(resources.filter((r) => r.equipment && r.equipment.ownership !== "ALQUILADO").map((r) => r.id));
  const costPrices = new Map(resources.filter((r) => r.baseCost.gt(0)).map((r) => [r.id, r.baseCost.toNumber()] as const));

  const plan = planSupply(ex.lines, stock, { ownedEquipmentIds: owned, costPrices });
  return { input, calc, explosion: ex, plan, byId };
}

/**
 * Posición de almacén de los recursos para el proyecto de una revisión:
 * disponible = stock físico − reservas de OTRAS OT + lo ya entregado a su OT;
 * en tránsito = OC abiertas de otros pedidos; pedido = SolPeds de esta revisión.
 */
export async function stockPositions(db: Db, quoteId: string, ids: string[]): Promise<Map<string, StockPosition>> {
  const workOrder = await db.workOrder.findUnique({ where: { quoteId }, select: { id: true } });
  const [balances, othersReserved, delivered, openPoLines, requestedLines] = await Promise.all([
    db.stockItem.findMany({ where: { resourceId: { in: ids }, warehouse: { isActive: true } }, select: { resourceId: true, quantity: true } }),
    // Lo reservado para OTRAS órdenes de trabajo no está disponible para este proyecto
    db.reservation.findMany({
      where: { resourceId: { in: ids }, status: "ACTIVA", warehouse: { isActive: true }, ...(workOrder ? { workOrderId: { not: workOrder.id } } : {}) },
      select: { resourceId: true, quantity: true, issuedQty: true },
    }),
    // Lo ya entregado a la obra de este proyecto cuenta como atendido
    workOrder ? deliveredToWorkOrder(db, workOrder.id) : Promise.resolve(new Map<string, { quantity: number }>()),
    db.purchaseOrderLine.findMany({
      where: {
        resourceId: { in: ids },
        // Las OC de las SolPeds de esta revisión ya cuentan como "pedido"
        purchaseOrder: {
          status: { in: ["EMITIDA", "RECEPCION_PARCIAL"] },
          OR: [{ requisitionId: null }, { requisition: { quoteId: null } }, { requisition: { quoteId: { not: quoteId } } }],
        },
      },
      select: { resourceId: true, quantity: true, receivedQty: true },
    }),
    db.purchaseRequisitionLine.findMany({
      where: { resourceId: { in: ids }, requisition: { quoteId, status: { not: VOID_REQUISITION } } },
      select: { resourceId: true, toPurchaseQty: true },
    }),
  ]);

  const physical = new Map<string, number>();
  for (const b of balances) sum(physical, b.resourceId, b.quantity.toNumber());
  const available = new Map(physical);
  for (const r of othersReserved) sum(available, r.resourceId, -outstanding(r.quantity.toString(), r.issuedQty.toString()));
  for (const [id, v] of available) if (v < 0) available.set(id, 0);
  for (const [id, v] of delivered) sum(available, id, Math.max(0, v.quantity));
  const onOrder = new Map<string, number>();
  for (const l of openPoLines) sum(onOrder, l.resourceId, Math.max(0, l.quantity.minus(l.receivedQty).toNumber()));
  const requested = new Map<string, number>();
  for (const l of requestedLines) sum(requested, l.resourceId, l.toPurchaseQty.toNumber());

  return new Map<string, StockPosition>(
    ids.map((id) => [id, { available: available.get(id) ?? 0, physical: physical.get(id) ?? 0, onOrder: onOrder.get(id) ?? 0, requested: requested.get(id) ?? 0 }]),
  );
}

