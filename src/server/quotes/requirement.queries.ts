import "server-only";
import type { Prisma } from "@prisma/client";
import type { prisma } from "@/server/db";
import { calculateQuote, computeRequirement } from "@/lib/engine/apu-engine";
import { d, toNum } from "@/lib/engine/decimal";
import { overheadDetail, overheadResponsible } from "@/lib/export/sat-workbook-data";
import { OWNERSHIP_LABEL } from "@/lib/labels";
import { stockPositions } from "@/server/logistics/supply-plan";
import { loadBudgetSource } from "./budget.queries";

type Db = Prisma.TransactionClient | typeof prisma;

// Requerimiento consolidado de recursos de una revisión: réplica de la hoja
// «Requerimiento» de APU.xlsx (REQ-2026-001), con el stock real del almacén.

export interface RequirementPersonRow {
  resourceId: string;
  code: string;
  name: string;
  unit: string;
  /** Horas-hombre de las partidas (APU) */
  apuHours: number;
  /** Horas-hombre del personal de Gastos Generales (supervisión, SSOMA…) */
  overheadHours: number;
  hours: number;
  manDays: number;
  headcount: number;
}

export interface RequirementMaterialRow {
  resourceId: string;
  code: string;
  name: string;
  unit: string;
  /** Σ metrado × cantidad del APU (con desperdicio) */
  required: number;
  /** Disponible para el proyecto en almacén (físico − reservas de otras OT) */
  stock: number;
  /** Stock físico total en almacenes activos */
  physical: number;
  /** MAX(0, requerido − stock) */
  toBuy: number;
  wbsCodes: string[];
}

export interface RequirementEquipmentRow {
  resourceId: string;
  code: string;
  name: string;
  unit: string;
  hours: number;
  days: number;
  type: string;
  wbsCodes: string[];
}

export interface RequirementSubcontractRow {
  resourceId: string;
  code: string;
  name: string;
  unit: string;
  quantity: number;
  supplier: string | null;
  wbsCodes: string[];
}

export interface RequirementOverheadRow {
  overheadId: string;
  /** Ítem del GG (01.03.03…) */
  item: string;
  description: string;
  unit: string;
  quantity: number;
  /** «4 und × 16 días» o «global» */
  detail: string;
  responsible: string;
}

export interface QuoteRequirementData {
  quote: {
    id: string;
    code: string;
    revision: string;
    title: string;
    status: string;
    clientName: string;
    location: string | null;
    startDate: string | null;
    calcMethod: "S10" | "SAT_APU";
  };
  number: string;
  executionDays: number;
  dailyHours: number;
  personnel: RequirementPersonRow[];
  materials: RequirementMaterialRow[];
  equipment: RequirementEquipmentRow[];
  subcontracts: RequirementSubcontractRow[];
  overhead: RequirementOverheadRow[];
  totals: { hours: number; manDays: number; headcount: number; toBuyLines: number };
}

/** N° de requerimiento: REQ-<año>-<correlativo de la cotización>[-revisión]. */
export function requirementNumber(q: { quoteDate: Date | null; code: string; revision: string; revisionNumber: number }) {
  const year = (q.quoteDate ?? new Date()).getFullYear();
  return `REQ-${year}-${q.code.split("-").pop()}${q.revisionNumber > 0 ? `-${q.revision}` : ""}`;
}

const num = (n: number) => toNum(d(n).toDecimalPlaces(4));
const byCode = <T extends { code: string }>(a: T, b: T) => a.code.localeCompare(b.code, "es", { numeric: true });

