import "server-only";
import type { QuoteStatus } from "@prisma/client";
import type { Db } from "./resources.data";
import type { ResourceStatusFilter } from "./resources.queries";

/**
 * Dónde se usan clientes y proveedores. Decide si se pueden eliminar o cambiar
 * de RUC, y alimenta las fichas. Sin auth: se puede usar en scripts.
 */

/** Cotizaciones del cliente (todas sus revisiones), las más recientes primero. */
export function clientQuotes(db: Db, clientId: string, take = 100) {
  return db.projectQuote.findMany({
    where: { clientId },
    orderBy: [{ quoteDate: "desc" }, { code: "desc" }, { revisionNumber: "desc" }],
    select: {
      id: true,
      code: true,
      revision: true,
      revisionNumber: true,
      title: true,
      status: true,
      isLocked: true,
      quoteDate: true,
      currency: true,
      cacheTotal: true,
      contactId: true,
    },
    take,
  });
}

/** Cotizaciones que ya salieron de borrador: con ellas el RUC queda fijo. */
export function clientIssuedQuotes(db: Db, clientId: string) {
  return db.projectQuote.findMany({
    where: { clientId, OR: [{ isLocked: true }, { NOT: { status: "BORRADOR" } }] },
    orderBy: [{ code: "asc" }, { revisionNumber: "asc" }],
    select: { code: true, revision: true },
  });
}

export async function supplierUsage(db: Db, supplierId: string) {
  const [materials, subcontracts, priceHistory, prices, supplierQuotes, purchaseOrders] = await Promise.all([
    db.material.findMany({
      where: { suggestedSupplierId: supplierId },
      select: { resource: { select: { id: true, code: true, name: true, isActive: true } } },
      orderBy: { resource: { code: "asc" } },
    }),
    db.subcontract.findMany({
      where: { supplierId },
      select: { resource: { select: { id: true, code: true, name: true, isActive: true } } },
      orderBy: { resource: { code: "asc" } },
    }),
    db.resourcePriceHistory.count({ where: { supplierId } }),
    db.resourcePriceHistory.findMany({
      where: { supplierId },
      orderBy: { validFrom: "desc" },
      take: 15,
      select: {
        id: true,
        baseCost: true,
        currency: true,
        source: true,
        reference: true,
        validFrom: true,
        resource: { select: { id: true, code: true, name: true } },
      },
    }),
    db.supplierQuote.count({ where: { supplierId } }),
    db.purchaseOrder.count({ where: { supplierId } }),
  ]);
  return {
    materials: materials.map((m) => m.resource),
    subcontracts: subcontracts.map((s) => s.resource),
    priceHistory,
    prices,
    supplierQuotes,
    purchaseOrders,
    inUse: materials.length + subcontracts.length + priceHistory + supplierQuotes + purchaseOrders > 0,
  };
}

