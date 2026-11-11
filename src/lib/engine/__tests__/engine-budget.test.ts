import { describe, expect, it } from "vitest";
import {
  averageHeadcount,
  buildSCurve,
  calculateQuote,
  compareWbsCodes,
  computeWbs,
  explodeResources,
  nextChildCode,
  planSupply,
  ROUNDING_NONE,
  type QuoteCalcInput,
} from "../apu-engine";
import { OVERHEAD, WBS } from "./fixtures";

const BASE: QuoteCalcInput = {
  dailyHours: 8,
  startDate: "2026-11-09",
  endDate: "2026-11-21",
  weekendMask: "0000001",
  wbs: WBS,
  overheadItems: OVERHEAD,
  markup: { ggMode: "DESAGREGADO", utilityPct: 0.1, igvRate: 0.18 },
};

describe("Códigos WBS", () => {
  it("ordena y genera códigos jerárquicos", () => {
    expect(["01.10.00", "01.02.00", "01.01.05"].sort(compareWbsCodes)).toEqual(["01.01.05", "01.02.00", "01.10.00"]);
    expect(nextChildCode(null, ["01.00.00"])).toBe("02.00.00");
    expect(nextChildCode("01.00.00", ["01.01.00"])).toBe("01.02.00");
    expect(nextChildCode("01.02.00", [])).toBe("01.02.01");
    expect(nextChildCode("01.02.03", [])).toBe("01.02.03.01");
    expect(nextChildCode(null, [])).toBe("01.00.00");
  });

  it("respeta la numeración sin relleno de una cotización importada (01…06 → 07)", () => {
    expect(nextChildCode(null, ["01", "02", "06"])).toBe("07");
    expect(nextChildCode("02", [])).toBe("02.01");
    expect(nextChildCode("02", ["02.01", "02.04"])).toBe("02.05");
    expect(nextChildCode("01.00.00", [])).toBe("01.01.00"); // el padre con relleno manda
  });
});

describe("Árbol WBS", () => {
  it("roll-up de partidas a títulos en orden", () => {
    const r = computeWbs(WBS, 8);
    expect(r.rows.map((x) => x.code)).toEqual(["01.00.00", "01.01.00", "01.02.00"]);
    const [title, cable, tablero] = r.rows;
    expect(cable).toMatchObject({ unitCost: 19.63, total: 4907.5, level: 1 });
    expect(tablero).toMatchObject({ unitCost: 3900, total: 7800 });
    expect(title).toMatchObject({ total: 12707.5, level: 0, laborHours: 92 });
    expect(r.directCostBase).toBe(12707.5);
    expect(r.byCategory).toEqual({ MANO_DE_OBRA: 2040, MATERIAL: 10255, EQUIPO_HERRAMIENTA: 37.5, SUBCONTRATO: 375 });
  });

  it("detecta padres inexistentes y partidas sin APU", () => {
    const r = computeWbs([{ id: "x", parentId: "nope", code: "09.00.00", itemType: "PARTIDA", description: "X", quantity: 1 }], 8);
    expect(r.warnings).toHaveLength(2);
  });

  it("modo sin redondeo (paridad Excel)", () => {
    const r = computeWbs(WBS, 8, ROUNDING_NONE);
    expect(r.rows[1]!.unitCost).toBeCloseTo(19.6288, 10);
  });
});

describe("Cotización completa", () => {
  it("GG desagregados, utilidad e IGV", () => {
    const r = calculateQuote(BASE);
    expect(r.workingDays).toBe(12);
    expect(r.overhead).toMatchObject({ total: 5600, fixed: 500, variable: 5100, supervision: 5100 });
    expect(r.summary).toMatchObject({
      directCost: 12707.5,
      overhead: 5600,
      utility: 1270.75,
      subtotal: 19578.25,
      tax: 3524.09,
      total: 23102.34,
    });
    expect(r.summary.overheadPct).toBeCloseTo(0.440685, 6);
  });

  it("prorrateo de supervisión a partidas", () => {
    const r = calculateQuote({ ...BASE, supervisionAllocation: "PRORRATEO_PARTIDAS" });
    expect(r.summary).toMatchObject({
      directCostBase: 12707.5,
      proratedSupervision: 5100,
      directCost: 17807.5,
      overhead: 500,
      overheadVariable: 0,
      utility: 1780.75,
      total: 23704.14,
    });
    const [title, cable, tablero] = r.rows;
    // 5100 × 4907.5 / 12707.5 = 1969.5652… ; 5100 × 7800 / 12707.5 = 3130.4348… → suma exacta 5100.00
    expect(cable!.proratedSupervision).toBe(1969.57);
    expect(tablero!.proratedSupervision).toBe(3130.43);
    expect(title!.totalWithSupervision).toBe(17807.5);
    expect(cable!.unitCostWithSupervision).toBe(27.51);
  });

  it("GG porcentual y descuento", () => {
    const r = calculateQuote({ ...BASE, markup: { ggMode: "PORCENTAJE", ggPercent: 0.15, utilityPct: 0.1, discountPct: 0.05 } });
    expect(r.summary.overhead).toBe(1906.13);
    // (12707.50 + 1906.13 + 1270.75) × 5 % = 794.219 → 794.22
    expect(r.summary.discount).toBe(794.22);
    expect(r.summary.subtotal).toBe(15090.16);
  });
});

