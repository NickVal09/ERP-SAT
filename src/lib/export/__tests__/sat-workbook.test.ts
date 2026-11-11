/**
 * Libro maestro SAT (10 hojas, fórmulas nativas) generado desde COT-2026-001 de
 * APU.xlsx: las fórmulas del libro deben dar al céntimo lo mismo que el motor y
 * que los resultados en caché del archivo original.
 */
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { calculateQuote, computeRequirement, REMYPE_DEFAULTS, type QuoteCalcInput } from "@/lib/engine/apu-engine";
import { buildWorkbookQuote, P, worker, X } from "@/lib/engine/__tests__/apu-xlsx.quote";
import { WorkbookEvaluator, isError } from "../formula-eval";
import { buildSatWorkbook, SAT_SHEETS, type SatWorkbookCheck } from "../sat-workbook";
import { satWorkbookData, type SatResourceInfo, type SatSource } from "../sat-workbook-data";

function source(input: QuoteCalcInput = buildWorkbookQuote(), stock = new Map([["M-00002", 100]])): SatSource {
  const calc = calculateQuote(input);
  const resources = new Map<string, SatResourceInfo>();
  for (const p of X.personal) {
    const c = worker(p.code);
    resources.set(p.code, {
      code: p.code,
      name: p.name,
      unit: "hh",
      discipline: "General",
      unitPrice: c.hourlyCost,
      person: {
        category: p.category,
        regime: "MYPE",
        monthlySalary: p.salary,
        familyAllowance: c.familyAllowance,
        dailyHours: p.hours,
        overtimeTier1Hours: 2,
        overtimeTier1Factor: 0.25,
        overtimeTier2Factor: 0.35,
        gratificationBonusRate: 0.09,
        essaludRate: 0.09,
        sctrPensionRate: 0.0092,
        sctrHealthRate: 0.0077,
        lifeInsuranceRate: 0.005,
        senatiRate: 0.0075,
        eppMonthly: p.epp,
        eppSpecialMonthly: 0,
        covidMonthly: 0,
        medicalExamMonthly: 127,
        monthlyCost: c.monthlyCost,
        hourlyCost: c.hourlyCost,
        dailyCost: c.dailyCost,
      },
    });
  }
  for (const m of X.materials) {
    resources.set(m.code, {
      code: m.code,
      name: m.name,
      unit: m.unit,
      discipline: "Mecánica",
      unitPrice: m.price * 1.3,
      material: { brand: null, model: null, category: null, baseCost: m.price, factor: 1.3, general: true },
    });
  }
  for (const e of X.equipment) resources.set(e.code, { code: e.code, name: e.name, unit: e.unit, discipline: "General", unitPrice: e.price, equipmentType: "Alquilado" });
  for (const s of X.subcontracts) resources.set(s.code, { code: s.code, name: s.name, unit: s.unit, discipline: "General", unitPrice: s.price, supplier: "Proveedor demo" });

  const gg = new Map<string, (typeof X.gg)[number]>(X.gg.map((g) => [g.item, g]));
  return {
    company: { legalName: "SAT INDUSTRIALES S.A.C.", ruc: "20600000001", address: "Piura", phone: "999 999 999", email: "ventas@example.com", website: "" },
    logo: null,
    quote: {
      code: P.quoteCode,
      revision: "00",
      title: P.project,
      clientName: P.client,
      clientRuc: "20100000001",
      contact: null,
      location: P.location,
      quoteDate: "2026-01-15",
      validityDays: 15,
      startDate: "2026-02-01",
      owner: { name: "Ventas SAT", title: "Ingeniero de costos" },
      terms: { scope: "Suministro y montaje", paymentTerms: "Crédito 30 días", deliveryTerms: null, warrantyTerms: "6 meses", exclusions: "Obras civiles", notes: null },
    },
    params: { materialMode: "FACTOR_UNICO", materialFactor: 1.3, remype: { ...REMYPE_DEFAULTS } },
    nodes: input.wbs.map((w) => ({
      id: w.id,
      code: w.code,
      itemType: w.itemType,
      description: w.description,
      unit: "und",
      quantity: Number(w.quantity),
      apu: w.apu
        ? {
            dailyOutput: Number(w.apu.dailyOutput),
            equipmentDailyOutput: w.apu.equipmentDailyOutput == null ? null : Number(w.apu.equipmentDailyOutput),
            dailyHours: w.apu.dailyHours == null ? null : Number(w.apu.dailyHours),
            lines: w.apu.lines.map((l) => ({
              id: l.id,
              resourceId: l.resourceId,
              category: l.category,
              quantityMode: l.quantityMode,
              crew: l.crew == null ? null : Number(l.crew),
              quantity: l.quantity == null ? null : Number(l.quantity),
              wastePct: Number(l.wastePct ?? 0),
              percent: l.percent == null ? null : Number(l.percent),
              percentBase: l.percentBase ?? null,
              unitPrice: Number(l.unitPrice),
            })),
          }
        : null,
    })),
    overhead: input.overheadItems.map((o) => ({
      id: o.id,
      description: o.description,
      nature: o.nature,
      basis: o.basis,
      quantity: Number(o.quantity ?? 1),
      participation: Number(o.participation ?? 1),
      unitCost: Number(o.unitCost),
      isSupervision: o.isSupervision ?? false,
      group: "OTROS",
      groupLabel: gg.get(o.id)!.group,
      unit: gg.get(o.id)!.unit,
      resourceId: o.resourceId ?? null,
    })),
    input,
    calc,
    requirement: computeRequirement(input, calc),
    resources,
    stock,
    requirementNumber: "REQ-2026-001",
  };
}

