import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { d, roundTo, toNum } from "@/lib/engine/decimal";
import {
  applyMovement,
  available,
  averageIssueCost,
  deliveryStatus,
  InsufficientStockError,
  isInbound,
  outstanding,
  QTY_DP,
  type MovementType,
} from "@/lib/inventory/valuation";
import { BusinessError, toFailure } from "@/server/quotes/budget.service";
import { deliveredToWorkOrder, materialRequirements } from "@/server/operations/requirements";
import { consumedInDailyLogs } from "@/server/operations/daily-log-resources";
import { nextNumber } from "@/server/sequence";
import { isWorkOrderClosed } from "@/lib/operations/work-order-status";

/**
 * Almacén (MM): kardex valorizado a costo promedio y reservas por OT.
 *
 * Toda variación de stock pasa por `postMovement`, que bloquea la fila de stock
 * (FOR UPDATE) en la misma transacción que inserta el movimiento: dos despachos
 * simultáneos nunca dejan el saldo negativo (y la BD lo impide con un CHECK).
 * Las salidas solo consumen stock LIBRE: físico − reservas activas de otras OT.
 */

type Tx = Prisma.TransactionClient;
type Failure = { ok: false; error: string };

const dec = (n: number) => new Prisma.Decimal(n.toString());
const qtyFmt = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });
const q = (n: number) => qtyFmt.format(n);

/** Estados de OT que admiten despachos y devoluciones. */
export const OPEN_WORK_ORDER = ["PLANIFICADA", "LIBERADA", "EN_EJECUCION"] as const;

/** Bloquea (creándola si falta) la fila de stock de un recurso en un almacén. */
async function lockStock(tx: Tx, warehouseId: string, resourceId: string) {
  await tx.$executeRaw`
    INSERT INTO inventory_balances ("warehouseId", "resourceId", quantity, "avgCost", "updatedAt")
    VALUES (${warehouseId}, ${resourceId}, 0, 0, now())
    ON CONFLICT DO NOTHING`;
  const rows = await tx.$queryRaw<{ quantity: Prisma.Decimal; avgCost: Prisma.Decimal }[]>`
    SELECT quantity, "avgCost" FROM inventory_balances
    WHERE "warehouseId" = ${warehouseId} AND "resourceId" = ${resourceId}
    FOR UPDATE`;
  const row = rows[0]!;
  return { quantity: toNum(d(row.quantity.toString())), avgCost: toNum(d(row.avgCost.toString())) };
}

/** Reservado pendiente (reservas ACTIVAS) de un recurso en un almacén, opcionalmente sin una OT. */
export async function reservedQty(tx: Tx | typeof prisma, warehouseId: string, resourceId: string, exceptWorkOrderId?: string | null) {
  const rows = await tx.reservation.findMany({
    where: { warehouseId, resourceId, status: "ACTIVA", ...(exceptWorkOrderId ? { workOrderId: { not: exceptWorkOrderId } } : {}) },
    select: { quantity: true, issuedQty: true },
  });
  return rows.reduce((s, r) => s + outstanding(r.quantity.toString(), r.issuedQty.toString()), 0);
}

async function names(tx: Tx, warehouseId: string, resourceId: string) {
  const [w, r] = await Promise.all([
    tx.warehouse.findUnique({ where: { id: warehouseId }, select: { code: true, isActive: true } }),
    tx.resource.findUnique({ where: { id: resourceId }, select: { code: true, name: true, category: true, unit: { select: { code: true } } } }),
  ]);
  if (!w) throw new BusinessError("Almacén inexistente.");
  if (!w.isActive) throw new BusinessError(`El almacén ${w.code} está inactivo.`);
  if (!r) throw new BusinessError("Recurso inexistente.");
  return { warehouse: w.code, resource: `${r.code} ${r.name}`, unit: r.unit.code, category: r.category };
}

