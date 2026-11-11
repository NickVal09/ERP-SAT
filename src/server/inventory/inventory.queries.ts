import "server-only";
import type { MovementType, Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import { d, roundTo, toNum } from "@/lib/engine/decimal";
import { deliveryStatus, isInbound, outstanding } from "@/lib/inventory/valuation";
import { OPEN_WORK_ORDER } from "@/server/inventory/stock.service";
import { RECEIVABLE_PO } from "@/server/purchasing/purchase-order.service";
import { solesRate } from "@/lib/operations/currency";
import { deliveredToWorkOrder, materialRequirements } from "@/server/operations/requirements";
import { isWorkOrderClosed } from "@/lib/operations/work-order-status";

// Lecturas de Almacén (MM) para las páginas /almacen. Todo sale en números
// planos (sin Decimal de Prisma) para pasar directo a los componentes cliente.

const num = (v: Prisma.Decimal | number | null | undefined) => (v == null ? 0 : typeof v === "number" ? v : v.toNumber());
const r2 = (n: number) => toNum(roundTo(d(n), 2));
const r4 = (n: number) => toNum(roundTo(d(n), 4));
const r6 = (n: number) => toNum(roundTo(d(n), 6));
const iso = (dt: Date) => dt.toISOString();

export interface WarehouseOption {
  id: string;
  code: string;
  name: string;
  type: "CENTRAL" | "OBRA";
  isActive: boolean;
}

export async function listWarehouses(onlyActive = true): Promise<WarehouseOption[]> {
  return prisma.warehouse.findMany({
    where: onlyActive ? { isActive: true } : undefined,
    orderBy: [{ type: "asc" }, { code: "asc" }],
    select: { id: true, code: true, name: true, type: true, isActive: true },
  });
}

/** Reservado pendiente (ACTIVA, cantidad − atendido) por almacén+recurso, separado por OT. */
async function activeReservations(where: Prisma.ReservationWhereInput = {}) {
  const rows = await prisma.reservation.findMany({
    where: { status: "ACTIVA", ...where },
    select: { warehouseId: true, resourceId: true, workOrderId: true, quantity: true, issuedQty: true },
  });
  return rows
    .map((r) => ({ warehouseId: r.warehouseId, resourceId: r.resourceId, workOrderId: r.workOrderId, pending: outstanding(r.quantity.toString(), r.issuedQty.toString()) }))
    .filter((r) => r.pending > 0);
}

// -----------------------------------------------------------------------------
//  Vista general de stock
// -----------------------------------------------------------------------------

export interface StockRow {
  resourceId: string;
  code: string;
  name: string;
  unit: string;
  physical: number;
  reserved: number;
  available: number;
  minStock: number;
  avgCost: number;
  value: number;
  warehouses: number;
  alert: "SIN_STOCK" | "BAJO_MINIMO" | null;
}

export async function loadStockOverview(filters: { warehouseId?: string; q?: string; alerts?: boolean }) {
  const text = filters.q?.trim();
  const resourceWhere: Prisma.ResourceWhereInput = {
    category: "MATERIAL",
    ...(text ? { OR: [{ code: { contains: text, mode: "insensitive" } }, { name: { contains: text, mode: "insensitive" } }] } : {}),
  };
  const whFilter = filters.warehouseId ? { warehouseId: filters.warehouseId } : {};

  const [stock, reservations, minimums, warehouses, allStock] = await Promise.all([
    prisma.stockItem.findMany({
      where: { ...whFilter, resource: resourceWhere },
      select: {
        warehouseId: true, resourceId: true, quantity: true, avgCost: true,
        resource: { select: { code: true, name: true, unit: { select: { code: true } }, material: { select: { minStock: true } } } },
      },
    }),
    activeReservations(whFilter),
    prisma.material.findMany({
      where: { minStock: { gt: 0 }, resource: { ...resourceWhere, isActive: true } },
      select: { resourceId: true, minStock: true, resource: { select: { code: true, name: true, unit: { select: { code: true } } } } },
    }),
    prisma.warehouse.findMany({ orderBy: [{ type: "asc" }, { code: "asc" }], select: { id: true, code: true, name: true, type: true, address: true, isActive: true, workOrder: { select: { number: true } } } }),
    prisma.stockItem.findMany({ where: { quantity: { gt: 0 } }, select: { warehouseId: true, quantity: true, avgCost: true } }),
  ]);

  const rows = new Map<string, StockRow>();
  const ensure = (resourceId: string, r: { code: string; name: string; unit: { code: string } }, minStock: number) => {
    let row = rows.get(resourceId);
    if (!row) {
      row = { resourceId, code: r.code, name: r.name, unit: r.unit.code, physical: 0, reserved: 0, available: 0, minStock, avgCost: 0, value: 0, warehouses: 0, alert: null };
      rows.set(resourceId, row);
    }
    return row;
  };
  for (const s of stock) {
    const row = ensure(s.resourceId, s.resource, num(s.resource.material?.minStock));
    const qty = num(s.quantity);
    row.physical += qty;
    row.value += qty * num(s.avgCost);
    if (qty > 0) row.warehouses++;
  }
  for (const r of reservations) {
    const row = rows.get(r.resourceId);
    if (row) row.reserved += r.pending;
  }
  for (const m of minimums) ensure(m.resourceId, m.resource, num(m.minStock));

  let list = [...rows.values()]
    .map((row) => {
      const physical = r6(row.physical);
      const reserved = r6(Math.min(row.reserved, physical));
      const availableQty = r6(Math.max(0, physical - reserved));
      const alert: StockRow["alert"] = row.minStock > 0 && physical <= 0 ? "SIN_STOCK" : row.minStock > 0 && availableQty < row.minStock ? "BAJO_MINIMO" : null;
      return { ...row, physical, reserved, available: availableQty, avgCost: physical > 0 ? r4(row.value / physical) : 0, value: r2(row.value), alert };
    })
    // Filas vacías (saldo 0 sin reservas ni mínimo) no aportan
    .filter((row) => row.physical > 0 || row.reserved > 0 || row.minStock > 0)
    .sort((a, b) => a.code.localeCompare(b.code));

  const kpis = {
    value: r2(list.reduce((s, r) => s + r.value, 0)),
    withStock: list.filter((r) => r.physical > 0).length,
    alerts: list.filter((r) => r.alert).length,
    reservedValue: r2(list.reduce((s, r) => s + r.reserved * r.avgCost, 0)),
    reservations: reservations.length,
  };
  if (filters.alerts) list = list.filter((r) => r.alert);

  const perWarehouse = new Map<string, { items: number; value: number }>();
  for (const s of allStock) {
    const w = perWarehouse.get(s.warehouseId) ?? { items: 0, value: 0 };
    w.items++;
    w.value += num(s.quantity) * num(s.avgCost);
    perWarehouse.set(s.warehouseId, w);
  }

  return {
    rows: list,
    kpis,
    warehouses: warehouses.map((w) => ({
      id: w.id, code: w.code, name: w.name, type: w.type, address: w.address, isActive: w.isActive, workOrder: w.workOrder?.number ?? null,
      items: perWarehouse.get(w.id)?.items ?? 0, value: r2(perWarehouse.get(w.id)?.value ?? 0),
    })),
  };
}

// -----------------------------------------------------------------------------
//  Despachos y devoluciones a obra
// -----------------------------------------------------------------------------

/** OT con cotización que admiten despachos (abiertas) o solo devoluciones (concluidas). */
export async function loadDispatchIndex() {
  const orders = await prisma.workOrder.findMany({
    where: { quoteId: { not: null }, status: { in: [...OPEN_WORK_ORDER, "TERMINADA"] } },
    orderBy: { number: "desc" },
    select: {
      id: true, number: true, title: true, status: true, quoteId: true,
      quote: { select: { code: true, revision: true, client: { select: { businessName: true } } } },
    },
  });
  return Promise.all(
    orders.map(async (o) => {
      const [req, delivered] = await Promise.all([materialRequirements(prisma, o.quoteId!), deliveredToWorkOrder(prisma, o.id)]);
      let pending = 0;
      for (const r of req.values()) if (deliveryStatus(r.required, delivered.get(r.resourceId)?.quantity ?? 0).pending > 0) pending++;
      return {
        id: o.id, number: o.number, title: o.title, status: o.status,
        quote: o.quote ? `${o.quote.code} Rev ${o.quote.revision}` : null,
        client: o.quote?.client.businessName ?? null,
        materials: req.size, pending, delivered: [...delivered.values()].filter((x) => x.quantity > 0).length,
        canDispatch: (OPEN_WORK_ORDER as readonly string[]).includes(o.status),
      };
    }),
  );
}

export interface DispatchLine {
  resourceId: string;
  code: string;
  name: string;
  unit: string;
  required: number;
  delivered: number;
  pending: number;
  sources: { wbsItemId: string; code: string; description: string; quantity: number }[];
  /** Por almacén: físico, reservado para esta OT y reservado para otras OT */
  stock: Record<string, { physical: number; own: number; others: number }>;
}

export type DispatchFormData = NonNullable<Awaited<ReturnType<typeof loadDispatchForm>>>;

export async function loadDispatchForm(workOrderId: string) {
  const wo = await prisma.workOrder.findUnique({
    where: { id: workOrderId },
    select: {
      id: true, number: true, title: true, status: true, quoteId: true,
      quote: { select: { id: true, code: true, revision: true, client: { select: { businessName: true } } } },
    },
  });
  if (!wo) return null;
  const warehouses = await listWarehouses();
  const workOrder = {
    id: wo.id, number: wo.number, title: wo.title, status: wo.status,
    quote: wo.quote ? { id: wo.quote.id, label: `${wo.quote.code} Rev ${wo.quote.revision}`, client: wo.quote.client.businessName } : null,
  };
  if (!wo.quoteId) return { workOrder, warehouses, lines: [] as DispatchLine[], canDispatch: false, canReturn: false };

  const [req, delivered] = await Promise.all([materialRequirements(prisma, wo.quoteId), deliveredToWorkOrder(prisma, wo.id)]);
  // Materiales entregados que ya no figuran en el requerimiento también pueden devolverse
  const resourceIds = [...new Set([...req.keys(), ...[...delivered.entries()].filter(([, v]) => v.quantity > 0).map(([k]) => k)])];
  const wbsIds = [...new Set([...req.values()].flatMap((r) => r.sources.map((s) => s.wbsItemId)))];

  const [resources, wbs, stock, reservations] = await Promise.all([
    prisma.resource.findMany({ where: { id: { in: resourceIds } }, select: { id: true, code: true, name: true, unit: { select: { code: true } } } }),
    prisma.wbsItem.findMany({ where: { id: { in: wbsIds } }, select: { id: true, code: true, description: true } }),
    prisma.stockItem.findMany({ where: { resourceId: { in: resourceIds }, warehouse: { isActive: true } }, select: { warehouseId: true, resourceId: true, quantity: true } }),
    activeReservations({ resourceId: { in: resourceIds } }),
  ]);
  const resById = new Map(resources.map((r) => [r.id, r]));
  const wbsById = new Map(wbs.map((w) => [w.id, w]));

  const lines: DispatchLine[] = resourceIds
    .map((resourceId) => {
      const r = req.get(resourceId);
      const res = resById.get(resourceId);
      const got = delivered.get(resourceId)?.quantity ?? 0;
      const st: DispatchLine["stock"] = {};
      for (const s of stock) if (s.resourceId === resourceId) st[s.warehouseId] = { physical: num(s.quantity), own: 0, others: 0 };
      for (const x of reservations) {
        if (x.resourceId !== resourceId) continue;
        const cell = (st[x.warehouseId] ??= { physical: 0, own: 0, others: 0 });
        if (x.workOrderId === wo.id) cell.own = r6(cell.own + x.pending);
        else cell.others = r6(cell.others + x.pending);
      }
      return {
        resourceId,
        code: res?.code ?? "?",
        name: res?.name ?? "Recurso eliminado",
        unit: res?.unit.code ?? "",
        required: r6(r?.required ?? 0),
        delivered: r6(got),
        pending: r ? r6(deliveryStatus(r.required, got).pending) : 0,
        sources: (r?.sources ?? []).map((s) => ({ wbsItemId: s.wbsItemId, code: wbsById.get(s.wbsItemId)?.code ?? s.code, description: wbsById.get(s.wbsItemId)?.description ?? "", quantity: s.quantity })),
        stock: st,
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code));

  return {
    workOrder,
    warehouses,
    lines,
    canDispatch: (OPEN_WORK_ORDER as readonly string[]).includes(wo.status),
    canReturn: !isWorkOrderClosed(wo.status),
  };
}

// -----------------------------------------------------------------------------
//  Recepciones contra orden de compra
// -----------------------------------------------------------------------------

export async function loadReceiptIndex() {
  const orders = await prisma.purchaseOrder.findMany({
    where: { status: { in: [...RECEIVABLE_PO] } },
    orderBy: { number: "desc" },
    select: {
      id: true, number: true, status: true, issueDate: true, deliveryDate: true, currency: true, total: true,
      supplier: { select: { businessName: true } },
      warehouse: { select: { code: true, name: true } },
      workOrder: { select: { number: true } },
      lines: { select: { quantity: true, receivedQty: true } },
    },
  });
  return orders.map((o) => ({
    id: o.id, number: o.number, status: o.status, issueDate: iso(o.issueDate), deliveryDate: o.deliveryDate ? iso(o.deliveryDate) : null,
    currency: o.currency, total: r2(num(o.total)), supplier: o.supplier.businessName, warehouse: `${o.warehouse.code} · ${o.warehouse.name}`,
    workOrder: o.workOrder?.number ?? null, lines: o.lines.length, pendingLines: o.lines.filter((l) => l.receivedQty.lt(l.quantity)).length,
  }));
}

export type ReceiptFormData = NonNullable<Awaited<ReturnType<typeof loadReceiptForm>>>;

export async function loadReceiptForm(purchaseOrderId: string) {
  const po = await prisma.purchaseOrder.findUnique({
    where: { id: purchaseOrderId },
    select: {
      id: true, number: true, status: true, currency: true, exchangeRate: true, issueDate: true, deliveryDate: true,
      supplier: { select: { ruc: true, businessName: true } },
      warehouse: { select: { code: true, name: true } },
      workOrder: { select: { id: true, number: true } },
      requisition: { select: { number: true } },
      lines: {
        orderBy: { id: "asc" },
        select: { id: true, quantity: true, receivedQty: true, unitPrice: true, resource: { select: { code: true, name: true, category: true, unit: { select: { code: true } } } } },
      },
    },
  });
  if (!po) return null;
  const receipts = await prisma.inventoryMovement.findMany({
    where: { purchaseOrderLine: { purchaseOrderId: po.id }, type: "INGRESO_COMPRA" },
    orderBy: { movedAt: "desc" },
    select: { id: true, movedAt: true, documentRef: true, quantity: true, totalCost: true, resource: { select: { code: true } }, createdBy: { select: { name: true } } },
  });
  return {
    id: po.id, number: po.number, status: po.status, currency: po.currency, exchangeRate: po.exchangeRate ? num(po.exchangeRate) : null,
    issueDate: iso(po.issueDate), deliveryDate: po.deliveryDate ? iso(po.deliveryDate) : null,
    supplier: `${po.supplier.businessName} (RUC ${po.supplier.ruc})`, warehouse: `${po.warehouse.code} · ${po.warehouse.name}`,
    workOrder: po.workOrder, requisition: po.requisition?.number ?? null,
    receivable: (RECEIVABLE_PO as readonly string[]).includes(po.status),
    lines: po.lines.map((l) => ({
      id: l.id, code: l.resource.code, name: l.resource.name, unit: l.resource.unit.code, isMaterial: l.resource.category === "MATERIAL",
      ordered: r6(num(l.quantity)), received: r6(num(l.receivedQty)), pending: r6(Math.max(0, num(l.quantity) - num(l.receivedQty))), unitPrice: r4(num(l.unitPrice)),
    })),
    receipts: receipts.map((m) => ({ id: m.id, movedAt: iso(m.movedAt), documentRef: m.documentRef, code: m.resource.code, quantity: r6(num(m.quantity)), total: r2(num(m.totalCost)), user: m.createdBy.name })),
  };
}

// -----------------------------------------------------------------------------
//  Movimientos, transferencias y ajustes
// -----------------------------------------------------------------------------

const OUT_SIGN = (t: MovementType) => (isInbound(t) ? 1 : -1);

export async function loadMovements(filters: { warehouseId?: string; type?: MovementType }) {
  const [movements, warehouses, stock, materials] = await Promise.all([
    prisma.inventoryMovement.findMany({
      where: { ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}), ...(filters.type ? { type: filters.type } : {}) },
      orderBy: [{ movedAt: "desc" }, { id: "desc" }],
      take: 200,
      select: {
        id: true, movedAt: true, type: true, documentRef: true, quantity: true, unitCost: true, totalCost: true, notes: true, resourceId: true,
        warehouse: { select: { code: true } },
        resource: { select: { code: true, name: true, unit: { select: { code: true } } } },
        workOrder: { select: { id: true, number: true } },
        createdBy: { select: { name: true } },
      },
    }),
    listWarehouses(),
    prisma.stockItem.findMany({ where: { quantity: { gt: 0 }, warehouse: { isActive: true } }, select: { warehouseId: true, resourceId: true, quantity: true, avgCost: true } }),
    prisma.resource.findMany({
      where: { category: "MATERIAL", isActive: true },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, baseCost: true, unit: { select: { code: true } } },
    }),
  ]);
  const reservations = await activeReservations({ resourceId: { in: [...new Set(stock.map((s) => s.resourceId))] } });
  const reservedKey = new Map<string, number>();
  for (const r of reservations) reservedKey.set(`${r.warehouseId}|${r.resourceId}`, (reservedKey.get(`${r.warehouseId}|${r.resourceId}`) ?? 0) + r.pending);

  return {
    movements: movements.map((m) => {
      const sign = OUT_SIGN(m.type);
      return {
        id: m.id, movedAt: iso(m.movedAt), type: m.type, documentRef: m.documentRef, notes: m.notes, resourceId: m.resourceId,
        warehouse: m.warehouse.code, code: m.resource.code, name: m.resource.name, unit: m.resource.unit.code,
        quantity: r6(num(m.quantity) * sign), unitCost: r4(num(m.unitCost)), total: r2(num(m.totalCost) * sign),
        workOrder: m.workOrder, user: m.createdBy.name,
      };
    }),
    warehouses,
    materials: materials.map((m) => ({ id: m.id, code: m.code, name: m.name, unit: m.unit.code, baseCost: r4(num(m.baseCost)) })),
    /** Stock por almacén: físico, libre (sin reservas) y costo promedio */
    stock: stock.map((s) => {
      const physical = num(s.quantity);
      const reserved = reservedKey.get(`${s.warehouseId}|${s.resourceId}`) ?? 0;
      return { warehouseId: s.warehouseId, resourceId: s.resourceId, physical: r6(physical), free: r6(Math.max(0, physical - reserved)), avgCost: r4(num(s.avgCost)) };
    }),
  };
}