const failures = (checks: SatWorkbookCheck[]) => checks.filter((c) => !c.ok).map((c) => `${c.label}: esperado ${c.expected}, libro ${c.actual}`);

/** Recalcula cada fórmula del libro leído y la compara con su resultado en caché. */
function audit(wb: ExcelJS.Workbook) {
  const ev = new WorkbookEvaluator(wb);
  const bad: string[] = [];
  let formulas = 0;
  wb.eachSheet((ws) =>
    ws.eachRow((row) =>
      row.eachCell((cell) => {
        if (cell.type !== ExcelJS.ValueType.Formula) return;
        formulas++;
        const now = ev.value(ws.name, cell.address);
        // cell.result (no cell.value: su copia omite un resultado 0); las fechas vuelven como Date
        const raw = cell.result as unknown;
        const cached = raw instanceof Date ? raw.getTime() / 86_400_000 + 25_569 : (raw ?? "");
        const same =
          typeof now === "number" && typeof cached === "number"
            ? Math.abs(now - cached) <= 1e-9 * Math.max(1, Math.abs(now))
            : isError(now)
              ? isError(cached) && (cached as { error: string }).error === now.error
              : (now ?? "") === cached;
        if (!same) bad.push(`${ws.name}!${cell.address}: caché ${JSON.stringify(cached)} ≠ ${JSON.stringify(now)}`);
      }),
    ),
  );
  return { formulas, bad, ev };
}

async function readBack(bytes: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  return wb;
}

