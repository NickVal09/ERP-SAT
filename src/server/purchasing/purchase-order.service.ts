import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { d, roundTo, toNum } from "@/lib/engine/decimal";
import { deliveryStatus, outstanding, QTY_DP } from "@/lib/inventory/valuation";
import { BusinessError, toFailure } from "@/server/quotes/budget.service";
import { postMovement, reserveForWorkOrder, OPEN_WORK_ORDER } from "@/server/inventory/stock.service";
import { deliveredToWorkOrder, materialRequirements } from "@/server/operations/requirements";
import { nextNumber } from "@/server/sequence";

/**
 * Compras (MM): Orden de Compra desde una SolPed aprobada y su recepción.
 *
 *   SolPed APROBADA ──OC──► ATENDIDA_PARCIAL / ATENDIDA       (según lo ya pedido)
 *   OC EMITIDA ──recepción──► RECEPCION_PARCIAL / RECIBIDA     (verificada línea a línea)
 *
 * Recepción: los materiales ingresan al kardex (INGRESO_COMPRA) al precio de la
 * OC en soles; servicios, alquileres y subcontratos solo registran la conformidad
 * (no llevan stock) y su costo se imputa a la OT. Si la OC es de una OT abierta,
 * lo recibido se reserva para ella hasta cubrir su requerimiento.
 */

type Failure = { ok: false; error: string };
const dec = (n: number) => new Prisma.Decimal(n.toString());
const qtyFmt = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });
const q = (n: number) => qtyFmt.format(n);
const r2 = (n: number) => toNum(roundTo(d(n), 2));

export const ORDERABLE_REQUISITION = ["APROBADA", "ATENDIDA_PARCIAL"] as const;
export const RECEIVABLE_PO = ["EMITIDA", "RECEPCION_PARCIAL"] as const;

export interface CreatePurchaseOrderInput {
  requisitionId: string;
  supplierId: string;
  warehouseId: string;
  currency: "PEN" | "USD";
  exchangeRate?: number | null;
  igvRate?: number;
  paymentTerms?: string | null;
  deliveryDate?: string | null;
  notes?: string | null;
  lines: { requisitionLineId: string; quantity: number; unitPrice: number }[];
}

/** Pendiente de pedir de una línea de SolPed. */
const toOrder = (l: { toPurchaseQty: Prisma.Decimal; cacheOrderedQty: Prisma.Decimal }) =>
  Math.max(0, toNum(d(l.toPurchaseQty.toString()).minus(d(l.cacheOrderedQty.toString()))));

