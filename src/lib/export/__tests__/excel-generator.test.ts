import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { calculateQuote, explodeResources, RESOURCE_CATEGORIES, type QuoteCalcInput, type ResourceCategory } from "@/lib/engine/apu-engine";
import { OVERHEAD, WBS } from "@/lib/engine/__tests__/fixtures";
import { buildBudgetXlsx, MONEY_FORMAT, XLSX_SHEETS, type BudgetXlsxData, type XlsxRequirement } from "../excel-generator";
import { excelRound, WorkbookEvaluator } from "./formula-eval";

const NAMES: Record<string, [string, string, string | null]> = {
  "MO-OPE": ["Operario electricista", "hh", "Operario"],
  "MO-AYU": ["Ayudante", "hh", "Ayudante"],
  "EQ-HM": ["Herramientas manuales", "%MO", null],
  "MT-NYY": ["Cable NYY 3×10 mm²", "m", null],
  "SC-MEG": ["Prueba de megado", "glb", null],
  "MT-TAB": ["Tablero general", "und", null],
};

/** Mismo mapeo que excel.service, sobre los datos de prueba del motor. */
function toXlsxData(input: QuoteCalcInput, extra: { prorate?: boolean; currency?: "PEN" | "USD" } = {}): BudgetXlsxData {
  const calc = calculateQuote(input);
  const ex = explodeResources(input.wbs, { quoteDailyHours: input.dailyHours });
  const src = new Map(input.wbs.map((n) => [n.id, n]));
  // Cantidad neta de materiales = Σ metrado × cantidad base (sin desperdicio)
  const net = new Map<string, number>();
  for (const row of calc.rows) {
    for (const l of row.apu?.lines ?? []) {
      const s = src.get(row.id)!.apu!.lines.find((x) => x.id === l.id)!;
      if (l.category === "MATERIAL" && l.quantityMode === "CANTIDAD_FIJA") net.set(l.resourceId, (net.get(l.resourceId) ?? 0) + row.quantity * Number(s.quantity ?? 0));
    }
  }
  const requirements = Object.fromEntries(RESOURCE_CATEGORIES.map((c) => [c, [] as XlsxRequirement[]])) as Record<ResourceCategory, XlsxRequirement[]>;
  for (const l of ex.lines) {
    const [name, unit, group] = NAMES[l.resourceId] ?? ["?", "?", null];
    requirements[l.category].push({
      code: l.resourceId, name, unit, quantity: l.totalQuantity, unitPrice: l.unitPrice, total: l.totalCost, sources: l.sources.map((s) => s.code).join(", "),
      group: l.category === "EQUIPO_HERRAMIENTA" ? "Herramienta menor" : group,
      netQuantity: l.category === "MATERIAL" ? (net.get(l.resourceId) ?? null) : null,
    });
  }
  return {
    company: { legalName: "SAT INDUSTRIALES S.A.C.", ruc: "20539249640", area: "Área de Ingeniería", address: "Piura", signatoryName: "", signatoryTitle: "" },
    logo: null,
    quote: {
      code: "SAT-26-PE-9999", revision: "A", title: "Prueba", status: "Aprobada", clientName: "Cliente", clientRuc: "20600000005", contact: "Ing. Ana Ruiz — Jefa de mantenimiento",
      location: "Planta Paita", discipline: "Eléctrica", currency: extra.currency ?? "PEN", quoteDate: "2026-11-08", validityDays: 15, executionDays: 12, workingDays: calc.workingDays, dailyHours: 8,
      startDate: "2026-11-09", endDate: "2026-11-21", owner: { name: "Usuario Comercial", title: "Ejecutivo comercial" },
      terms: { scope: "Suministro e instalación.\nPruebas y puesta en marcha.", paymentTerms: "Crédito 30 días", deliveryTerms: null, warrantyTerms: "12 meses", exclusions: null, notes: null },
    },
    rows: calc.rows.map((row) => {
      const s = src.get(row.id)!;
      const lines = new Map((s.apu?.lines ?? []).map((l) => [l.id, l]));
      const leaf = row.childIds.length === 0;
      return {
        id: row.id, childIds: row.childIds, code: row.code, description: row.description, itemType: row.itemType, level: row.level,
        unit: row.itemType === "PARTIDA" ? "und" : null, quantity: row.quantity, unitCost: row.unitCost, total: row.total, byCategory: row.byCategory,
        directPrice: leaf && row.itemType === "PARTIDA" && !row.apu && s.directUnitPrice != null,
        apu:
          leaf && row.apu && s.apu
            ? {
                dailyOutput: Number(s.apu.dailyOutput), dailyHours: Number(s.apu.dailyHours ?? 8), unitCost: row.apu.unitCost, byCategory: row.apu.byCategory,
                lines: row.apu.lines.map((l) => {
                  const li = lines.get(l.id)!;
                  return {
                    code: li.resourceId, name: NAMES[li.resourceId]![0], unit: NAMES[li.resourceId]![1], category: l.category, quantityMode: l.quantityMode,
                    crew: li.crew == null ? null : Number(li.crew), baseQuantity: li.quantity == null ? null : Number(li.quantity), wastePct: Number(li.wastePct ?? 0),
                    percent: li.percent == null ? null : Number(li.percent), percentBase: li.percentBase ?? null, quantity: l.quantity, unitPrice: l.unitPrice, partial: l.partial,
                  };
                }),
              }
            : null,
      };
    }),
    markup: {
      ggMode: input.markup.ggMode, ggPercent: Number(input.markup.ggPercent ?? 0), utilityPct: Number(input.markup.utilityPct),
      discountPct: Number(input.markup.discountPct ?? 0), igvRate: Number(input.markup.igvRate ?? 0.18), applyIgv: input.markup.applyIgv ?? true,
    },
    prorate: extra.prorate ?? false,
    overhead: calc.overhead.lines.map((l) => {
      const o = input.overheadItems.find((x) => x.id === l.id)!;
      return {
        group: l.isSupervision ? "Personal técnico" : "Seguros y fianzas", description: l.description, nature: l.nature, basis: o.basis, quantity: Number(o.quantity ?? 1),
        participation: Number(o.participation ?? 1), duration: l.duration, unitCost: Number(o.unitCost), partial: l.partial, isSupervision: l.isSupervision,
      };
    }),
    summary: calc.summary,
    requirements,
  };
}