// -----------------------------------------------------------------------------
//  Kardex valorizado
// -----------------------------------------------------------------------------

export interface KardexRow {
  id: string;
  movedAt: string;
  type: MovementType;
  documentRef: string | null;
  notes: string | null;
  warehouse: string;
  workOrder: { id: string; number: string } | null;
  wbsCode: string | null;
  inQty: number;
  inCost: number;
  inTotal: number;
  outQty: number;
  outCost: number;
  outTotal: number;
  balanceQty: number;
  balanceAvg: number;
  balanceValue: number;
  /** Valorización a P.U. de cotización (solo con OT): cantidad con signo × P.U. cotización */
  quoteValue: number | null;
}

export async function loadKardex(resourceId: string, filters: { warehouseId?: string; workOrderId?: string; valuation: "promedio" | "cotizacion" }) {
  const resource = await prisma.resource.findUnique({
    where: { id: resourceId },
    select: { id: true, code: true, name: true, category: true, baseCost: true, unitPrice: true, unit: { select: { code: true } }, material: { select: { minStock: true } } },
  });
  if (!resource) return null;

  const [warehouses, workOrders, stock] = await Promise.all([
    listWarehouses(false),
    // OT cuya cotización usa este material en algún APU (o que ya recibieron movimientos de él)
    prisma.workOrder.findMany({
      where: {
        quoteId: { not: null },
        OR: [{ quote: { wbsItems: { some: { apu: { details: { some: { resourceId } } } } } } }, { movements: { some: { resourceId } } }],
      },
      orderBy: { number: "desc" },
      select: { id: true, number: true, title: true, quoteId: true },
    }),
    prisma.stockItem.findMany({ where: { resourceId }, select: { warehouseId: true, quantity: true, avgCost: true } }),
  ]);

  const wo = filters.workOrderId ? workOrders.find((w) => w.id === filters.workOrderId) ?? null : null;
  const movements = await prisma.inventoryMovement.findMany({
    where: {
      resourceId,
      ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
      ...(wo ? { workOrderId: wo.id } : {}),
    },
    orderBy: [{ movedAt: "asc" }, { id: "asc" }],
    select: {
      id: true, movedAt: true, type: true, documentRef: true, notes: true, quantity: true, unitCost: true, totalCost: true,
      balanceQty: true, balanceAvgCost: true, warehouseId: true,
      warehouse: { select: { code: true } },
      workOrder: { select: { id: true, number: true } },
      wbsItem: { select: { code: true } },
    },
  });

  let quote: { price: number; required: number } | null = null;
  if (wo?.quoteId) {
    const [req, q] = await Promise.all([
      materialRequirements(prisma, wo.quoteId).then((m) => m.get(resourceId)),
      prisma.projectQuote.findUnique({ where: { id: wo.quoteId }, select: { currency: true, exchangeRate: true } }),
    ]);
    // P.U. del APU en soles (el kardex se valoriza en soles)
    const fx = solesRate(q?.currency ?? "PEN", q?.exchangeRate);
    quote = req ? { price: Math.round(req.quotePrice * fx.rate * 10000) / 10000, required: req.required } : { price: 0, required: 0 };
  }
  const useQuote = filters.valuation === "cotizacion" && quote != null;

  // Saldo: por almacén con los saldos que guarda cada movimiento; con OT, entregado neto acumulado
  const perWh = new Map<string, { qty: number; avg: number }>();
  let otQty = 0;
  let otCost = 0;
  const rows: KardexRow[] = movements.map((m) => {
    const qty = num(m.quantity);
    const total = num(m.totalCost);
    const inbound = isInbound(m.type);
    let balanceQty: number;
    let balanceValue: number;
    if (wo) {
      // Para la OT: salida a obra suma lo entregado, devolución lo resta
      const sign = m.type === "SALIDA_CAMPO" ? 1 : m.type === "DEVOLUCION_CAMPO" ? -1 : 0;
      otQty += sign * qty;
      otCost += sign * total;
      balanceQty = otQty;
      balanceValue = otCost;
    } else {
      perWh.set(m.warehouseId, { qty: num(m.balanceQty), avg: num(m.balanceAvgCost) });
      balanceQty = [...perWh.values()].reduce((s, x) => s + x.qty, 0);
      balanceValue = [...perWh.values()].reduce((s, x) => s + x.qty * x.avg, 0);
    }
    const signedForOt = m.type === "SALIDA_CAMPO" ? qty : m.type === "DEVOLUCION_CAMPO" ? -qty : 0;
    return {
      id: m.id, movedAt: iso(m.movedAt), type: m.type, documentRef: m.documentRef, notes: m.notes,
      warehouse: m.warehouse.code, workOrder: m.workOrder, wbsCode: m.wbsItem?.code ?? null,
      inQty: inbound ? r6(qty) : 0, inCost: inbound ? r4(num(m.unitCost)) : 0, inTotal: inbound ? r2(total) : 0,
      outQty: inbound ? 0 : r6(qty), outCost: inbound ? 0 : r4(num(m.unitCost)), outTotal: inbound ? 0 : r2(total),
      balanceQty: r6(balanceQty), balanceAvg: Math.abs(balanceQty) > 1e-9 ? r4(balanceValue / balanceQty) : 0, balanceValue: r2(balanceValue),
      quoteValue: useQuote ? r2(signedForOt * quote!.price) : null,
    };
  });

  const stockHere = filters.warehouseId ? stock.filter((s) => s.warehouseId === filters.warehouseId) : stock;
  const physical = stockHere.reduce((s, x) => s + num(x.quantity), 0);
  const value = stockHere.reduce((s, x) => s + num(x.quantity) * num(x.avgCost), 0);

  return {
    resource: {
      id: resource.id, code: resource.code, name: resource.name, unit: resource.unit.code, isMaterial: resource.category === "MATERIAL",
      baseCost: r4(num(resource.baseCost)), minStock: num(resource.material?.minStock),
    },
    warehouses,
    workOrders: workOrders.map((w) => ({ id: w.id, number: w.number, title: w.title })),
    workOrder: wo ? { id: wo.id, number: wo.number, title: wo.title } : null,
    rows,
    stock: { physical: r6(physical), value: r2(value), avgCost: physical > 0 ? r4(value / physical) : 0 },
    /** Comparación real vs presupuesto para la OT elegida */
    ot: wo
      ? {
          delivered: r6(otQty),
          realCost: r2(otCost),
          quotePrice: quote?.price ?? 0,
          required: r6(quote?.required ?? 0),
          budgetDelivered: r2(otQty * (quote?.price ?? 0)),
          budgetTotal: r2((quote?.required ?? 0) * (quote?.price ?? 0)),
          variance: r2(otCost - otQty * (quote?.price ?? 0)),
          inRequirement: (quote?.required ?? 0) > 0,
        }
      : null,
    valuation: useQuote ? ("cotizacion" as const) : ("promedio" as const),
    needsWorkOrder: filters.valuation === "cotizacion" && !wo,
  };
}