/** Requerimiento de una revisión (mismo motor que el presupuesto). */
export async function loadQuoteRequirement(db: Db, quoteId: string): Promise<QuoteRequirementData> {
  const { quote, input } = await loadBudgetSource(db, quoteId);
  const calc = calculateQuote(input);
  const req = computeRequirement(input, calc);

  const ids = [...req.labor, ...req.materials, ...req.equipment, ...req.subcontracts].map((r) => r.resourceId);
  const materialIds = req.materials.map((m) => m.resourceId);
  const [resources, stock, ggItems, client] = await Promise.all([
    db.resource.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        code: true,
        name: true,
        unit: { select: { code: true } },
        equipment: { select: { ownership: true } },
        subcontract: { select: { supplier: { select: { businessName: true } } } },
      },
    }),
    stockPositions(db, quoteId, materialIds),
    db.overheadItem.findMany({
      where: { quoteId },
      orderBy: { sortOrder: "asc" },
      select: { id: true, group: true, nature: true, basis: true, unit: { select: { code: true } } },
    }),
    db.client.findUnique({ where: { id: quote.clientId }, select: { businessName: true } }),
  ]);
  const res = new Map(resources.map((r) => [r.id, r] as const));
  const info = (id: string) => {
    const r = res.get(id);
    return { code: r?.code ?? "?", name: r?.name ?? "Recurso eliminado", unit: r?.unit.code ?? "" };
  };

  const personnel = req.labor
    .map((l) => ({ resourceId: l.resourceId, ...info(l.resourceId), unit: "hh", apuHours: l.apuHours, overheadHours: l.overheadHours, hours: l.hours, manDays: l.manDays, headcount: l.headcount }))
    .sort(byCode);

  const materials = req.materials
    .map((m) => {
      const available = Number(stock.get(m.resourceId)?.available ?? 0);
      return {
        resourceId: m.resourceId,
        ...info(m.resourceId),
        required: m.quantity,
        stock: num(available),
        physical: num(Number(stock.get(m.resourceId)?.physical ?? 0)),
        toBuy: num(Math.max(0, toNum(d(m.quantity).minus(d(available))))),
        wbsCodes: m.wbsCodes,
      };
    })
    .sort(byCode);

  const equipment = req.equipment
    .map((e) => {
      const ownership = res.get(e.resourceId)?.equipment?.ownership;
      return { resourceId: e.resourceId, ...info(e.resourceId), hours: e.hours, days: e.days, type: ownership ? (OWNERSHIP_LABEL[ownership] ?? ownership) : "", wbsCodes: e.wbsCodes };
    })
    .sort(byCode);

  const subcontracts = req.subcontracts
    .map((s) => ({
      resourceId: s.resourceId,
      ...info(s.resourceId),
      quantity: s.quantity,
      supplier: res.get(s.resourceId)?.subcontract?.supplier?.businessName ?? null,
      wbsCodes: s.wbsCodes,
    }))
    .sort(byCode);

  // Ítems de GG numerados como en la hoja Gastos Generales: 01.<grupo>.<n>
  const gg = new Map(ggItems.map((g) => [g.id, g] as const));
  const overhead: RequirementOverheadRow[] = req.overhead.map((o, i) => {
    const g = gg.get(o.overheadId);
    const unit = g?.unit?.code ?? "und";
    return {
      overheadId: o.overheadId,
      item: String(i + 1).padStart(2, "0"),
      description: o.description,
      unit,
      quantity: o.quantity,
      detail: overheadDetail(o, unit, g?.basis),
      responsible: overheadResponsible(g?.group ?? "OTROS", g?.nature ?? "VARIABLE"),
    };
  });

  return {
    quote: {
      id: quote.id,
      code: quote.code,
      revision: quote.revision,
      title: quote.title,
      status: quote.status,
      clientName: client?.businessName ?? "",
      location: quote.location,
      startDate: quote.startDate ? quote.startDate.toISOString().slice(0, 10) : null,
      calcMethod: quote.calcMethod,
    },
    number: requirementNumber(quote),
    executionDays: req.executionDays,
    dailyHours: req.dailyHours,
    personnel,
    materials,
    equipment,
    subcontracts,
    overhead,
    totals: {
      hours: num(personnel.reduce((s, p) => s + p.hours, 0)),
      manDays: num(personnel.reduce((s, p) => s + p.manDays, 0)),
      headcount: personnel.reduce((s, p) => s + p.headcount, 0),
      toBuyLines: materials.filter((m) => m.toBuy > 0).length,
    },
  };
}