const BASE: QuoteCalcInput = {
  dailyHours: 8,
  startDate: "2026-11-09",
  endDate: "2026-11-21",
  weekendMask: "0000001",
  wbs: [
    ...WBS,
    { id: "p3", parentId: "t1", code: "01.03.00", itemType: "PARTIDA", description: "Pruebas (precio directo)", quantity: 3, sortOrder: 3, directUnitPrice: 123.45 },
    { id: "t2", parentId: null, code: "02.00.00", itemType: "TITULO", description: "Gestión documentaria", quantity: 0, sortOrder: 2 },
    { id: "p4", parentId: "t2", code: "02.01.00", itemType: "PARTIDA", description: "Dossier de calidad", quantity: 1, sortOrder: 1, directUnitPrice: 450 },
  ],
  overheadItems: OVERHEAD,
  markup: { ggMode: "DESAGREGADO", utilityPct: 0.1, igvRate: 0.18 },
};

const PORCENTAJE: QuoteCalcInput = { ...BASE, markup: { ggMode: "PORCENTAJE", ggPercent: 0.12, utilityPct: 0.08, discountPct: 0.03, igvRate: 0.18 } };

async function roundTrip(data: BudgetXlsxData) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await buildBudgetXlsx(data)) as unknown as ArrayBuffer);
  return wb;
}

/** Celda con fórmula en la fila cuya etiqueta empieza con `label`. */
function cellByLabel(wb: ExcelJS.Workbook, sheet: string, label: string) {
  const ws = wb.getWorksheet(sheet)!;
  let found: string | null = null;
  ws.eachRow((row) =>
    row.eachCell((cell) => {
      if (!found && typeof cell.value === "string" && cell.value.startsWith(label)) {
        row.eachCell((c) => {
          if (!found && c.value && typeof c.value === "object" && "formula" in c.value) found = c.address;
        });
      }
    }),
  );
  if (!found) throw new Error(`No se encontró la fila «${label}» en ${sheet}`);
  return found as string;
}

function formulasOf(ws: ExcelJS.Worksheet) {
  const out: string[] = [];
  ws.eachRow((row) =>
    row.eachCell((c) => {
      const v = c.value as unknown;
      if (v && typeof v === "object" && "formula" in v) out.push(String((v as { formula: string }).formula));
    }),
  );
  return out;
}

