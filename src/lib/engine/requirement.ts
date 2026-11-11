/**
 * Requerimiento consolidado de recursos (hoja "Requerimiento" de APU.xlsx).
 *
 *   Cantidad(recurso) = Σ_partidas metrado × cantidad APU          (APU!Q = I × Σ metrado)
 *   Personal   HH   = Σ APU + supervisión de GG (cant × incidencia × plazo × jornada)
 *              DH   = HH / jornada
 *              Personas = REDONDEAR.MAS(DH / MAX(1, plazo))
 *   Materiales cantidad requerida (incluye el % de desperdicio del APU)
 *   Equipos    HM = Σ APU (sin las herramientas % m.o.), días-equipo = HM / jornada
 *   Subcontratos cantidad
 *   Logística de GG: cantidad × incidencia × tiempo (viáticos, mobiliario, SSOMA, transporte…)
 *
 * Se deriva del resultado del motor (mismas cantidades que el presupuesto).
 */
import { d, sumD, toNum, ZERO, type Decimal } from "./decimal";
import type { QuoteCalcInput, QuoteCalcResult, ResourceCategory } from "./types";

export interface LaborRequirement {
  resourceId: string;
  /** Horas-hombre de las partidas (APU) */
  apuHours: number;
  /** Horas-hombre del personal de Gastos Generales */
  overheadHours: number;
  hours: number;
  manDays: number;
  headcount: number;
}

export interface QuantityRequirement {
  resourceId: string;
  category: ResourceCategory;
  quantity: number;
  /** Partidas que lo consumen */
  wbsCodes: string[];
}

export interface EquipmentRequirement {
  resourceId: string;
  hours: number;
  days: number;
  wbsCodes: string[];
}

export interface OverheadRequirement {
  overheadId: string;
  description: string;
  /** cantidad × incidencia */
  units: number;
  duration: number;
  /** cantidad × incidencia × tiempo */
  quantity: number;
}

export interface ResourceRequirement {
  dailyHours: number;
  executionDays: number;
  labor: LaborRequirement[];
  materials: QuantityRequirement[];
  equipment: EquipmentRequirement[];
  subcontracts: QuantityRequirement[];
  overhead: OverheadRequirement[];
}

const DAY_BASED = new Set(["DIAS_PLAZO", "DIAS_HABILES"]);

export function computeRequirement(input: QuoteCalcInput, calc: QuoteCalcResult): ResourceRequirement {
  const jornada = d(input.dailyHours);
  const plazo = calc.executionDays ?? calc.workingDays;

  interface Acc { category: ResourceCategory; qty: Decimal; overheadHours: Decimal; codes: Set<string> }
  const acc = new Map<string, Acc>();
  const entry = (resourceId: string, category: ResourceCategory) => {
    let a = acc.get(resourceId);
    if (!a) acc.set(resourceId, (a = { category, qty: ZERO, overheadHours: ZERO, codes: new Set() }));
    return a;
  };

  for (const row of calc.rows) {
    if (!row.apu || row.quantity <= 0 || row.childIds.length > 0) continue;
    for (const line of row.apu.lines) {
      // Las líneas porcentuales (herramientas % m.o.) son un monto, no un insumo físico
      if (line.quantityMode === "PORCENTAJE" || line.quantity === 0) continue;
      const a = entry(line.resourceId, line.category);
      a.qty = a.qty.plus(d(row.quantity).mul(d(line.quantity)));
      a.codes.add(row.code);
    }
  }

  // Personal de GG enlazado a la planilla: HH = cantidad × incidencia × tiempo × jornada
  const overhead: OverheadRequirement[] = [];
  const ggDuration = new Map(calc.overhead.lines.map((l) => [l.id, l.duration] as const));
  for (const item of input.overheadItems) {
    const units = d(item.quantity, 1).mul(d(item.participation, 1));
    const duration = d(ggDuration.get(item.id) ?? 0);
    if (item.resourceId) {
      if (!DAY_BASED.has(item.basis)) continue;
      const hh = units.mul(duration).mul(jornada);
      if (hh.isZero()) continue;
      const a = entry(item.resourceId, "MANO_DE_OBRA");
      a.overheadHours = a.overheadHours.plus(hh);
      continue;
    }
    if (item.nature !== "VARIABLE" || item.isSupervision) continue;
    const qty = units.mul(duration);
    if (qty.lessThanOrEqualTo(0)) continue;
    overhead.push({ overheadId: item.id, description: item.description, units: toNum(units), duration: toNum(duration), quantity: toNum(qty) });
  }

  const labor: LaborRequirement[] = [];
  const materials: QuantityRequirement[] = [];
  const equipment: EquipmentRequirement[] = [];
  const subcontracts: QuantityRequirement[] = [];
  for (const [resourceId, a] of acc) {
    const codes = [...a.codes];
    switch (a.category) {
      case "MANO_DE_OBRA": {
        const hours = a.qty.plus(a.overheadHours);
        const manDays = jornada.isZero() ? ZERO : hours.div(jornada);
        labor.push({
          resourceId,
          apuHours: toNum(a.qty),
          overheadHours: toNum(a.overheadHours),
          hours: toNum(hours),
          manDays: toNum(manDays),
          headcount: toNum(manDays.div(Math.max(1, plazo)).ceil()),
        });
        break;
      }
      case "EQUIPO_HERRAMIENTA":
        equipment.push({ resourceId, hours: toNum(a.qty), days: toNum(jornada.isZero() ? ZERO : a.qty.div(jornada)), wbsCodes: codes });
        break;
      case "MATERIAL":
        materials.push({ resourceId, category: a.category, quantity: toNum(a.qty), wbsCodes: codes });
        break;
      case "SUBCONTRATO":
        subcontracts.push({ resourceId, category: a.category, quantity: toNum(a.qty), wbsCodes: codes });
        break;
    }
  }

  return { dailyHours: toNum(jornada), executionDays: plazo, labor, materials, equipment, subcontracts, overhead };
}

/** Total de horas-hombre del requerimiento (APU + GG). */
export function totalLaborHours(req: ResourceRequirement): number {
  return toNum(sumD(req.labor.map((l) => d(l.hours))));
}