export interface MovementInput {
  warehouseId: string;
  resourceId: string;
  type: MovementType;
  quantity: number;
  /** Obligatorio en ingresos; en salidas se usa el costo promedio */
  unitCost?: number | null;
  workOrderId?: string | null;
  wbsItemId?: string | null;
  purchaseOrderLineId?: string | null;
  transferGroupId?: string | null;
  documentRef?: string | null;
  notes?: string | null;
  /**
   * Salidas: reservas que esta salida puede consumir. `undefined` = solo stock
   * libre (respeta todas las reservas); id de OT = puede usar lo reservado para ella.
   */
  reservedFor?: string | null;
}

/** Registra un movimiento del kardex y actualiza el saldo (dentro de la transacción del llamador). */
export async function postMovement(tx: Tx, userId: string, mv: MovementInput) {
  const info = await names(tx, mv.warehouseId, mv.resourceId);
  if (info.category !== "MATERIAL") throw new BusinessError(`${info.resource} no es un material: no lleva stock.`);
  const stock = await lockStock(tx, mv.warehouseId, mv.resourceId);

  if (!isInbound(mv.type)) {
    const reserved = await reservedQty(tx, mv.warehouseId, mv.resourceId, mv.reservedFor ?? null);
    const free = available(stock.quantity, reserved);
    if (d(mv.quantity).greaterThan(free)) {
      throw new BusinessError(
        `Stock libre insuficiente de ${info.resource} en ${info.warehouse}: libre ${q(free)} ${info.unit} ` +
          `(físico ${q(stock.quantity)}, reservado para otras OT ${q(reserved)}); se pide ${q(mv.quantity)}.`,
      );
    }
  }

  let res;
  try {
    res = applyMovement(stock, mv);
  } catch (e) {
    if (e instanceof InsufficientStockError) {
      throw new BusinessError(`Stock insuficiente de ${info.resource} en ${info.warehouse}: hay ${q(e.available)} ${info.unit}, se pide ${q(e.requested)}.`);
    }
    if (e instanceof RangeError) throw new BusinessError(e.message);
    throw e;
  }

  const movement = await tx.inventoryMovement.create({
    data: {
      warehouseId: mv.warehouseId,
      resourceId: mv.resourceId,
      type: mv.type,
      quantity: dec(toNum(roundTo(d(mv.quantity), QTY_DP))),
      unitCost: dec(res.unitCost),
      totalCost: dec(res.totalCost),
      balanceQty: dec(res.quantity),
      balanceAvgCost: dec(res.avgCost),
      workOrderId: mv.workOrderId ?? null,
      wbsItemId: mv.wbsItemId ?? null,
      purchaseOrderLineId: mv.purchaseOrderLineId ?? null,
      transferGroupId: mv.transferGroupId ?? null,
      documentRef: mv.documentRef ?? null,
      notes: mv.notes?.trim() || null,
      createdById: userId,
    },
  });
  await tx.stockItem.update({
    where: { warehouseId_resourceId: { warehouseId: mv.warehouseId, resourceId: mv.resourceId } },
    data: { quantity: dec(res.quantity), avgCost: dec(res.avgCost) },
  });
  return { movement, ...res };
}

// -----------------------------------------------------------------------------
//  Reservas
// -----------------------------------------------------------------------------

/**
 * Reserva hasta `quantity` del stock libre de un almacén para una OT (suma a la
 * reserva activa si ya existe). Devuelve lo efectivamente reservado.
 */