const SHEETS = [XLSX_SHEETS.summary, XLSX_SHEETS.breakdown, XLSX_SHEETS.apu, XLSX_SHEETS.labor, XLSX_SHEETS.material, XLSX_SHEETS.equipment, XLSX_SHEETS.subcontract];

describe("Excel del presupuesto (exceljs)", () => {
  it("excelRound replica ROUND de Excel", () => {
    expect(excelRound(2.675, 2)).toBe(2.68);
    expect(excelRound(-2.675, 2)).toBe(-2.68);
    expect(excelRound(0.1 * 3, 4)).toBe(0.3);
    expect(excelRound(1234.5, 0)).toBe(1235);
    expect(excelRound(3.637978807091713e-12, 2)).toBe(0);
    expect(excelRound(24416.430000000004 - 24416.43, 2)).toBe(0);
  });

  it.each([
    ["GG desagregados", BASE, {}],
    ["GG desagregados con prorrateo de supervisión", { ...BASE, supervisionAllocation: "PRORRATEO_PARTIDAS" as const }, { prorate: true }],
    ["GG porcentual con descuento", PORCENTAJE, {}],
    ["sin IGV", { ...BASE, markup: { ...BASE.markup, applyIgv: false } }, {}],
    ["en dólares", BASE, { currency: "USD" as const }],
  ])("%s: las fórmulas recalculan los montos del ERP", async (_name, input, extra) => {
    const data = toXlsxData(input, extra);
    const wb = await roundTrip(data);
    expect(wb.worksheets.map((w) => w.name)).toEqual(input.markup.ggMode === "DESAGREGADO" ? [...SHEETS, XLSX_SHEETS.overhead] : SHEETS);

    const ev = new WorkbookEvaluator(wb);
    const { formulas, mismatches } = ev.audit();
    expect(formulas).toBeGreaterThan(60);
    expect(mismatches).toEqual([]);
    expect(ev.value(XLSX_SHEETS.summary, cellByLabel(wb, XLSX_SHEETS.summary, "Diferencia vs. ERP"))).toBeCloseTo(0, 6);
    expect(ev.value(XLSX_SHEETS.summary, cellByLabel(wb, XLSX_SHEETS.summary, "TOTAL GENERAL"))).toBeCloseTo(data.summary.total, 6);
  });

  it("Resumen FCC: cabecera institucional, bloque del cliente y condiciones de la oferta", async () => {
    const ws = (await roundTrip(toXlsxData(BASE))).getWorksheet(XLSX_SHEETS.summary)!;
    const texts: string[] = [];
    ws.eachRow((row) => row.eachCell((c) => typeof c.value === "string" && texts.push(c.value)));
    for (const t of ["SAT INDUSTRIALES S.A.C.", "RESUMEN DE CANTIDADES Y COSTOS (FCC)", "Cliente:", "RUC:", "Atención:", "Proyecto / Obra:", "Lugar / Planta:", "Fecha:", "Validez de la oferta:", "Plazo de ejecución:", "Moneda:"]) {
      expect(texts).toContain(t);
    }
    for (const t of ["ALCANCE", "CONDICIONES COMERCIALES", "FORMA DE PAGO", "GARANTÍA", "EXCLUSIONES"]) expect(texts).toContain(t);
    expect(texts).toContain("Ing. Ana Ruiz — Jefa de mantenimiento");
    expect(texts.some((t) => t.startsWith("SON: "))).toBe(true);
    // Sin exclusiones registradas, la sección lo indica en vez de quedar vacía
    expect(texts).toContain("No especificado en la cotización.");
  });

  it("Resumen: actividades enlazan al Desagregado y el P.U. del Desagregado al APU", async () => {
    const wb = await roundTrip(toXlsxData(BASE));
    expect(formulasOf(wb.getWorksheet(XLSX_SHEETS.summary)!).filter((x) => /^'Desagregado'!\$G\$\d+$/.test(x))).toHaveLength(2);
    expect(formulasOf(wb.getWorksheet(XLSX_SHEETS.breakdown)!).some((x) => /^'APU'!\$J\$\d+$/.test(x))).toBe(true);
    // GG desagregados: el monto viene de la hoja GG.GG. y el % es GG ÷ CD
    expect(formulasOf(wb.getWorksheet(XLSX_SHEETS.summary)!).some((x) => /^'GG\.GG\.'!\$J\$\d+$/.test(x))).toBe(true);
  });

  it("GG porcentual: Gastos generales = ROUND(Costo directo × %GG)", async () => {
    const wb = await roundTrip(toXlsxData(PORCENTAJE));
    const ev = new WorkbookEvaluator(wb);
    const gg = cellByLabel(wb, XLSX_SHEETS.summary, "Gastos generales");
    const formula = (wb.getWorksheet(XLSX_SHEETS.summary)!.getCell(gg).value as { formula: string }).formula;
    expect(formula).toMatch(/^ROUND\(G\d+\*F\d+,2\)$/);
    expect(ev.value(XLSX_SHEETS.summary, gg)).toBeCloseTo(calculateQuote(PORCENTAJE).summary.overhead, 6);
  });

  it("formato de moneda S/ y $", async () => {
    for (const currency of ["PEN", "USD"] as const) {
      const wb = await roundTrip(toXlsxData(BASE, { currency }));
      const total = cellByLabel(wb, XLSX_SHEETS.summary, "TOTAL GENERAL");
      expect(wb.getWorksheet(XLSX_SHEETS.summary)!.getCell(total).numFmt).toBe(MONEY_FORMAT[currency]);
    }
  });

  it("Req. Materiales: cantidad neta + desperdicio = cantidad total", async () => {
    const wb = await roundTrip(toXlsxData(BASE));
    const ws = wb.getWorksheet(XLSX_SHEETS.material)!;
    const ev = new WorkbookEvaluator(wb);
    let checked = 0;
    ws.eachRow((row, n) => {
      if (row.getCell(2).value === "MT-NYY") {
        // 250 m × 1 m/m = 250 netos; con 5 % de desperdicio = 262.5
        expect(row.getCell(5).value).toBe(250);
        expect(ev.value(XLSX_SHEETS.material, `F${n}`)).toBeCloseTo(12.5, 6);
        expect(row.getCell(7).value).toBeCloseTo(262.5, 6);
        expect(ev.value(XLSX_SHEETS.material, `H${n}`)).toBeCloseTo(0.05, 6);
        checked++;
      }
    });
    expect(checked).toBe(1);
  });

  it("Req. Personal: HH por categoría laboral suman el total de HH", async () => {
    const wb = await roundTrip(toXlsxData(BASE));
    const ev = new WorkbookEvaluator(wb);
    const total = ev.value(XLSX_SHEETS.labor, cellByLabel(wb, XLSX_SHEETS.labor, "TOTAL HORAS HOMBRE")) as number;
    // Filas del resumen por categoría: la etiqueta ocupa la columna B (las del detalle llevan el código)
    const rowOf = (label: string) => {
      let at = 0;
      wb.getWorksheet(XLSX_SHEETS.labor)!.eachRow((row, n) => {
        if (row.getCell(2).value === label) at = n;
      });
      return at;
    };
    const byCat = ["Operario", "Ayudante"].map((c) => ev.value(XLSX_SHEETS.labor, `F${rowOf(c)}`) as number);
    expect(total).toBeGreaterThan(0);
    expect(byCat[0]! + byCat[1]!).toBeCloseTo(total, 6);
  });

  it("hojas Req.: concilian con el Desagregado (la diferencia es solo redondeo)", async () => {
    const data = toXlsxData(BASE);
    const wb = await roundTrip(data);
    const ev = new WorkbookEvaluator(wb);
    for (const sheet of [XLSX_SHEETS.labor, XLSX_SHEETS.material, XLSX_SHEETS.equipment, XLSX_SHEETS.subcontract]) {
      const desag = cellByLabel(wb, sheet, "Costo de ");
      expect((wb.getWorksheet(sheet)!.getCell(desag).value as { formula: string }).formula).toMatch(/^'Desagregado'!\$[H-K]\$\d+$/);
      const diff = ev.value(sheet, cellByLabel(wb, sheet, "Diferencia por redondeo")) as number;
      // Céntimos: cantidad consolidada × P.U. frente a Σ metrado × costo unitario redondeado del APU
      expect(Math.abs(diff)).toBeLessThan(5);
    }
  });
});
