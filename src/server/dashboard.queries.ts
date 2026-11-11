import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";

import { d, toNum } from "@/lib/engine/decimal";
import { outstanding } from "@/lib/inventory/valuation";
import { STAGE_LABEL, STATUS_LABEL, WORK_ORDER_STATUS_LABEL } from "@/lib/labels";
import { PIPELINE_STAGES, pipelineStage, type PipelineStage, type WorkOrderStatus } from "@/lib/operations/pipeline";
import { workOrderSummaries, type Can } from "@/server/operations/operations.queries";

// Tablero: embudo de proyectos (Kanban), indicadores y actividad reciente.
// Cada bloque se arma solo si el usuario tiene el permiso de verlo.

const num = (x: Prisma.Decimal | null | undefined) => (x == null ? 0 : x.toNumber());

export interface PipelineCard {
  id: string;
  code: string;
  revision: string;
  title: string;
  client: string;
  status: string;
  currency: "PEN" | "USD";
  total: number;
  /** Total en soles (USD al tipo de cambio de la cotización) */
  totalPen: number;
  workOrder: { id: string; number: string; status: string; progress: number; cpi: number | null; invoiceRef: string | null } | null;
}

async function loadPipeline(canSeeWorkOrders: boolean) {
  const quotes = await prisma.projectQuote.findMany({
    where: { status: { not: "SUPERADA" } },
    orderBy: [{ code: "asc" }, { revisionNumber: "desc" }],
    select: {
      id: true, code: true, revision: true, revisionNumber: true, title: true, status: true, currency: true, exchangeRate: true, cacheTotal: true, updatedAt: true,
      client: { select: { businessName: true } },
      workOrder: { select: { id: true, number: true, status: true, invoiceRef: true } },
    },
  });
  // Solo la revisión vigente de cada código (la de mayor número)
  const latest = quotes.filter((q, i) => i === 0 || quotes[i - 1]!.code !== q.code);
  const summaries = canSeeWorkOrders ? await workOrderSummaries({ id: { in: latest.flatMap((q) => (q.workOrder ? [q.workOrder.id] : [])) } }) : new Map();

  const columns = new Map<PipelineStage, PipelineCard[]>(PIPELINE_STAGES.map((s) => [s, []]));
  let lost = 0;
  let lostAmount = 0;
  for (const q of latest) {
    const total = num(q.cacheTotal);
    const totalPen = q.currency === "USD" ? Math.round(total * num(q.exchangeRate) * 100) / 100 : total;
    const stage = pipelineStage(q.status, q.workOrder ? { status: q.workOrder.status as WorkOrderStatus } : null);
    if (stage == null) continue;
    if (stage === "PERDIDA") {
      lost++;
      lostAmount += totalPen;
      continue;
    }
    const s = q.workOrder ? summaries.get(q.workOrder.id) : undefined;
    columns.get(stage)!.push({
      id: q.id,
      code: q.code,
      revision: q.revision,
      title: q.title,
      client: q.client.businessName,
      status: q.status,
      currency: q.currency,
      total,
      totalPen,
      workOrder:
        q.workOrder && canSeeWorkOrders
          ? { id: q.workOrder.id, number: q.workOrder.number, status: q.workOrder.status, progress: s?.physicalProgress ?? 0, cpi: s?.cpi ?? null, invoiceRef: q.workOrder.invoiceRef }
          : null,
    });
  }
  // Dentro de cada columna: lo más reciente primero (por código descendente)
  for (const cards of columns.values()) cards.sort((a, b) => b.code.localeCompare(a.code));

  const sum = (cards: PipelineCard[]) => cards.reduce((s, c) => s + c.totalPen, 0);
  const aprobada = columns.get("APROBADA")!;
  const quoting = [...columns.get("COTIZADA")!, ...columns.get("EN_APROBACION")!, ...aprobada.filter((c) => c.status === "APROBADA" || c.status === "ENVIADA")];
  const awarded = aprobada.filter((c) => c.status === "ADJUDICADA");
  const running = columns.get("EN_EJECUCION")!;
  const concluded = columns.get("CONCLUIDA")!;
  const toInvoice = concluded.filter((c) => c.workOrder && !c.workOrder.invoiceRef);

  return {
    columns: PIPELINE_STAGES.map((stage) => ({ stage, cards: columns.get(stage)!, amount: sum(columns.get(stage)!) })),
    lost: { count: lost, amount: lostAmount },
    kpis: {
      quoting: { count: quoting.length, amount: sum(quoting) },
      awarded: { count: awarded.length + running.length + concluded.length, amount: sum(awarded) + sum(running) + sum(concluded), toStart: awarded.length },
      running: { count: running.length, amount: sum(running) },
      toInvoice: { count: toInvoice.length, amount: sum(toInvoice) },
    },
  };
}