export async function reserveForWorkOrder(tx: Tx, userId: string, workOrderId: string, warehouseId: string, resourceId: string, quantity: number) {
  if (!(quantity > 0)) return 0;
  const stock = await lockStock(tx, warehouseId, resourceId);
  const free = available(stock.quantity, await reservedQty(tx, warehouseId, resourceId));
  const take = Math.min(free, toNum(roundTo(d(quantity), QTY_DP)));
  if (!(take > 0)) return 0;

  const key = { workOrderId_warehouseId_resourceId: { workOrderId, warehouseId, resourceId } };
  const existing = await tx.reservation.findUnique({ where: key });
  if (!existing) {
    await tx.reservation.create({ data: { workOrderId, warehouseId, resourceId, quantity: dec(take), createdById: userId } });
  } else if (existing.status === "ACTIVA") {
    await tx.reservation.update({ where: key, data: { quantity: { increment: dec(take) } } });
  } else {
    // Atendida o liberada: se reabre con lo nuevo por entregar
    await tx.reservation.update({ where: key, data: { quantity: { set: dec(toNum(d(existing.issuedQty.toString()).plus(take))) }, status: "ACTIVA" } });
  }
  return take;
}

/** Descuenta un despacho de la reserva de la OT en ese almacén (si la hay). */
async function consumeReservation(tx: Tx, workOrderId: string, warehouseId: string, resourceId: string, quantity: number) {
  const key = { workOrderId_warehouseId_resourceId: { workOrderId, warehouseId, resourceId } };
  const r = await tx.reservation.findUnique({ where: key });
  if (!r || r.status !== "ACTIVA") return;
  const open = outstanding(r.quantity.toString(), r.issuedQty.toString());
  const take = Math.min(open, quantity);
  if (!(take > 0)) return;
  const issued = d(r.issuedQty.toString()).plus(take);
  await tx.reservation.update({
    where: key,
    data: { issuedQty: dec(toNum(issued)), status: issued.greaterThanOrEqualTo(d(r.quantity.toString())) ? "ATENDIDA" : "ACTIVA" },
  });
}

/** Libera las reservas activas de una OT (cierre o anulación): lo pendiente vuelve al stock libre. */
export async function releaseReservations(tx: Tx, workOrderId: string) {
  const { count } = await tx.reservation.updateMany({ where: { workOrderId, status: "ACTIVA" }, data: { status: "LIBERADA" } });
  return count;
}

// -----------------------------------------------------------------------------
//  Despacho a obra contra el requerimiento de la cotización (Req. Mat)
// -----------------------------------------------------------------------------

export interface DispatchInput {
  workOrderId: string;
  warehouseId: string;
  lines: { resourceId: string; quantity: number; wbsItemId?: string | null }[];
  documentRef?: string | null;
  notes?: string | null;
}

async function lockWorkOrder(tx: Tx, workOrderId: string) {
  await tx.$queryRaw`SELECT id FROM work_orders WHERE id = ${workOrderId} FOR UPDATE`;
  const wo = await tx.workOrder.findUnique({ where: { id: workOrderId }, select: { id: true, number: true, status: true, quoteId: true } });
  if (!wo) throw new BusinessError("Orden de trabajo inexistente.");
  return wo;
}

/**
 * Salida de materiales a una OT (vale de salida o parte diario aprobado), dentro
 * de la transacción del llamador y con la OT ya bloqueada. Cada línea no puede
 * superar el saldo pendiente de entrega (requerido − entregado neto) y consume
 * primero la reserva de la OT.
 */