export async function createPurchaseOrder(user: CurrentUser, input: CreatePurchaseOrderInput): Promise<{ ok: true; id: string; number: string } | Failure> {
  try {
    if (input.currency === "USD" && !(input.exchangeRate && input.exchangeRate > 0)) throw new BusinessError("Indique el tipo de cambio de la OC en dólares.");
    const lines = input.lines.filter((l) => l.quantity > 0);
    if (lines.length === 0) throw new BusinessError("Indique al menos una cantidad a comprar.");
    if (lines.some((l) => !(l.unitPrice >= 0))) throw new BusinessError("Los precios unitarios no pueden ser negativos.");

    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_requisitions WHERE id = ${input.requisitionId} FOR UPDATE`;
      const req = await tx.purchaseRequisition.findUnique({
        where: { id: input.requisitionId },
        include: { lines: { include: { resource: { select: { code: true, name: true } } } } },
      });
      if (!req) throw new BusinessError("SolPed inexistente.");
      if (!ORDERABLE_REQUISITION.includes(req.status as (typeof ORDERABLE_REQUISITION)[number])) {
        throw new BusinessError(`La SolPed ${req.number} debe estar aprobada para emitir órdenes de compra (estado ${req.status}).`);
      }
      const supplier = await tx.supplier.findUnique({ where: { id: input.supplierId }, select: { isActive: true, businessName: true, paymentTerms: true } });
      if (!supplier?.isActive) throw new BusinessError("Proveedor inexistente o inactivo.");
      const warehouse = await tx.warehouse.findUnique({ where: { id: input.warehouseId }, select: { isActive: true } });
      if (!warehouse?.isActive) throw new BusinessError("Almacén de destino inexistente o inactivo.");

      const byId = new Map(req.lines.map((l) => [l.id, l]));
      let subtotal = 0;
      const poLines = lines.map((l) => {
        const rl = byId.get(l.requisitionLineId);
        if (!rl) throw new BusinessError("Una línea no pertenece a la SolPed.");
        const pending = toOrder(rl);
        if (d(l.quantity).greaterThan(pending)) {
          throw new BusinessError(`${rl.resource.code} ${rl.resource.name}: se piden ${q(l.quantity)} y quedan ${q(pending)} por pedir en la SolPed.`);
        }
        const lineTotal = r2(l.quantity * l.unitPrice);
        subtotal += lineTotal;
        return { rl, quantity: l.quantity, unitPrice: l.unitPrice, lineTotal };
      });
      subtotal = r2(subtotal);
      const igvRate = input.igvRate ?? 0.18;
      const tax = r2(subtotal * igvRate);

      const number = await nextNumber(tx, "OC");
      const po = await tx.purchaseOrder.create({
        data: {
          number,
          supplierId: input.supplierId,
          requisitionId: req.id,
          workOrderId: req.workOrderId,
          warehouseId: input.warehouseId,
          status: "EMITIDA",
          currency: input.currency,
          exchangeRate: input.currency === "USD" ? dec(input.exchangeRate!) : null,
          deliveryDate: input.deliveryDate ? new Date(`${input.deliveryDate}T00:00:00Z`) : null,
          paymentTerms: input.paymentTerms?.trim() || supplier.paymentTerms,
          subtotal: dec(subtotal),
          tax: dec(tax),
          total: dec(r2(subtotal + tax)),
          notes: input.notes?.trim() || null,
          createdById: user.id,
          lines: {
            create: poLines.map((l) => ({
              resourceId: l.rl.resourceId,
              requisitionLineId: l.rl.id,
              quantity: dec(l.quantity),
              unitPrice: dec(l.unitPrice),
              lineTotal: dec(l.lineTotal),
            })),
          },
        },
      });

      for (const l of poLines) {
        await tx.purchaseRequisitionLine.update({ where: { id: l.rl.id }, data: { cacheOrderedQty: { increment: dec(l.quantity) } } });
      }
      const after = await tx.purchaseRequisitionLine.findMany({ where: { requisitionId: req.id }, select: { toPurchaseQty: true, cacheOrderedQty: true } });
      const status = after.every((l) => toOrder(l) <= 0) ? "ATENDIDA" : "ATENDIDA_PARCIAL";
      await tx.purchaseRequisition.update({ where: { id: req.id }, data: { status } });

      await tx.auditLog.create({
        data: { userId: user.id, action: "CREATE", entity: "PurchaseOrder", entityId: po.id, after: { number, requisition: req.number, supplier: supplier.businessName, total: r2(subtotal + tax), currency: input.currency } },
      });
      return { ok: true as const, id: po.id, number };
    });
  } catch (e) {
    return toFailure(e);
  }
}

export interface ReceiveInput {
  purchaseOrderId: string;
  /** Guía de remisión del proveedor (o acta de conformidad de servicio) */
  guide: string;
  notes?: string | null;
  lines: { lineId: string; quantity: number }[];
}

/** Recepción verificada contra la OC: no se recibe más de lo pendiente de cada línea. */
export async function receivePurchaseOrder(user: CurrentUser, input: ReceiveInput): Promise<{ ok: true; documentRef: string; status: string; reserved: number } | Failure> {
  try {
    if (!input.guide.trim()) throw new BusinessError("Indique la guía de remisión o el documento de conformidad.");
    const lines = input.lines.filter((l) => l.quantity > 0);
    if (lines.length === 0) throw new BusinessError("Indique al menos una cantidad recibida.");

    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${input.purchaseOrderId} FOR UPDATE`;
      const po = await tx.purchaseOrder.findUnique({
        where: { id: input.purchaseOrderId },
        include: {
          lines: { include: { resource: { select: { code: true, name: true, category: true, unit: { select: { code: true } } } } } },
          workOrder: { select: { id: true, status: true, quoteId: true } },
        },
      });
      if (!po) throw new BusinessError("Orden de compra inexistente.");
      if (!RECEIVABLE_PO.includes(po.status as (typeof RECEIVABLE_PO)[number])) throw new BusinessError(`La ${po.number} está ${po.status.toLowerCase()}: no admite recepciones.`);

      const documentRef = `${await nextNumber(tx, "NI")} · GR ${input.guide.trim()}`.slice(0, 120);
      const rate = po.currency === "USD" ? d(po.exchangeRate?.toString() ?? 0) : d(1);
      const byId = new Map(po.lines.map((l) => [l.id, l]));
      const openWo = po.workOrder && OPEN_WORK_ORDER.includes(po.workOrder.status as (typeof OPEN_WORK_ORDER)[number]) ? po.workOrder : null;
      const [req, delivered] = openWo?.quoteId
        ? await Promise.all([materialRequirements(tx, openWo.quoteId), deliveredToWorkOrder(tx, openWo.id)])
        : [null, null];
      let reserved = 0;

      for (const l of lines) {
        const pl = byId.get(l.lineId);
        if (!pl) throw new BusinessError("Una línea no pertenece a la orden de compra.");
        const pending = toNum(d(pl.quantity.toString()).minus(d(pl.receivedQty.toString())));
        if (d(l.quantity).greaterThan(pending)) {
          throw new BusinessError(`${pl.resource.code} ${pl.resource.name}: se reciben ${q(l.quantity)} ${pl.resource.unit.code} y la OC tiene pendiente ${q(pending)}.`);
        }
        await tx.purchaseOrderLine.update({ where: { id: pl.id }, data: { receivedQty: { increment: dec(l.quantity) } } });

        if (pl.resource.category === "MATERIAL") {
          await postMovement(tx, user.id, {
            warehouseId: po.warehouseId,
            resourceId: pl.resourceId,
            type: "INGRESO_COMPRA",
            quantity: l.quantity,
            unitCost: toNum(roundTo(d(pl.unitPrice.toString()).mul(rate), 4)),
            purchaseOrderLineId: pl.id,
            documentRef,
            notes: input.notes,
          });
          // Compra para una OT: se reserva para ella lo que aún le falta cubrir
          if (openWo && req && delivered) {
            const r = req.get(pl.resourceId);
            if (r) {
              const reservedNow = await tx.reservation.findMany({ where: { workOrderId: openWo.id, resourceId: pl.resourceId, status: "ACTIVA" }, select: { quantity: true, issuedQty: true } });
              const covered = reservedNow.reduce((s, x) => s + outstanding(x.quantity.toString(), x.issuedQty.toString()), 0);
              const need = deliveryStatus(r.required, (delivered.get(pl.resourceId)?.quantity ?? 0) + covered).pending;
              reserved += await reserveForWorkOrder(tx, user.id, openWo.id, po.warehouseId, pl.resourceId, Math.min(need, l.quantity));
            }
          }
        }
      }

      const after = await tx.purchaseOrderLine.findMany({ where: { purchaseOrderId: po.id }, select: { quantity: true, receivedQty: true } });
      const status = after.every((l) => l.receivedQty.gte(l.quantity)) ? "RECIBIDA" : "RECEPCION_PARCIAL";
      await tx.purchaseOrder.update({ where: { id: po.id }, data: { status } });
      await tx.auditLog.create({
        data: { userId: user.id, action: "CREATE", entity: "PurchaseOrderReceipt", entityId: po.id, after: { number: po.number, documentRef, lines: lines.length, status, reserved: toNum(roundTo(d(reserved), QTY_DP)) } },
      });
      return { ok: true as const, documentRef, status, reserved };
    });
  } catch (e) {
    return toFailure(e);
  }
}