/** Materiales con stock disponible (físico − reservado) por debajo del mínimo, en todos los almacenes activos. */
async function loadStockAlerts() {
  const materials = await prisma.material.findMany({
    where: { minStock: { gt: 0 }, resource: { isActive: true } },
    select: { resourceId: true, minStock: true, resource: { select: { code: true, name: true, unit: { select: { code: true } } } } },
  });
  if (materials.length === 0) return { count: 0, items: [] };
  const ids = materials.map((m) => m.resourceId);
  const [stock, reservations] = await Promise.all([
    prisma.stockItem.groupBy({ by: ["resourceId"], where: { resourceId: { in: ids }, warehouse: { isActive: true } }, _sum: { quantity: true } }),
    prisma.reservation.findMany({ where: { resourceId: { in: ids }, status: "ACTIVA" }, select: { resourceId: true, quantity: true, issuedQty: true } }),
  ]);
  const physical = new Map(stock.map((s) => [s.resourceId, num(s._sum.quantity)]));
  const reserved = new Map<string, number>();
  for (const r of reservations) reserved.set(r.resourceId, (reserved.get(r.resourceId) ?? 0) + outstanding(r.quantity.toString(), r.issuedQty.toString()));

  const items = materials
    .map((m) => {
      const phys = physical.get(m.resourceId) ?? 0;
      const available = toNum(d(phys).minus(reserved.get(m.resourceId) ?? 0));
      return { resourceId: m.resourceId, code: m.resource.code, name: m.resource.name, unit: m.resource.unit.code, physical: phys, available, minStock: num(m.minStock) };
    })
    .filter((m) => m.available < m.minStock)
    .sort((a, b) => a.available / a.minStock - b.available / b.minStock);
  return { count: items.length, items: items.slice(0, 8) };
}

async function loadCostAlerts(scope?: Prisma.WorkOrderWhereInput) {
  const summaries = await workOrderSummaries({ ...scope, status: { in: ["PLANIFICADA", "LIBERADA", "EN_EJECUCION", "SUSPENDIDA", "TERMINADA"] } });
  const all = [...summaries.values()];
  const overrun = all.filter((s) => s.cpi != null && s.cpi < 1).sort((a, b) => (a.cpi ?? 0) - (b.cpi ?? 0));
  return { open: all.length, overrun: overrun.slice(0, 8), overrunCount: overrun.length };
}

export interface ActivityItem {
  id: string;
  at: string;
  user: string | null;
  href: string | null;
  subject: string;
  text: string;
}

const statusText = (entity: string, s: unknown) => {
  const key = typeof s === "string" ? s : "";
  return (entity === "WorkOrder" ? WORK_ORDER_STATUS_LABEL[key] : STATUS_LABEL[key as keyof typeof STATUS_LABEL]) ?? key;
};

async function loadActivity(can: Can): Promise<ActivityItem[]> {
  const entities = [...(can("quote", "VIEW") ? ["ProjectQuote"] : []), ...(can("work_order", "VIEW") ? ["WorkOrder"] : [])];
  if (entities.length === 0) return [];
  const logs = await prisma.auditLog.findMany({
    where: {
      OR: [
        { entity: { in: entities }, action: { in: ["STATUS_CHANGE", "APPROVE"] } },
        ...(entities.includes("WorkOrder") ? [{ entity: "WorkOrder", action: { in: ["CREATE", "UPDATE"] } }] : []),
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 15,
    select: { id: true, action: true, entity: true, entityId: true, before: true, after: true, createdAt: true, user: { select: { name: true } } },
  });
  const quoteIds = logs.filter((l) => l.entity === "ProjectQuote").map((l) => l.entityId);
  const woIds = logs.filter((l) => l.entity === "WorkOrder").map((l) => l.entityId);
  const [quotes, orders] = await Promise.all([
    prisma.projectQuote.findMany({ where: { id: { in: quoteIds } }, select: { id: true, code: true, revision: true } }),
    prisma.workOrder.findMany({ where: { id: { in: woIds } }, select: { id: true, number: true } }),
  ]);
  const qName = new Map(quotes.map((q) => [q.id, `${q.code} Rev ${q.revision}`]));
  const woName = new Map(orders.map((o) => [o.id, o.number]));

  return logs.map((l) => {
    const before = (l.before ?? {}) as Record<string, unknown>;
    const after = (l.after ?? {}) as Record<string, unknown>;
    const isQuote = l.entity === "ProjectQuote";
    const subject = (isQuote ? qName.get(l.entityId) : woName.get(l.entityId)) ?? "(eliminado)";
    const href = isQuote ? (qName.has(l.entityId) ? `/cotizaciones/${l.entityId}/aprobaciones` : null) : woName.has(l.entityId) ? `/operaciones/${l.entityId}` : null;
    let text: string;
    if (l.action === "STATUS_CHANGE") text = `${statusText(l.entity, before.status)} → ${statusText(l.entity, after.status)}`;
    else if (l.action === "APPROVE") {
      const stage = typeof after.stage === "string" ? (STAGE_LABEL[after.stage as keyof typeof STAGE_LABEL] ?? after.stage) : "";
      text = `${after.decision === "RECHAZADO" ? "Rechazó" : "Aprobó"}${stage ? ` (${stage})` : ""}`;
    } else if (l.action === "CREATE") text = `OT generada${typeof after.quote === "string" ? ` de ${after.quote}` : ""}`;
    else text = typeof after.invoiceRef === "string" ? `Factura ${after.invoiceRef} registrada` : "Actualizada";
    if (typeof after.note === "string" && after.note) text += ` · ${after.note}`;
    return { id: l.id, at: l.createdAt.toISOString(), user: l.user?.name ?? null, href, subject, text };
  });
}

export async function loadDashboard(can: Can, scope?: Prisma.WorkOrderWhereInput) {
  const canQuotes = can("quote", "VIEW");
  const canWorkOrders = can("work_order", "VIEW");
  const canInventory = can("inventory", "VIEW");
  const [pipeline, stock, cost, activity] = await Promise.all([
    canQuotes ? loadPipeline(canWorkOrders) : Promise.resolve(null),
    canInventory ? loadStockAlerts() : Promise.resolve(null),
    canWorkOrders ? loadCostAlerts(scope) : Promise.resolve(null),
    loadActivity(can),
  ]);
  return { pipeline, stock, cost, activity };
}

export type DashboardData = Awaited<ReturnType<typeof loadDashboard>>;