describe("Libro maestro SAT (exceljs, fórmulas nativas)", async () => {
  const data = satWorkbookData(source());
  const { bytes, checks } = await buildSatWorkbook(data);
  const wb = await readBack(bytes);
  const { formulas, bad, ev } = audit(wb);
  const val = (sheet: string, addr: string) => ev.value(sheet, addr);

  it("tiene exactamente las 10 hojas, en orden (Listas oculta)", () => {
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "Cotización",
      "Requerimiento",
      "Personal",
      "Materiales",
      "Equipos",
      "Subcontratos",
      "Índice APU",
      "APU",
      "Gastos Generales",
      "Listas",
    ]);
    expect(SAT_SHEETS).toHaveLength(10);
    expect(wb.getWorksheet("Listas")!.state).toBe("hidden");
  });

  it("las fórmulas del libro coinciden con el motor del ERP al céntimo", () => {
    expect(failures(checks)).toEqual([]);
    expect(checks.length).toBeGreaterThan(20);
  });

  it("cada fórmula guarda su resultado (auditoría sin diferencias tras leer el archivo)", () => {
    expect(formulas).toBeGreaterThan(300);
    expect(bad).toEqual([]);
  });

  it("Cotización: precios unitarios en US$ y totales de APU.xlsx", () => {
    expect([20, 21, 22, 23, 24, 25].map((r) => val("Cotización", `I${r}`))).toEqual([337.51, 2943.22, 18.26, 18.26, 11.05, 265.77]);
    const ws = wb.getWorksheet("Cotización")!;
    const rowOf = (label: string) => {
      let found = 0;
      ws.eachRow((row, n) => {
        const f = ws.getCell(`F${n}`).value;
        if (!found && typeof f === "string" && f === label) found = n;
        void row;
      });
      return found;
    };
    const cd = rowOf("COSTO DIRECTO");
    expect(val("Cotización", `J${cd}`)).toBe(17850.72);
    expect(val("Cotización", `K${cd}`)).toBeCloseTo(P.K31!, 8);
    expect(val("Cotización", `J${cd + 1}`)).toBe(1785.07);
    expect(val("Cotización", `J${cd + 2}`)).toBe(1785.07);
    expect(val("Cotización", `K${cd + 2}`)).toBeCloseTo(P.k!, 14);
    expect(val("Cotización", `J${rowOf("TOTAL (SIN IGV)")}`)).toBe(21420.86);
    expect(val("Cotización", `J${rowOf("TOTAL (INCLUIDO IGV)")}`)).toBe(25276.61);
    expect(val("Gastos Generales", "C8")).toBe(3.45);
    expect(val("Listas", "Q3")).toBe("SON: VEINTIÚN MIL CUATROCIENTOS VEINTE CON 86/100 DÓLARES AMERICANOS");
  });

  it("Personal: costo REMYPE por fórmula (hora y día)", () => {
    const ws = wb.getWorksheet("Personal")!;
    const rows = new Map<string, number>();
    ws.eachRow((_, n) => {
      const code = ws.getCell(`A${n}`).value;
      if (typeof code === "string" && /^P-\d+$/.test(code)) rows.set(code, n);
    });
    expect([...rows.keys()]).toEqual(["P-002", "P-014", "P-019"]);
    expect(val("Personal", `Y${rows.get("P-014")}`)).toBeCloseTo(21.662029305555556, 12);
    expect(val("Personal", `Z${rows.get("P-002")}`)).toBeCloseTo(195.80523444444444, 11);
    expect(String((ws.getCell(`L${rows.get("P-014")}`).value as { formula: string }).formula)).toMatch(/\$D\$\d+\*\(\(D\d+\+J\d+\)/);
  });

  it("Requerimiento: HH, materiales con stock y por comprar, equipos y subcontratos", () => {
    const ws = wb.getWorksheet("Requerimiento")!;
    const row = new Map<string, number>();
    ws.eachRow((_, n) => {
      const code = ws.getCell(`B${n}`).value;
      if (typeof code === "string" && /^[PMES]-\d+$/.test(code)) row.set(code, n);
    });
    const h = (code: string) => val("Requerimiento", `H${row.get(code)}`) as number;
    expect(h("P-002")).toBe(128);
    expect(h("P-014")).toBeCloseTo(641.2266666666666, 9);
    expect(h("P-019")).toBeCloseTo(128, 9);
    expect(["P-002", "P-014", "P-019"].map((c) => val("Requerimiento", `J${row.get(c)}`))).toEqual([1, 6, 1]);
    expect(h("M-00002")).toBeCloseTo(790, 9);
    expect(val("Requerimiento", `J${row.get("M-00002")}`)).toBeCloseTo(690, 9); // 790 − 100 en stock
    expect([h("M-00083"), h("M-00084"), h("M-00086"), h("M-00089")]).toEqual([2, 304, 16, 1]);
    expect(h("E-00011")).toBeCloseTo(128, 9);
    expect(val("Requerimiento", `I${row.get("E-00011")}`)).toBeCloseTo(16, 9);
    expect([h("S-00002"), h("S-00003"), h("S-00004")]).toEqual([320, 1310, 36]);
  });

  it("Índice APU con hipervínculos y bloques APU con rendimientos M.O. / E.Q.", () => {
    const idx = wb.getWorksheet("Índice APU")!;
    const link = idx.getCell("E6").value as { formula: string };
    expect(link.formula).toMatch(/^HYPERLINK\("#'APU'!A\d+","Ir ›"\)$/);
    const apu = wb.getWorksheet("APU")!;
    let rend = 0;
    apu.eachRow((_, n) => {
      if (apu.getCell(`A${n}`).value === "Rendimiento") {
        rend++;
        expect(apu.getCell(`C${n}`).value).toBe("M.O.");
        expect(apu.getCell(`E${n}`).value).toBe("E.Q.");
      }
    });
    expect(rend).toBe(6);
    expect(val("Índice APU", "D6")).toBeCloseTo(1115.880736411111, 9);
  });

  it("colores corporativos SAT en los encabezados", () => {
    const fill = wb.getWorksheet("Cotización")!.getCell("A19").fill as ExcelJS.FillPattern;
    expect(fill.fgColor?.argb).toBe("FF089091");
    const gg = wb.getWorksheet("Gastos Generales")!;
    let brown = false;
    gg.eachRow((_, n) => {
      const f = gg.getCell(`A${n}`).fill as ExcelJS.FillPattern | undefined;
      if (f?.fgColor?.argb === "FF7B5957") brown = true;
    });
    expect(brown).toBe(true);
  });
});