export async function issueMaterialsTx(
  tx: Tx,
  userId: string,
  wo: { id: string; number: string; quoteId: string | null },
  lines: { resourceId: string; quantity: number; warehouseId: string; wbsItemId?: string | null }[],
  documentRef: string,
  notes: string | null,
) {
  if (!wo.quoteId) throw new BusinessError(`La ${wo.number} no tiene cotización: no hay requerimiento contra el cual despachar.`);
  const [req, delivered, tasks] = await Promise.all([
    materialRequirements(tx, wo.quoteId),
    deliveredToWorkOrder(tx, wo.id),
    tx.workOrderTask.findMany({ where: { workOrderId: wo.id }, select: { wbsItemId: true } }),
  ]);
  const taskIds = new Set(tasks.map((t) => t.wbsItemId));
  const out: { movementId: string; totalCost: number }[] = [];
  const issuedNow = new Map<string, number>();

  for (const line of lines) {
    const r = req.get(line.resourceId);
    const info = await names(tx, line.warehouseId, line.resourceId);
    if (!r) throw new BusinessError(`${info.resource} no está en el requerimiento de materiales de la ${wo.number}.`);
    const already = toNum(d(delivered.get(line.resourceId)?.quantity ?? 0).plus(issuedNow.get(line.resourceId) ?? 0));
    const { pending } = deliveryStatus(r.required, already);
    if (d(line.quantity).greaterThan(pending)) {
      throw new BusinessError(`${info.resource}: se pide ${q(line.quantity)} ${info.unit} y el saldo pendiente de entrega es ${q(pending)}.`);
    }
    if (line.wbsItemId && !taskIds.has(line.wbsItemId)) throw new BusinessError(`La partida indicada para ${info.resource} no pertenece a la ${wo.number}.`);
    // Si el material sale para una sola partida, se le imputa automáticamente
    const wbsItemId = line.wbsItemId ?? (r.sources.length === 1 ? r.sources[0]!.wbsItemId : null);

    const res = await postMovement(tx, userId, {
      warehouseId: line.warehouseId,
      resourceId: line.resourceId,
      type: "SALIDA_CAMPO",
      quantity: line.quantity,
      workOrderId: wo.id,
      wbsItemId,
      documentRef,
      notes,
      reservedFor: wo.id,
    });
    await consumeReservation(tx, wo.id, line.warehouseId, line.resourceId, line.quantity);
    issuedNow.set(line.resourceId, (issuedNow.get(line.resourceId) ?? 0) + line.quantity);
    out.push({ movementId: res.movement.id, totalCost: res.totalCost });
  }
  return out;
}

/** Vale de salida a obra (Almacén → Despachos). */
export async function dispatchToWorkOrder(user: CurrentUser, input: DispatchInput): Promise<{ ok: true; documentRef: string; lines: number; total: number } | Failure> {
  try {
    return await prisma.$transaction(async (tx) => {
      const wo = await lockWorkOrder(tx, input.workOrderId);
      if (!OPEN_WORK_ORDER.includes(wo.status as (typeof OPEN_WORK_ORDER)[number])) {
        throw new BusinessError(`La ${wo.number} está ${wo.status.toLowerCase()}: no admite despachos.`);
      }
      const lines = input.lines.filter((l) => l.quantity > 0);
      if (lines.length === 0) throw new BusinessError("Indique al menos una cantidad a despachar.");
      if (new Set(lines.map((l) => l.resourceId)).size !== lines.length) throw new BusinessError("Hay materiales repetidos en el vale.");

      const documentRef = input.documentRef?.trim() || (await nextNumber(tx, "VS"));
      const issued = await issueMaterialsTx(tx, user.id, wo, lines.map((l) => ({ ...l, warehouseId: input.warehouseId })), documentRef, input.notes ?? null);
      const total = issued.reduce((s, x) => s + x.totalCost, 0);

      await tx.auditLog.create({
        data: { userId: user.id, action: "CREATE", entity: "InventoryMovement", entityId: wo.id, after: { kind: "DESPACHO", documentRef, workOrder: wo.number, lines: lines.length, total } },
      });
      return { ok: true as const, documentRef, lines: lines.length, total: toNum(roundTo(d(total), 2)) };
    });
  } catch (e) {
    return toFailure(e);
  }
}

