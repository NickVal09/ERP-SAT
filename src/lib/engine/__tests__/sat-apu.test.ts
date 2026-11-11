/**
 * Paridad del motor (método SAT_APU) con el libro maestro APU.xlsx de SAT INDUSTRIALES:
 * COT-2026-001 (oferta en US$, TC 3.45, % GG exigido 10 %, utilidad 10 %, plazo 16 días)
 * y REQ-2026-001. Los valores esperados son los resultados en caché de Excel.
 */
import { describe, expect, it } from "vitest";
import { calculateQuote, computeRequirement, ggRequiredFactor, remypeLaborCost } from "../apu-engine";
import { APU_XLSX } from "./apu-xlsx.fixture";
import { buildWorkbookQuote, worker } from "./apu-xlsx.quote";

const X = APU_XLSX;
const P = X.params;

describe("Personal — costo REMYPE (hoja Personal)", () => {
  it("reproduce costo mensual, horario y diario de cada trabajador", () => {
    for (const p of X.personal) {
      const c = worker(p.code);
      expect(c.monthlyCost, `${p.code} X`).toBeCloseTo(p.monthly!, 9);
      expect(c.hourlyCost, `${p.code} Y`).toBeCloseTo(p.hourly!, 11);
      expect(c.dailyCost, `${p.code} Z`).toBeCloseTo(p.daily!, 10);
    }
  });

  it("valores de control: P-001 X, P-002 Z, P-014 Y", () => {
    expect(worker("P-001").monthlyCost).toBeCloseTo(7494.805033333334, 9);
    expect(worker("P-002").dailyCost).toBeCloseTo(195.80523444444444, 10);
    expect(worker("P-014").hourlyCost).toBeCloseTo(21.662029305555556, 12);
  });

  it("sobretiempo 25 % / 35 % con jornada extendida (valor hora incluye asignación familiar)", () => {
    const c = remypeLaborCost({ monthlySalary: 3000, dailyHours: 11, familyAllowance: 123 });
    expect(c.overtime25Hours).toBe(2);
    expect(c.overtime35Hours).toBe(1);
    expect(c.overtime25).toBeCloseTo((3123 * 1.25 * 2) / 8, 10);
    expect(c.overtime35).toBeCloseTo((3123 * 1.35 * 1) / 8, 10);
    expect(c.hourlyCost).toBeCloseTo(c.monthlyCost / (30 * 11), 10);
  });
});

