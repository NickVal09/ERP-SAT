/**
 * Entrada del motor que reproduce COT-2026-001 de APU.xlsx (como la cargaría el
 * ERP desde la base de datos). La usan las pruebas del motor y del exportador.
 */
import {
  REMYPE_DEFAULTS,
  remypeLaborCost,
  type ApuLineInput,
  type OverheadItemInput,
  type QuoteCalcInput,
  type WbsNodeInput,
} from "../apu-engine";
import { APU_XLSX } from "./apu-xlsx.fixture";

export const X = APU_XLSX;
export const P = X.params;

export function worker(code: string) {
  const p = X.personal.find((r) => r.code === code)!;
  return remypeLaborCost(
    { monthlySalary: p.salary, dailyHours: p.hours, eppMonthly: p.epp, medicalExamMonthly: 127 },
    { ...REMYPE_DEFAULTS, rmv: P.rmv, familyAllowancePct: P.afPct, ctsFactor: P.cts, gratificationFactor: P.grati },
  );
}

/** Arma la entrada del motor como la cargaría el ERP desde la base de datos. */
export function buildWorkbookQuote(): QuoteCalcInput {
  const price = (section: string, code: string, given: number) => {
    if (section === "MO") return worker(code).hourlyCost;
    if (section === "MAT") return X.materials.find((m) => m.code === code)!.price * P.materialMargin!;
    return given;
  };
  const category = { MO: "MANO_DE_OBRA", MAT: "MATERIAL", EQ: "EQUIPO_HERRAMIENTA", SUB: "SUBCONTRATO" } as const;

  const wbs: WbsNodeInput[] = X.items.map((item, i) => {
    const block = X.blocks.find((b) => b.code === item.code)!;
    const lines: ApuLineInput[] = block.lines.map((l, j) => {
      const base = { id: `${item.code}-${j}`, resourceId: l.code, category: category[l.section as keyof typeof category] };
      if (l.unit === "%m.o.") {
        return { ...base, quantityMode: "PORCENTAJE", percentBase: "MANO_DE_OBRA", percent: l.price, unitPrice: 0 };
      }
      if (l.section === "MO" || (l.section === "EQ" && l.unit === "hm")) {
        return { ...base, quantityMode: "CUADRILLA", crew: l.crew, unitPrice: price(l.section, l.code, l.price) };
      }
      return { ...base, quantityMode: "CANTIDAD_FIJA", quantity: l.qty, wastePct: 0, unitPrice: price(l.section, l.code, l.price) };
    });
    return {
      id: item.code,
      parentId: null,
      code: String(i + 1).padStart(2, "0"),
      itemType: "PARTIDA",
      description: block.description,
      quantity: item.quantity,
      sortOrder: i,
      apu: { dailyOutput: block.moOutput, equipmentDailyOutput: block.eqOutput, lines },
    };
  });

  const overheadItems: OverheadItemInput[] = X.gg
    .filter((g) => g.quantity * g.incidence > 0)
    .map((g) => ({
      id: g.item,
      description: g.description,
      nature: g.fixed ? "FIJO" : "VARIABLE",
      basis: g.time === "PLAZO" ? "DIAS_PLAZO" : "GLOBAL",
      quantity: g.quantity,
      participation: g.incidence,
      duration: g.time === "PLAZO" ? null : g.time,
      unitCost: g.personal ? worker(g.personal).dailyCost : (g.price ?? 0),
      resourceId: g.personal,
    }));

  return {
    method: "SAT_APU",
    dailyHours: P.jornada!,
    executionDays: P.plazo,
    currency: "USD",
    exchangeRate: P.tc,
    wbs,
    overheadItems,
    markup: { ggMode: "DESAGREGADO", ggPercent: 0, utilityPct: P.utility!, discountPct: 0, igvRate: 0.18, applyIgv: true, ggRequiredPct: P.ggRequired },
  };
}