/** Devolución de obra: reingresa al costo promedio con que se cargó a la OT. */
export async function returnFromWorkOrder(user: CurrentUser, input: DispatchInput): Promise<{ ok: true; documentRef: string; lines: number } | Failure> {
  try {
    return await prisma.$transaction(async (tx) => {
      const wo = await lockWorkOrder(tx, input.workOrderId);
      if (isWorkOrderClosed(wo.status)) throw new BusinessError(`La ${wo.number} está cerrada: no admite devoluciones.`);
      const lines = input.lines.filter((l) => l.quantity > 0);
      if (lines.length === 0) throw new BusinessError("Indique al menos una cantidad a devolver.");
      const delivered = await deliveredToWorkOrder(tx, wo.id);
      // Lo declarado como consumido en partes diarios ya no está en obra: no se devuelve
      const consumed = await consumedInDailyLogs(tx, wo.id);
      const documentRef = input.documentRef?.trim() || (await nextNumber(tx, "DV"));

      for (const line of lines) {
        const info = await names(tx, input.warehouseId, line.resourceId);
        const got = delivered.get(line.resourceId);
        if (!got || d(line.quantity).greaterThan(got.quantity)) {
          throw new BusinessError(`${info.resource}: se devuelve ${q(line.quantity)} ${info.unit} pero a la ${wo.number} se entregaron ${q(got?.quantity ?? 0)}.`);
        }
        const used = consumed.get(line.resourceId)?.all ?? 0;
        const returnable = Math.max(0, toNum(d(got.quantity).minus(used)));
        if (used > 0 && d(line.quantity).greaterThan(returnable)) {
          throw new BusinessError(
            `${info.resource}: se devuelve ${q(line.quantity)} ${info.unit}, pero de lo entregado a la ${wo.number} (${q(got.quantity)}) ya figuran ${q(used)} como consumidos en partes diarios; ` +
              `se pueden devolver hasta ${q(returnable)}. Corrija los partes si ese consumo no fue real.`,
          );
        }
        // Se acredita a la partida que recibió el material (si salió a una sola)
        let wbsItemId = line.wbsItemId ?? null;
        if (!wbsItemId) {
          const targets = await tx.inventoryMovement.findMany({
            where: { workOrderId: wo.id, resourceId: line.resourceId, type: "SALIDA_CAMPO" },
            distinct: ["wbsItemId"],
            select: { wbsItemId: true },
          });
          if (targets.length === 1) wbsItemId = targets[0]!.wbsItemId;
        }
        await postMovement(tx, user.id, {
          warehouseId: input.warehouseId,
          resourceId: line.resourceId,
          type: "DEVOLUCION_CAMPO",
          quantity: line.quantity,
          unitCost: averageIssueCost(got.quantity, got.cost),
          workOrderId: wo.id,
          wbsItemId,
          documentRef,
          notes: input.notes,
        });
      }
      await tx.auditLog.create({
        data: { userId: user.id, action: "CREATE", entity: "InventoryMovement", entityId: wo.id, after: { kind: "DEVOLUCION", documentRef, workOrder: wo.number, lines: lines.length } },
      });
      return { ok: true as const, documentRef, lines: lines.length };
    });
  } catch (e) {
    return toFailure(e);
  }
}

// -----------------------------------------------------------------------------
//  Transferencias, ajustes y almacenes
// -----------------------------------------------------------------------------

export async function transferStock(
  user: CurrentUser,
  input: { fromWarehouseId: string; toWarehouseId: string; lines: { resourceId: string; quantity: number }[]; documentRef?: string | null; notes?: string | null },
): Promise<{ ok: true; documentRef: string; lines: number } | Failure> {
  try {
    if (input.fromWarehouseId === input.toWarehouseId) throw new BusinessError("El almacén de origen y el de destino deben ser distintos.");
    const lines = input.lines.filter((l) => l.quantity > 0);
    if (lines.length === 0) throw new BusinessError("Indique al menos una cantidad a transferir.");
    return await prisma.$transaction(async (tx) => {
      const documentRef = input.documentRef?.trim() || (await nextNumber(tx, "TR"));
      for (const line of lines) {
        const transferGroupId = randomUUID();
        const out = await postMovement(tx, user.id, { ...line, warehouseId: input.fromWarehouseId, type: "TRANSFERENCIA_SALIDA", transferGroupId, documentRef, notes: input.notes });
        await postMovement(tx, user.id, {
          ...line,
          warehouseId: input.toWarehouseId,
          type: "TRANSFERENCIA_INGRESO",
          unitCost: out.unitCost,
          transferGroupId,
          documentRef,
          notes: input.notes,
        });
      }
      await tx.auditLog.create({
        data: { userId: user.id, action: "CREATE", entity: "InventoryMovement", entityId: documentRef, after: { kind: "TRANSFERENCIA", from: input.fromWarehouseId, to: input.toWarehouseId, lines: lines.length } },
      });
      return { ok: true as const, documentRef, lines: lines.length };
    });
  } catch (e) {
    return toFailure(e);
  }
}

