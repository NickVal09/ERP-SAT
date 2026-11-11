/**
 * Arma los datos del libro maestro SAT (sat-workbook.ts) a partir de la entrada
 * y el resultado del motor: lo usan la exportación (excel.service) y las pruebas
 * de paridad. Sin acceso a base de datos.
 */
import { d, toNum } from "@/lib/engine/decimal";
import type { ResourceRequirement } from "@/lib/engine/requirement";
import type {
  ApuQuantityMode,
  OverheadBasis,
  OverheadNature,
  QuoteCalcInput,
  QuoteCalcResult,
  ResourceCategory,
  WbsItemType,
} from "@/lib/engine/types";
import { amountInWords } from "@/lib/fcc/amount-in-words";
import type { SatApuLine, SatItem, SatPersonRow, SatWorkbookData } from "./sat-workbook";

export interface SatSourceLine {
  id: string;
  resourceId: string;
  category: ResourceCategory;
  quantityMode: ApuQuantityMode;
  crew: number | null;
  quantity: number | null;
  wastePct: number;
  percent: number | null;
  percentBase: ResourceCategory | null;
  unitPrice: number;
}

export interface SatSourceNode {
  id: string;
  code: string;
  itemType: WbsItemType;
  description: string;
  unit: string | null;
  quantity: number;
  apu: { dailyOutput: number; equipmentDailyOutput?: number | null; dailyHours?: number | null; lines: SatSourceLine[] } | null;
}

export interface SatSourceOverhead {
  id: string;
  description: string;
  nature: OverheadNature;
  basis: OverheadBasis;
  quantity: number;
  participation: number;
  unitCost: number;
  isSupervision: boolean;
  /** Enum del grupo (SSOMA, VIATICOS…) — define el responsable en el requerimiento */
  group: string;
  groupLabel: string;
  unit: string;
  resourceId: string | null;
}

/** Ficha del recurso tal como está hoy en el maestro. */
export interface SatResourceInfo {
  code: string;
  name: string;
  unit: string;
  discipline: string;
  /** Precio unitario vigente (S/) */
  unitPrice: number;
  person?: Omit<SatPersonRow, "code" | "name">;
  material?: { brand: string | null; model: string | null; category: string | null; baseCost: number; factor: number; general: boolean };
  equipmentType?: string;
  supplier?: string | null;
}

export interface SatSource {
  company: SatWorkbookData["company"];
  logo: SatWorkbookData["logo"];
  quote: Omit<SatWorkbookData["quote"], "currency" | "exchangeRate" | "executionDays" | "dailyHours">;
  params: Pick<SatWorkbookData["params"], "materialMode" | "materialFactor" | "remype">;
  nodes: SatSourceNode[];
  overhead: SatSourceOverhead[];
  input: QuoteCalcInput;
  calc: QuoteCalcResult;
  requirement: ResourceRequirement;
  resources: Map<string, SatResourceInfo>;
  /** Stock disponible para la obra (materiales) */
  stock: Map<string, number>;
  requirementNumber: string;
}

/** Responsable del ítem logístico de GG (columna «RESPONSABLE» de la hoja Requerimiento). */
export function overheadResponsible(group: string, nature: string) {
  if (nature === "FIJO") return "Administración";
  switch (group) {
    case "SSOMA":
      return "SSOMA / Almacén";
    case "EQUIPOS_Y_MOVILIDAD":
      return "Logística / Almacén";
    case "OTROS":
      return "Logística";
    default:
      return "Administración";
  }
}

const q4 = (n: number) => toNum(d(n).toDecimalPlaces(4));

/** «4 und × 16 días» o «global» (detalle del requerimiento de GG). */
export function overheadDetail(o: { units: number; duration: number }, unit: string, basis: OverheadBasis | undefined) {
  if (basis === "GLOBAL") return "global";
  return `${q4(o.units)} ${unit} × ${q4(o.duration)} ${basis === "MESES" ? "meses" : "días"}`;
}

const byCode = (a: { code: string }, b: { code: string }) => a.code.localeCompare(b.code, "es", { numeric: true });
const n = (x: unknown) => (x == null ? 0 : Number(x));

