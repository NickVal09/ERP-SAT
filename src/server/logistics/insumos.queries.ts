import "server-only";
import { prisma } from "@/server/db";
import { hasPermission, type CurrentUser } from "@/server/auth/rbac";
import { averageHeadcount, REQUISITION_ACTIONS, type QuoteStatus, type ResourceCategory, type SupplyAction } from "@/lib/engine/apu-engine";
import { computeSupplyPlan, REQUISITION_STATUSES } from "./supply-plan";

// Lectura para la página /cotizaciones/[id]/insumos (el cálculo vive en ./supply-plan.ts,
// que no depende de la sesión para poder usarse desde servicios y scripts).

export interface SupplyRow {
  resourceId: string;
  code: string;
  name: string;
  unit: string;
  category: ResourceCategory;
  isPercentage: boolean;
  required: number;
  unitPrice: number;
  budgetValue: number;
  stock: number;
  onOrder: number;
  requested: number;
  pending: number;
  costPrice: number;
  pendingCost: number;
  action: SupplyAction;
  selectable: boolean;
  /** MO: personal promedio en el plazo */
  headcount: number | null;
  leadTimeDays: number | null;
  sources: { code: string; description: string; quantity: number }[];
}

export type InsumosPageData = Awaited<ReturnType<typeof loadInsumosPage>>;

export async function loadInsumosPage(quoteId: string, user: CurrentUser) {
  const q = await prisma.projectQuote.findUniqueOrThrow({
    where: { id: quoteId },
    select: { id: true, code: true, revision: true, title: true, status: true, isLocked: true, currency: true, startDate: true, client: { select: { businessName: true } } },
  });
  const { input, calc, explosion, plan, byId } = await computeSupplyPlan(prisma, quoteId);
  const wbsDesc = new Map(input.wbs.map((w) => [w.id, w.description]));
  const dailyHours = Number(input.dailyHours);

  const rows: SupplyRow[] = plan.lines.map((l) => {
    const r = byId.get(l.resourceId);
    return {
      resourceId: l.resourceId,
      code: r?.code ?? "?",
      name: r?.name ?? "Recurso eliminado",
      unit: l.isPercentage ? "S/" : (r?.unit.code ?? ""),
      category: l.category,
      isPercentage: l.isPercentage,
      required: l.totalQuantity,
      unitPrice: l.unitPrice,
      budgetValue: l.totalCost,
      stock: l.stockAvailable,
      onOrder: l.onOrder,
      requested: l.requested,
      pending: l.pending,
      costPrice: l.costPrice,
      pendingCost: l.pendingCost,
      action: l.supplyAction,
      selectable: REQUISITION_ACTIONS.includes(l.supplyAction) && l.pending > 0,
      headcount: l.category === "MANO_DE_OBRA" && calc.workingDays > 0 ? averageHeadcount(l.totalQuantity, calc.workingDays, dailyHours) : null,
      leadTimeDays: r?.material?.leadTimeDays || null,
      sources: l.sources.map((s) => ({ code: s.code, description: wbsDesc.get(s.wbsItemId) ?? "", quantity: s.quantity })),
    };
  });

  const requisitions = await prisma.purchaseRequisition.findMany({
    where: { quoteId },
    orderBy: { createdAt: "desc" },
    include: {
      requestedBy: { select: { name: true } },
      lines: { include: { resource: { select: { code: true, name: true, unit: { select: { code: true } } } } }, orderBy: { category: "asc" } },
    },
  });

  const status = q.status as QuoteStatus;
  const mayCreate = hasPermission(user, "requisition", "CREATE");
  const explosionTotal = rows.reduce((s, r) => s + r.budgetValue, 0);

  // Fecha requerida sugerida: inicio de obra si aún no pasó; si no, en una semana (hora de Lima)
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());
  const start = q.startDate?.toISOString().slice(0, 10) ?? null;
  const inAWeek = new Date(`${today}T00:00:00Z`);
  inAWeek.setUTCDate(inAWeek.getUTCDate() + 7);
  const suggestedRequiredDate = start && start >= today ? start : inAWeek.toISOString().slice(0, 10);

  return {
    quote: {
      id: q.id, code: q.code, revision: q.revision, title: q.title, clientName: q.client.businessName, status,
      isLocked: q.isLocked, currency: q.currency as "PEN" | "USD", startDate: q.startDate?.toISOString().slice(0, 10) ?? null,
    },
    rows,
    summary: {
      byCategory: explosion.byCategory,
      pendingByCategory: plan.pendingByCategory,
      explosionTotal,
      /** Costo directo del presupuesto sin la supervisión prorrateada */
      directCost: calc.summary.directCostBase,
      laborHours: explosion.laborHours,
      workingDays: calc.workingDays,
      headcount: calc.workingDays > 0 ? averageHeadcount(explosion.laborHours, calc.workingDays, dailyHours) : null,
    },
    today,
    suggestedRequiredDate,
    canGenerate: mayCreate && REQUISITION_STATUSES.includes(status),
    generateBlockedReason: !mayCreate
      ? "Su rol no puede crear solicitudes de pedido."
      : REQUISITION_STATUSES.includes(status)
        ? null
        : "La SolPed se habilita cuando la cotización es adjudicada. Mientras tanto, la explosión sirve para planificar y cotizar.",
    canCancel: hasPermission(user, "requisition", "UPDATE"),
    requisitions: requisitions.map((p) => ({
      id: p.id,
      number: p.number,
      status: p.status,
      createdAt: p.createdAt.toISOString(),
      requiredDate: p.requiredDate?.toISOString().slice(0, 10) ?? null,
      requestedBy: p.requestedBy.name,
      notes: p.notes,
      total: p.lines.reduce((s, l) => s + l.estimatedTotal.toNumber(), 0),
      lines: p.lines.map((l) => ({
        id: l.id,
        code: l.resource.code,
        name: l.resource.name,
        unit: l.resource.unit.code,
        category: l.category,
        requiredQty: l.requiredQty.toNumber(),
        stockAvailable: l.stockAvailable.toNumber(),
        quantity: l.toPurchaseQty.toNumber(),
        unitPrice: l.unitPrice.toNumber(),
        total: l.estimatedTotal.toNumber(),
      })),
    })),
  };
}