/**
 * Ajuste de inventario (conteo físico, merma, hallazgo). El positivo entra al
 * costo indicado o, si no se indica, al costo promedio vigente (o al de lista).
 */
export async function adjustStock(
  user: CurrentUser,
  input: { warehouseId: string; resourceId: string; direction: "POSITIVO" | "NEGATIVO"; quantity: number; unitCost?: number | null; reason: string },
): Promise<{ ok: true; documentRef: string } | Failure> {
  try {
    if (!input.reason.trim()) throw new BusinessError("Indique el motivo del ajuste.");
    return await prisma.$transaction(async (tx) => {
      const documentRef = await nextNumber(tx, "AJ");
      let unitCost = input.unitCost ?? null;
      if (input.direction === "POSITIVO" && unitCost == null) {
        const [stock, resource] = await Promise.all([
          tx.stockItem.findUnique({ where: { warehouseId_resourceId: { warehouseId: input.warehouseId, resourceId: input.resourceId } }, select: { avgCost: true, quantity: true } }),
          tx.resource.findUnique({ where: { id: input.resourceId }, select: { baseCost: true } }),
        ]);
        unitCost = stock && stock.avgCost.gt(0) ? stock.avgCost.toNumber() : (resource?.baseCost.toNumber() ?? 0);
      }
      const res = await postMovement(tx, user.id, {
        warehouseId: input.warehouseId,
        resourceId: input.resourceId,
        type: input.direction === "POSITIVO" ? "AJUSTE_POSITIVO" : "AJUSTE_NEGATIVO",
        quantity: input.quantity,
        unitCost,
        documentRef,
        notes: input.reason,
      });
      await tx.auditLog.create({
        data: { userId: user.id, action: "CREATE", entity: "InventoryMovement", entityId: res.movement.id, after: { kind: "AJUSTE", documentRef, direction: input.direction, quantity: input.quantity, reason: input.reason.trim() } },
      });
      return { ok: true as const, documentRef };
    });
  } catch (e) {
    return toFailure(e);
  }
}

export async function createWarehouse(
  user: CurrentUser,
  input: { code: string; name: string; type: "CENTRAL" | "OBRA"; address?: string | null },
): Promise<{ ok: true; id: string } | Failure> {
  try {
    const code = input.code.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(code)) throw new BusinessError("Código de almacén inválido (letras, números y guiones; 2 a 20 caracteres).");
    if (!input.name.trim()) throw new BusinessError("Indique el nombre del almacén.");
    return await prisma.$transaction(async (tx) => {
      if (await tx.warehouse.findUnique({ where: { code } })) throw new BusinessError(`Ya existe el almacén ${code}.`);
      const w = await tx.warehouse.create({ data: { code, name: input.name.trim(), type: input.type, address: input.address?.trim() || null } });
      await tx.auditLog.create({ data: { userId: user.id, action: "CREATE", entity: "Warehouse", entityId: w.id, after: { code, name: w.name, type: w.type } } });
      return { ok: true as const, id: w.id };
    });
  } catch (e) {
    return toFailure(e);
  }
}