export function satWorkbookData(src: SatSource): SatWorkbookData {
  const { input, calc, requirement: req, resources } = src;
  const info = (id: string) => resources.get(id) ?? { code: "?", name: "Recurso eliminado", unit: "", discipline: "", unitPrice: 0 };
  const nodes = new Map(src.nodes.map((x) => [x.id, x] as const));
  const currency = input.currency ?? "PEN";
  const executionDays = calc.executionDays ?? calc.workingDays;

  // Partidas en el orden del árbol (calc.rows) y líneas de APU
  const lines: SatSourceLine[] = [];
  const items: SatItem[] = calc.rows.map((row) => {
    const node = nodes.get(row.id);
    const leaf = row.childIds.length === 0 && row.itemType === "PARTIDA";
    const apu = leaf && node?.apu ? node.apu : null;
    if (apu) lines.push(...apu.lines);
    return {
      code: row.code,
      description: row.description,
      kind: leaf ? "PARTIDA" : "TITULO",
      level: row.level,
      unit: node?.unit ?? null,
      quantity: row.quantity,
      apu: apu
        ? {
            dailyOutput: n(apu.dailyOutput),
            equipmentDailyOutput: apu.equipmentDailyOutput == null ? null : n(apu.equipmentDailyOutput),
            dailyHours: apu.dailyHours == null ? null : n(apu.dailyHours),
            lines: apu.lines.map(
              (l): SatApuLine => ({
                code: info(l.resourceId).code,
                name: info(l.resourceId).name,
                unit: info(l.resourceId).unit,
                category: l.category,
                mode: l.quantityMode,
                crew: l.crew == null ? null : n(l.crew),
                quantity: l.quantity == null ? null : n(l.quantity),
                wastePct: n(l.wastePct),
                percent: l.percent == null ? null : n(l.percent),
                percentBase: l.percentBase ?? null,
                price: n(l.unitPrice),
              }),
            ),
          }
        : null,
      directCost: leaf && !apu ? row.unitCost : null,
      expected: leaf ? { price: row.unitCostWithSupervision, total: row.totalWithSupervision } : null,
    };
  });

  // Catálogos: solo los recursos que usa la cotización
  const used = (cat: ResourceCategory) => [...new Set(lines.filter((l) => l.category === cat).map((l) => l.resourceId))];
  const laborIds = [...new Set([...used("MANO_DE_OBRA"), ...src.overhead.flatMap((o) => (o.resourceId ? [o.resourceId] : []))])];
  const personnel: SatPersonRow[] = laborIds
    .map((id) => {
      const r = info(id);
      const p = r.person ?? {
        category: "",
        regime: "REGIMEN_GENERAL" as const,
        monthlySalary: 0,
        familyAllowance: 0,
        dailyHours: 8,
        overtimeTier1Hours: 2,
        overtimeTier1Factor: 0.25,
        overtimeTier2Factor: 0.35,
        gratificationBonusRate: 0.09,
        essaludRate: 0.09,
        sctrPensionRate: 0,
        sctrHealthRate: 0,
        lifeInsuranceRate: 0,
        senatiRate: 0,
        eppMonthly: 0,
        eppSpecialMonthly: 0,
        covidMonthly: 0,
        medicalExamMonthly: 0,
        monthlyCost: r.unitPrice * 8 * 30,
        hourlyCost: r.unitPrice,
        dailyCost: r.unitPrice * 8,
      };
      return { code: r.code, name: r.name, ...p };
    })
    .sort(byCode);

  const materials = used("MATERIAL")
    .map((id) => {
      const r = info(id);
      const m = r.material ?? { brand: null, model: null, category: null, baseCost: r.unitPrice, factor: 1, general: false };
      return { code: r.code, name: r.name, brand: m.brand, model: m.model, discipline: r.discipline, category: m.category, unit: r.unit, baseCost: m.baseCost, factor: m.factor, general: m.general };
    })
    .sort(byCode);

  const equipment = used("EQUIPO_HERRAMIENTA")
    .map((id) => {
      const r = info(id);
      const own = lines.filter((l) => l.resourceId === id);
      const pct = own.every((l) => l.quantityMode === "PORCENTAJE") && new Set(own.map((l) => n(l.percent))).size === 1;
      return { code: r.code, name: r.name, type: r.equipmentType ?? "", discipline: r.discipline, unit: r.unit, price: pct ? n(own[0]!.percent) : r.unitPrice, percent: pct };
    })
    .sort(byCode);

  const subcontracts = used("SUBCONTRATO")
    .map((id) => {
      const r = info(id);
      return { code: r.code, name: r.name, supplier: r.supplier ?? null, discipline: r.discipline, unit: r.unit, price: r.unitPrice };
    })
    .sort(byCode);

  const duration = new Map(calc.overhead.lines.map((l) => [l.id, l.duration] as const));
  const ohById = new Map(src.overhead.map((o) => [o.id, o] as const));
  const overhead = src.overhead.map((o) => ({
    id: o.id,
    nature: o.nature,
    groupLabel: o.groupLabel,
    description: o.description,
    unit: o.unit,
    quantity: o.quantity,
    participation: o.participation,
    basis: o.basis,
    duration: duration.get(o.id) ?? 0,
    unitCost: o.unitCost,
    laborCode: o.resourceId ? info(o.resourceId).code : null,
    isSupervision: o.isSupervision,
  }));

  const s = calc.summary;
  const codeOf = (id: string) => info(id).code;
  const record = <T extends { resourceId: string }>(list: T[], value: (x: T) => number) => Object.fromEntries(list.map((x) => [codeOf(x.resourceId), value(x)]));
  const markup = input.markup;
  return {
    company: src.company,
    logo: src.logo,
    quote: { ...src.quote, currency, exchangeRate: calc.offer?.exchangeRate ?? (input.exchangeRate == null ? null : n(input.exchangeRate)), executionDays, dailyHours: n(input.dailyHours) },
    params: {
      ...src.params,
      utilityPct: n(markup.utilityPct),
      ggMode: markup.ggMode,
      ggPercent: n(markup.ggPercent),
      ggRequiredPct: markup.ggRequiredPct == null ? null : n(markup.ggRequiredPct),
      discountPct: n(markup.discountPct),
      applyIgv: markup.applyIgv ?? true,
      igvRate: s.igvRate,
    },
    personnel,
    materials,
    equipment,
    subcontracts,
    items,
    overhead,
    requirement: {
      number: src.requirementNumber,
      personnel: req.labor.map((l) => codeOf(l.resourceId)).sort((a, b) => a.localeCompare(b, "es", { numeric: true })),
      materials: req.materials.map((m) => ({ code: codeOf(m.resourceId), stock: q4(src.stock.get(m.resourceId) ?? 0) })).sort(byCode),
      equipment: req.equipment.map((e) => ({ code: codeOf(e.resourceId), type: info(e.resourceId).equipmentType ?? "" })).sort(byCode),
      subcontracts: req.subcontracts.map((x) => ({ code: codeOf(x.resourceId), supplier: info(x.resourceId).supplier ?? null })).sort(byCode),
      overhead: req.overhead.map((o) => {
        const g = ohById.get(o.overheadId);
        return { overheadId: o.overheadId, detail: overheadDetail(o, g?.unit ?? "und", g?.basis), responsible: overheadResponsible(g?.group ?? "OTROS", g?.nature ?? "VARIABLE") };
      }),
    },
    expected: {
      directCost: s.directCost,
      overhead: s.overhead,
      utility: s.utility,
      discount: s.discount,
      subtotal: s.subtotal,
      tax: s.tax,
      total: s.total,
      factor: calc.offer?.factor ?? 1,
      laborHours: record(req.labor, (l) => l.hours),
      materials: record(req.materials, (m) => m.quantity),
      equipmentHours: record(req.equipment, (e) => e.hours),
      subcontracts: record(req.subcontracts, (x) => x.quantity),
    },
    amountInWords: amountInWords(s.subtotal, currency),
  };
}
