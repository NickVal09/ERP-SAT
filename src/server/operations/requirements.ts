import "server-only";
import type { Prisma } from "@prisma/client";
import type { prisma } from "@/server/db";
import { explodeResources, policyForMethod, type RequirementSource } from "@/lib/engine/apu-engine";
import { d, toNum } from "@/lib/engine/decimal";
import { loadCalcInput } from "@/server/quotes/budget.queries";

// Requerimiento de materiales de una OT ("Req. Mat" de la cotización adjudicada)
// y lo entregado a obra según el kardex. Sin sesión: lo usan servicios y scripts.

type Db = Prisma.TransactionClient | typeof prisma;

export interface MaterialRequirement {
  resourceId: string;
  /** Σ metrado × cantidad del APU (con desperdicio) */
  required: number;
  /** Precio unitario del APU (promedio ponderado si aparece en varias partidas) */
  quotePrice: number;
  sources: RequirementSource[];
}

/** Materiales del presupuesto (sin líneas porcentuales), por recurso. */
export async function materialRequirements(db: Db, quoteId: string): Promise<Map<string, MaterialRequirement>> {
  const input = await loadCalcInput(db, quoteId);
  const ex = explodeResources(input.wbs, { quoteDailyHours: input.dailyHours, policy: policyForMethod(input.method) });
  return new Map(
    ex.lines
      .filter((l) => l.category === "MATERIAL" && !l.isPercentage && l.totalQuantity > 0)
      .map((l) => [l.resourceId, { resourceId: l.resourceId, required: l.totalQuantity, quotePrice: l.unitPrice, sources: l.sources }]),
  );
}

export interface Delivered {
  /** Entregado neto = salidas − devoluciones */
  quantity: number;
  /** Costo neto cargado a la OT */
  cost: number;
}

/** Entregado neto a una OT por recurso (todas las bodegas). */
export async function deliveredToWorkOrder(db: Db, workOrderId: string): Promise<Map<string, Delivered>> {
  const rows = await db.inventoryMovement.groupBy({
    by: ["resourceId", "type"],
    where: { workOrderId, type: { in: ["SALIDA_CAMPO", "DEVOLUCION_CAMPO"] } },
    _sum: { quantity: true, totalCost: true },
  });
  const out = new Map<string, Delivered>();
  for (const r of rows) {
    const sign = r.type === "SALIDA_CAMPO" ? 1 : -1;
    const cur = out.get(r.resourceId) ?? { quantity: 0, cost: 0 };
    cur.quantity = toNum(d(cur.quantity).plus(d(r._sum.quantity?.toString() ?? 0).mul(sign)));
    cur.cost = toNum(d(cur.cost).plus(d(r._sum.totalCost?.toString() ?? 0).mul(sign)));
    out.set(r.resourceId, cur);
  }
  return out;
}