/** "es proveedor sugerido de 2 materiales y tiene 3 precios en el historial" */
export function describeSupplierUsage(u: Awaited<ReturnType<typeof supplierUsage>>): string {
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  const parts = [
    u.materials.length ? `es proveedor sugerido de ${n(u.materials.length, "material", "materiales")}` : "",
    u.subcontracts.length ? `figura en ${n(u.subcontracts.length, "subcontrato", "subcontratos")}` : "",
    u.priceHistory ? `tiene ${n(u.priceHistory, "precio", "precios")} en el historial` : "",
    u.supplierQuotes ? `tiene ${n(u.supplierQuotes, "cotización de compra", "cotizaciones de compra")}` : "",
    u.purchaseOrders ? `tiene ${n(u.purchaseOrders, "orden de compra", "órdenes de compra")}` : "",
  ].filter(Boolean);
  return parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} y ${parts.at(-1)}`;
}

// --- Listados y fichas (parties.queries.ts les agrega los permisos) ------------------------

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const statusWhere = (s: ResourceStatusFilter) => (s === "activos" ? { isActive: true } : s === "inactivos" ? { isActive: false } : {});
const matches = (q: string) => {
  const terms = fold(q).split(/\s+/).filter(Boolean);
  return (fields: (string | null | undefined)[]) => {
    if (!terms.length) return true;
    const hay = fold(fields.filter(Boolean).join(" "));
    return terms.every((t) => hay.includes(t));
  };
};

/** Estados con buena pro (para el resumen del cliente). */
const WON: QuoteStatus[] = ["ADJUDICADA", "EN_EJECUCION", "CERRADA", "FACTURADA"];

// --- Clientes ------------------------------------------------------------------------------

export async function listClients(db: Db, filters: { q: string; status: ResourceStatusFilter }) {
  const [clients, codes, lastDates] = await Promise.all([
    db.client.findMany({
      where: statusWhere(filters.status),
      orderBy: { businessName: "asc" },
      select: { id: true, ruc: true, businessName: true, tradeName: true, sector: true, isActive: true, _count: { select: { contacts: true } } },
    }),
    // Una cotización = un código (sus revisiones no cuentan aparte)
    db.projectQuote.groupBy({ by: ["clientId", "code"] }),
    db.projectQuote.groupBy({ by: ["clientId"], _max: { quoteDate: true } }),
  ]);
  const quoteCount = new Map<string, number>();
  for (const c of codes) quoteCount.set(c.clientId, (quoteCount.get(c.clientId) ?? 0) + 1);
  const lastDate = new Map(lastDates.map((d) => [d.clientId, d._max.quoteDate?.toISOString().slice(0, 10) ?? null]));
  const match = matches(filters.q);
  const rows = clients
    .filter((c) => match([c.ruc, c.businessName, c.tradeName, c.sector]))
    .map((c) => ({
      id: c.id,
      ruc: c.ruc,
      businessName: c.businessName,
      tradeName: c.tradeName,
      sector: c.sector,
      isActive: c.isActive,
      contacts: c._count.contacts,
      quotes: quoteCount.get(c.id) ?? 0,
      lastQuoteDate: lastDate.get(c.id) ?? null,
    }));
  return { total: rows.length, rows };
}

export type ClientListRow = Awaited<ReturnType<typeof listClients>>["rows"][number];

export async function clientDetail(db: Db, clientId: string) {
  const client = await db.client.findUnique({
    where: { id: clientId },
    include: { contacts: { orderBy: { name: "asc" }, include: { _count: { select: { quotes: true } } } } },
  });
  if (!client) return null;
  const [revisions, issued] = await Promise.all([clientQuotes(db, client.id, 300), clientIssuedQuotes(db, client.id)]);

  // Última revisión de cada cotización
  const latest = new Map<string, (typeof revisions)[number] & { revisions: number }>();
  for (const r of revisions) {
    const cur = latest.get(r.code);
    if (!cur) latest.set(r.code, { ...r, revisions: 1 });
    else {
      cur.revisions += 1;
      if (r.revisionNumber > cur.revisionNumber) latest.set(r.code, { ...r, revisions: cur.revisions });
    }
  }
  const contactName = new Map(client.contacts.map((c) => [c.id, c.name]));
  const quotes = [...latest.values()]
    .sort((a, b) => b.quoteDate.getTime() - a.quoteDate.getTime() || b.code.localeCompare(a.code))
    .map((q) => ({
      id: q.id,
      code: q.code,
      revision: q.revision,
      revisions: q.revisions,
      title: q.title,
      status: q.status,
      quoteDate: q.quoteDate.toISOString().slice(0, 10),
      currency: q.currency,
      total: q.cacheTotal.toNumber(),
      contact: q.contactId ? (contactName.get(q.contactId) ?? null) : null,
    }));

  return {
    client: {
      id: client.id,
      ruc: client.ruc,
      businessName: client.businessName,
      tradeName: client.tradeName,
      address: client.address,
      sector: client.sector,
      isActive: client.isActive,
      createdAt: client.createdAt.toISOString(),
      updatedAt: client.updatedAt.toISOString(),
    },
    contacts: client.contacts.map((c) => ({
      id: c.id,
      name: c.name,
      position: c.position,
      email: c.email,
      phone: c.phone,
      quotes: c._count.quotes,
    })),
    quotes,
    stats: {
      quotes: quotes.length,
      won: quotes.filter((q) => WON.includes(q.status)).length,
      lastQuoteDate: quotes[0]?.quoteDate ?? null,
    },
    /** Con cotizaciones emitidas el RUC queda fijo. */
    rucLocked: issued.length > 0,
  };
}

// --- Proveedores ---------------------------------------------------------------------------

export async function listSuppliers(db: Db, filters: { q: string; status: ResourceStatusFilter }) {
  const suppliers = await db.supplier.findMany({
    where: statusWhere(filters.status),
    orderBy: { businessName: "asc" },
    select: {
      id: true,
      ruc: true,
      businessName: true,
      tradeName: true,
      contactName: true,
      phone: true,
      email: true,
      paymentTerms: true,
      rating: true,
      isActive: true,
      _count: { select: { suggestedFor: true, subcontracts: true, purchaseOrders: true } },
    },
  });
  const match = matches(filters.q);
  const rows = suppliers
    .filter((s) => match([s.ruc, s.businessName, s.tradeName, s.contactName, s.email]))
    .map((s) => ({
      id: s.id,
      ruc: s.ruc,
      businessName: s.businessName,
      tradeName: s.tradeName,
      contactName: s.contactName,
      phone: s.phone,
      email: s.email,
      paymentTerms: s.paymentTerms,
      rating: s.rating?.toNumber() ?? null,
      isActive: s.isActive,
      resources: s._count.suggestedFor + s._count.subcontracts,
      purchaseOrders: s._count.purchaseOrders,
    }));
  return { total: rows.length, rows };
}

export type SupplierListRow = Awaited<ReturnType<typeof listSuppliers>>["rows"][number];

export async function supplierDetail(db: Db, supplierId: string) {
  const s = await db.supplier.findUnique({ where: { id: supplierId } });
  if (!s) return null;
  const usage = await supplierUsage(db, s.id);
  return {
    supplier: {
      id: s.id,
      ruc: s.ruc,
      businessName: s.businessName,
      tradeName: s.tradeName,
      address: s.address,
      contactName: s.contactName,
      email: s.email,
      phone: s.phone,
      paymentTerms: s.paymentTerms,
      rating: s.rating?.toNumber() ?? null,
      isActive: s.isActive,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    },
    usage: {
      materials: usage.materials,
      subcontracts: usage.subcontracts,
      priceHistory: usage.priceHistory,
      prices: usage.prices.map((p) => ({
        id: p.id,
        resource: p.resource,
        baseCost: p.baseCost.toNumber(),
        currency: p.currency,
        source: p.source,
        reference: p.reference,
        validFrom: p.validFrom.toISOString(),
      })),
      supplierQuotes: usage.supplierQuotes,
      purchaseOrders: usage.purchaseOrders,
      inUse: usage.inUse,
    },
    /** Con compras registradas el RUC queda fijo. */
    rucLocked: usage.supplierQuotes + usage.purchaseOrders > 0,
  };
}