describe("Libro maestro SAT — variantes", () => {
  it("en soles, sin % GG exigido, con descuento: fórmulas = motor", async () => {
    const base = buildWorkbookQuote();
    const input: QuoteCalcInput = { ...base, currency: "PEN", exchangeRate: null, markup: { ...base.markup, ggRequiredPct: null, discountPct: 0.05 } };
    const { bytes, checks } = await buildSatWorkbook(satWorkbookData(source(input)));
    expect(failures(checks)).toEqual([]);
    const { bad } = audit(await readBack(bytes));
    expect(bad).toEqual([]);
  });

  it("jornada propia de una partida: su bloque APU la muestra y las cantidades la usan", async () => {
    const base = buildWorkbookQuote();
    const target = base.wbs.at(-1)!;
    const input: QuoteCalcInput = { ...base, wbs: base.wbs.map((n) => (n.id === target.id ? { ...n, apu: { ...n.apu!, dailyHours: 10 } } : n)) };
    const { bytes, checks } = await buildSatWorkbook(satWorkbookData(source(input)));
    expect(failures(checks)).toEqual([]);
    const back = await readBack(bytes);
    const { bad, ev } = audit(back);
    expect(bad).toEqual([]);
    const apu = back.getWorksheet("APU")!;
    expect(apu.getCell("C7").value).toBe(8); // JORNADA general de la cotización
    const rendRows: number[] = [];
    apu.eachRow((_, n) => {
      if (apu.getCell(`A${n}`).value === "Rendimiento") rendRows.push(n);
    });
    const hours = rendRows.map((n) => apu.getCell(`H${n}`).value);
    // Las 5 primeras heredan la jornada (fórmula =$C$7); la última tiene 10 h propias
    expect(hours.slice(0, -1).every((h) => (h as { formula?: string }).formula === "$C$7")).toBe(true);
    expect(hours.at(-1)).toBe(10);
    // Primera línea de mano de obra del último bloque: cantidad = cuadrilla × $H$(jornada del bloque) ÷ rendimiento M.O.
    const last = rendRows.at(-1)!;
    let qtyRow = 0;
    apu.eachRow((_, n) => {
      const f = (apu.getCell(`I${n}`).value as { formula?: string } | null)?.formula ?? "";
      if (!qtyRow && n > last && f.includes(`$H$${last}/$D$${last}`)) qtyRow = n;
    });
    expect(qtyRow).toBeGreaterThan(0);
    const calc = calculateQuote(input);
    const firstLabor = target.apu!.lines.find((l) => l.category === "MANO_DE_OBRA" && l.quantityMode === "CUADRILLA")!;
    const engineQty = calc.rows.find((r) => r.id === target.id)!.apu!.lines.find((l) => l.id === firstLabor.id)!.quantity;
    expect(apu.getCell(`H${qtyRow}`).value).toBe(firstLabor.crew);
    expect(Number(ev.value("APU", `I${qtyRow}`))).toBeCloseTo(engineQty, 9);
    expect(engineQty).toBeCloseTo(((firstLabor.crew as number) * 10) / (target.apu!.dailyOutput as number), 12);
  });

  it("GG como % del costo directo y sin IGV", async () => {
    const base = buildWorkbookQuote();
    const input: QuoteCalcInput = { ...base, overheadItems: [], markup: { ...base.markup, ggMode: "PORCENTAJE", ggPercent: 0.12, applyIgv: false } };
    const { checks } = await buildSatWorkbook(satWorkbookData(source(input)));
    expect(failures(checks)).toEqual([]);
  });
});