describe("Cotización COT-2026-001 — método SAT_APU", () => {
  const input = buildWorkbookQuote();
  const calc = calculateQuote(input);
  const leaves = calc.rows.filter((r) => r.itemType === "PARTIDA");

  it("costo directo de cada APU (Índice APU!D) y CD real K31", () => {
    for (const item of X.items) {
      const row = calc.rows.find((r) => r.id === item.code)!;
      const block = X.blocks.find((b) => b.code === item.code)!;
      expect(row.unitCost, item.code).toBeCloseTo(block.cost!, 9);
      expect(row.total, item.code).toBeCloseTo(item.cost!, 8);
    }
    expect(calc.offer!.realDirectCost).toBeCloseTo(P.K31!, 8);
    expect(calc.offer!.realDirectCost).toBeCloseTo(59019.85070044556, 8);
  });

  it("Gastos Generales: variables, fijos y total I95 (personal × plazo)", () => {
    expect(calc.overhead.variable).toBeCloseTo(8712.083751111111, 8);
    expect(calc.overhead.fixed).toBeCloseTo(269.9, 10);
    expect(calc.offer!.realOverhead).toBeCloseTo(8981.98375111111, 8);
    const sup = calc.overhead.lines.find((l) => l.id === "01.01.02")!;
    expect(sup.duration).toBe(16);
    expect(sup.partial).toBeCloseTo(3132.883751111111, 9);
  });

  it("factor k del GG exigido (K33)", () => {
    expect(calc.offer!.factor).toBeCloseTo(1.0434881745225437, 14);
    expect(ggRequiredFactor(P.K31!, P.I95!, 0.1, 0.1)).toBeCloseTo(P.k!, 14);
    expect(ggRequiredFactor(P.K31!, P.I95!, 0.1, null)).toBe(1);
  });

  it("precios unitarios de oferta en US$ al céntimo (Cotización!I20:I25)", () => {
    for (const item of X.items) {
      const row = leaves.find((r) => r.id === item.code)!;
      expect(row.unitCostWithSupervision, item.code).toBe(item.offerPrice);
    }
    expect(leaves.map((r) => r.unitCostWithSupervision)).toEqual([337.51, 2943.22, 18.26, 18.26, 11.05, 265.77]);
    expect(leaves.map((r) => r.quantity)).toEqual([2, 1, 64, 240, 16, 32]);
  });

  it("resumen: CD J31, GG J32, utilidad J33 y total J34", () => {
    const s = calc.summary;
    expect(s.directCost).toBe(17850.72);
    expect(s.overhead).toBe(1785.07);
    expect(s.utility).toBe(1785.07);
    expect(s.subtotal).toBe(21420.86); // = ROUND(J34, 2) → "SON: VEINTIÚN MIL CUATROCIENTOS VEINTE CON 86/100"
    expect(s.overheadPct).toBe(0.1);
    expect(s.tax).toBe(3855.75);
    expect(s.total).toBe(25276.61);
    // El total de la oferta ≈ total real / TC (la diferencia es solo el redondeo de precios)
    expect(Math.abs(s.subtotal - calc.offer!.realSubtotal / 3.45)).toBeLessThan(1);
    expect(calc.offer!.realSubtotal).toBeCloseTo(73903.81952160122, 7);
  });

  it("sin % GG exigido: k = 1, precio = ROUND(costo / TC, 2) y GG = GG real / TC", () => {
    const c = calculateQuote({ ...input, markup: { ...input.markup, ggRequiredPct: null } });
    expect(c.offer!.factor).toBe(1);
    const r = c.rows.find((x) => x.id === "AP-071")!;
    expect(r.unitCostWithSupervision).toBe(Math.round((1115.880736411111 / 3.45) * 100) / 100);
    expect(c.summary.overhead).toBe(Math.round((8981.98375111111 / 3.45) * 100) / 100);
  });

  it("oferta en soles: TC = 1", () => {
    const c = calculateQuote({ ...input, currency: "PEN" });
    const r = c.rows.find((x) => x.id === "AP-075")!;
    expect(c.offer!.exchangeRate).toBe(1);
    expect(r.unitCostWithSupervision).toBe(Math.round(878.6952023333333 * 1.0434881745225437 * 100) / 100);
  });

  it("no altera el método S10 (redondeo a 2 decimales y sin oferta)", () => {
    const c = calculateQuote({ ...input, method: "S10" });
    expect(c.offer).toBeUndefined();
    expect(c.rows.find((x) => x.id === "AP-072")!.unitCost).toBe(60.38); // 17.33 + 41.53 + 0.65 + 0.87
  });
});

describe("Requerimiento REQ-2026-001", () => {
  const input = buildWorkbookQuote();
  const req = computeRequirement(input, calculateQuote(input));
  const labor = (code: string) => req.labor.find((l) => l.resourceId === code)!;
  const qty = (list: { resourceId: string; quantity: number }[], code: string) => list.find((l) => l.resourceId === code)?.quantity;

  it("personal: HH (APU + supervisión de GG), días-hombre y personas", () => {
    expect(labor("P-002").hours).toBe(128);
    expect(labor("P-002").overheadHours).toBe(128);
    expect(labor("P-014").hours).toBeCloseTo(641.2266666666666, 10);
    expect(labor("P-019").hours).toBe(128);
    expect(labor("P-014").manDays).toBeCloseTo(80.15333333333332, 10);
    expect([labor("P-002").headcount, labor("P-014").headcount, labor("P-019").headcount]).toEqual([1, 6, 1]);
    expect(req.labor).toHaveLength(3);
  });

  it("materiales con su cantidad requerida", () => {
    expect(qty(req.materials, "M-00002")).toBeCloseTo(790, 10);
    expect(qty(req.materials, "M-00083")).toBe(2);
    expect(qty(req.materials, "M-00084")).toBe(304);
    expect(qty(req.materials, "M-00086")).toBe(16);
    expect(qty(req.materials, "M-00089")).toBe(1);
    expect(req.materials).toHaveLength(5);
  });

  it("equipos en horas-máquina y días (sin herramientas % m.o.) y subcontratos", () => {
    expect(req.equipment).toEqual([{ resourceId: "E-00011", hours: 128, days: 16, wbsCodes: ["06"] }]);
    expect(qty(req.subcontracts, "S-00002")).toBe(320);
    expect(qty(req.subcontracts, "S-00003")).toBe(1310);
    expect(qty(req.subcontracts, "S-00004")).toBe(36);
  });

  it("logística de GG: cantidad × incidencia × tiempo", () => {
    const byId = new Map(req.overhead.map((o) => [o.overheadId, o]));
    expect(byId.get("01.03.03")).toMatchObject({ units: 4, duration: 16, quantity: 64 });
    expect(byId.get("01.04.02")!.quantity).toBe(16);
    expect(byId.has("02.02.04")).toBe(false); // GG fijos no van al requerimiento de obra
  });
});