describe("Explosión de insumos", () => {
  const ex = explodeResources(WBS, { quoteDailyHours: 8 });
  const get = (id: string) => ex.lines.find((l) => l.resourceId === id)!;

  it("consolida por recurso (SUMIF)", () => {
    expect(get("MO-OPE")).toMatchObject({ totalQuantity: 52, totalCost: 1300, unitPrice: 25 });
    expect(get("MO-OPE").sources).toHaveLength(2);
    expect(get("MO-AYU")).toMatchObject({ totalQuantity: 40, totalCost: 740 });
    expect(get("EQ-HM")).toMatchObject({ isPercentage: true, totalQuantity: 37.5, totalCost: 37.5 });
    expect(get("MT-NYY")).toMatchObject({ totalQuantity: 262.5, totalCost: 3255 });
    expect(get("SC-MEG")).toMatchObject({ totalQuantity: 2.5, totalCost: 375 });
    expect(ex.laborHours).toBe(92);
    expect(ex.byCategory.MATERIAL).toBe(10255);
  });

  it("aplica precios de lista vigentes", () => {
    const withList = explodeResources(WBS, { quoteDailyHours: 8, priceList: { "MT-NYY": 13 } });
    expect(withList.lines.find((l) => l.resourceId === "MT-NYY")!.totalCost).toBe(3412.5);
  });

  it("stock vs compra requerida", () => {
    const plan = planSupply(ex.lines, { "MT-NYY": { available: 100, onOrder: 50 }, "MT-TAB": { available: 5 } });
    const p = (id: string) => plan.lines.find((l) => l.resourceId === id)!;
    expect(p("MT-NYY")).toMatchObject({ toProcure: 112.5, supplyAction: "COMPRA", procurementCost: 1395 });
    expect(p("MT-TAB")).toMatchObject({ toProcure: 0, supplyAction: "STOCK" });
    expect(p("MO-OPE").supplyAction).toBe("CONTRATACION");
    expect(p("SC-MEG").supplyAction).toBe("SUBCONTRATO");
    expect(averageHeadcount(92, 12, 8)).toBe(0.96);
  });

  it("descuenta lo ya pedido en SolPeds y valoriza al costo de compra", () => {
    // 262.5 m requeridos − 100 en stock = 162.5 a comprar; ya se pidieron 100 → faltan 62.5
    const plan = planSupply(
      ex.lines,
      { "MT-NYY": { available: 100, requested: 100 }, "SC-MEG": { available: 0, requested: 5 } },
      { costPrices: { "MT-NYY": 9.8 } },
    );
    const p = (id: string) => plan.lines.find((l) => l.resourceId === id)!;
    expect(p("MT-NYY")).toMatchObject({ toProcure: 162.5, requested: 100, pending: 62.5, costPrice: 9.8, pendingCost: 612.5 });
    // Pedir de más no genera pendiente negativo
    expect(p("SC-MEG")).toMatchObject({ toProcure: 2.5, pending: 0, pendingCost: 0 });
    // MO y herramientas (% MO) no se gestionan por SolPed
    expect(p("MO-OPE").pending).toBe(0);
    expect(p("EQ-HM")).toMatchObject({ supplyAction: "PORCENTUAL", pending: 0 });
    // Sin costo de lista, se usa el precio del APU
    expect(planSupply(ex.lines, {}).lines.find((l) => l.resourceId === "MT-NYY")).toMatchObject({ costPrice: 12.4, pending: 262.5 });
    expect(plan.pendingByCategory.MATERIAL).toBe(612.5 + p("MT-TAB").pendingCost);
  });
});

describe("Curva S", () => {
  it("PV, EV, AC, SPI y CPI", () => {
    const [pt] = buildSCurve({
      tasks: [{ id: "t", plannedStart: "2026-11-09", plannedEnd: "2026-11-14", budgetCost: 600, plannedQty: 6 }],
      progress: [{ taskId: "t", date: "2026-11-10", executedQty: 2, actualCost: 250 }],
      periods: ["2026-11-11"],
    });
    expect(pt).toMatchObject({ plannedValue: 300, earnedValue: 200, actualCost: 250, plannedPct: 0.5, spi: 0.6667, cpi: 0.8 });
  });
});
