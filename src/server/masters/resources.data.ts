import "server-only";
import type { Prisma } from "@prisma/client";
import type { prisma } from "@/server/db";
import type { ResourceCategory } from "@/lib/engine/types";
import { CATEGORY_PREFIX, type TierInput } from "@/lib/masters/pricing";

/** Acceso a datos de Maestros compartido por consultas y servicios (sin auth: se puede usar en scripts). */
export type Db = Prisma.TransactionClient | typeof prisma;

export async function loadTiers(db: Db, category: ResourceCategory): Promise<TierInput[]> {
  const tiers = await db.marginTier.findMany({ where: { category }, orderBy: { minCost: "asc" } });
  return tiers.map((t) => ({ minCost: t.minCost.toNumber(), maxCost: t.maxCost?.toNumber() ?? null, factor: t.factor.toNumber() }));
}

/** Siguiente código libre de la categoría: MO-0012, MT-0004… */
export async function nextResourceCode(db: Db, category: ResourceCategory): Promise<string> {
  const prefix = CATEGORY_PREFIX[category];
  const codes = await db.resource.findMany({ where: { code: { startsWith: `${prefix}-` } }, select: { code: true } });
  const max = codes.reduce((m, { code }) => {
    const n = Number(/^[A-Z]+-(\d+)$/.exec(code)?.[1]);
    return Number.isInteger(n) && n > m ? n : m;
  }, 0);
  return `${prefix}-${String(max + 1).padStart(4, "0")}`;
}

/** Dónde se usa un recurso: decide si la unidad puede cambiarse y avisa qué cotizaciones lo citan. */
export async function resourceUsage(db: Db, resourceId: string) {
  const [apuLines, overheadLines, templates, requisitions, purchaseOrders, stock, movements, quotes] = await Promise.all([
    db.apuDetail.count({ where: { resourceId } }),
    db.overheadItem.count({ where: { resourceId } }),
    db.apuTemplateDetail.count({ where: { resourceId } }),
    db.purchaseRequisitionLine.count({ where: { resourceId } }),
    db.purchaseOrderLine.count({ where: { resourceId } }),
    db.stockItem.count({ where: { resourceId } }),
    db.inventoryMovement.count({ where: { resourceId } }),
    db.projectQuote.findMany({
      where: {
        OR: [
          { wbsItems: { some: { apu: { is: { details: { some: { resourceId } } } } } } },
          { overheadItems: { some: { resourceId } } },
        ],
      },
      orderBy: [{ code: "desc" }, { revisionNumber: "desc" }],
      select: { id: true, code: true, revision: true, status: true, isLocked: true },
      take: 50,
    }),
  ]);
  const total = apuLines + overheadLines + templates + requisitions + purchaseOrders + stock + movements;
  return { apuLines, overheadLines, templates, requisitions, purchaseOrders, stock, movements, quotes, inUse: total > 0 };
}