/** Anula una OC sin recepciones: sus cantidades vuelven a quedar por pedir en la SolPed. */
export async function cancelPurchaseOrder(user: CurrentUser, purchaseOrderId: string, reason: string): Promise<{ ok: true; number: string } | Failure> {
  try {
    if (!reason.trim()) throw new BusinessError("Indique el motivo de la anulación.");
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${purchaseOrderId} FOR UPDATE`;
      const po = await tx.purchaseOrder.findUnique({ where: { id: purchaseOrderId }, include: { lines: true } });
      if (!po) throw new BusinessError("Orden de compra inexistente.");
      if (po.status !== "EMITIDA" || po.lines.some((l) => l.receivedQty.gt(0))) throw new BusinessError(`La ${po.number} ya tiene recepciones o no está emitida: no se puede anular.`);

      await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: "ANULADA", notes: [po.notes, `Anulada: ${reason.trim()}`].filter(Boolean).join("\n") } });
      for (const l of po.lines) {
        if (l.requisitionLineId) await tx.purchaseRequisitionLine.update({ where: { id: l.requisitionLineId }, data: { cacheOrderedQty: { decrement: l.quantity } } });
      }
      if (po.requisitionId) {
        const rl = await tx.purchaseRequisitionLine.findMany({ where: { requisitionId: po.requisitionId }, select: { cacheOrderedQty: true } });
        const anyOrdered = rl.some((l) => l.cacheOrderedQty.gt(0));
        await tx.purchaseRequisition.update({ where: { id: po.requisitionId }, data: { status: anyOrdered ? "ATENDIDA_PARCIAL" : "APROBADA" } });
      }
      await tx.auditLog.create({ data: { userId: user.id, action: "STATUS_CHANGE", entity: "PurchaseOrder", entityId: po.id, before: { status: po.status }, after: { status: "ANULADA", note: reason.trim() } } });
      return { ok: true as const, number: po.number };
    });
  } catch (e) {
    return toFailure(e);
  }
}
