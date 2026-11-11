/**
 * Jornada (h/día) propia de cada partida: Cantidad = Cuadrilla × Jornada ÷ Rendimiento,
 * igual que el bloque de la hoja APU de APU.xlsx (fila «Jornada» de cada partida).
 */
import { describe, expect, it } from "vitest";
import { calculateQuote } from "@/lib/engine/apu-engine";
import { DAILY_HOURS_MESSAGE, dailyHoursError } from "@/lib/engine/apu";
import type { QuoteCalcInput } from "@/lib/engine/types";
import { issueText, saveBudgetSchema } from "@/lib/validation/budget";
import { buildWorkbookQuote } from "./apu-xlsx.quote";

/** Misma cotización con la jornada `hours` en la partida `id` (null = la de la cotización). */
function withHours(id: string, hours: number | null): QuoteCalcInput {
  const base = buildWorkbookQuote();
  return { ...base, wbs: base.wbs.map((n) => (n.id === id && n.apu ? { ...n, apu: { ...n.apu, dailyHours: hours } } : n)) };
}

describe("Jornada por partida", () => {
  const base = buildWorkbookQuote();
  // Partida con cuadrilla de mano de obra y de equipos (montaje de placas: 4 operarios, rend. 2)
  const target = base.wbs.filter((n) => n.apu?.lines.some((l) => l.quantityMode === "CUADRILLA" && l.category === "EQUIPO_HERRAMIENTA")).at(-1)!;
  const row = (calc: ReturnType<typeof calculateQuote>, id: string) => calc.rows.find((r) => r.id === id)!.apu!;

  it("acepta de 1 a 24 h y rechaza valores anómalos", () => {
    expect([8, 1, 10.5, 24].map(dailyHoursError)).toEqual([null, null, null, null]);
    expect([36, 0, -8, 0.5, Number.NaN].map(dailyHoursError)).toEqual(Array(5).fill(DAILY_HOURS_MESSAGE));
  });

  it("sin jornada propia usa la de la cotización (8 h)", () => {
    const inherited = calculateQuote(base);
    const explicit = calculateQuote(withHours(target.id, 8));
    expect(row(explicit, target.id)).toEqual(row(inherited, target.id));
    expect(explicit.summary.directCost).toBe(inherited.summary.directCost);
  });

  it("10 h: M.O. y equipos por cuadrilla = cuadrilla × 10 ÷ rendimiento; materiales y demás partidas igual", () => {
    const at8 = calculateQuote(base);
    const at10 = calculateQuote(withHours(target.id, 10));
    const a8 = row(at8, target.id);
    const a10 = row(at10, target.id);
    const output = target.apu!.dailyOutput as number;
    const eqOutput = (target.apu!.equipmentDailyOutput ?? output) as number;

    for (const line of target.apu!.lines) {
      const q8 = a8.lines.find((l) => l.id === line.id)!.quantity;
      const q10 = a10.lines.find((l) => l.id === line.id)!.quantity;
      if (line.quantityMode === "CUADRILLA") {
        const out = line.category === "EQUIPO_HERRAMIENTA" ? eqOutput : output;
        expect(q10).toBeCloseTo(((line.crew as number) * 10) / out, 12);
        expect(q10 / q8).toBeCloseTo(10 / 8, 12);
      } else {
        expect(q10).toBe(q8);
      }
    }
    // HH por unidad = Σ cuadrilla M.O. × jornada ÷ rendimiento
    const crewMO = target.apu!.lines.filter((l) => l.category === "MANO_DE_OBRA" && l.quantityMode === "CUADRILLA").reduce((s, l) => s + (l.crew as number), 0);
    expect(a10.laborHoursPerUnit).toBeCloseTo((crewMO * 10) / output, 12);
    expect(a10.byCategory.MATERIAL).toBe(a8.byCategory.MATERIAL);
    expect(a10.unitCost).toBeGreaterThan(a8.unitCost);
    for (const n of base.wbs.filter((w) => w.id !== target.id)) expect(row(at10, n.id)).toEqual(row(at8, n.id));
    expect(at10.summary.directCost).toBeGreaterThan(at8.summary.directCost);
  });

  it("el motor avisa si la jornada supera 24 h", () => {
    expect(row(calculateQuote(withHours(target.id, 36)), target.id).warnings.join(" ")).toMatch(/supera 24 h/);
  });

  it("guardar: rechaza 36 h con mensaje en español que nombra la partida; acepta 10 h y «la de la cotización»", () => {
    const node = (dailyHours: number | null) => ({
      id: "n",
      parentId: null,
      code: "06",
      itemType: "PARTIDA" as const,
      description: "Montaje",
      unit: "und",
      quantity: 1,
      sortOrder: 1,
      apu: { dailyOutput: 2, dailyHours, lines: [] },
      directUnitPrice: null,
    });
    const payload = (dailyHours: number | null) => ({
      quoteId: "q",
      expectedUpdatedAt: new Date().toISOString(),
      wbs: [node(dailyHours)],
      overhead: [],
      markup: { ggMode: "PORCENTAJE", ggPercent: 0.1, utilityPct: 0.1, discountPct: 0, igvRate: 0.18, applyIgv: true },
      supervisionAllocation: "GASTOS_GENERALES",
    });
    expect(saveBudgetSchema.safeParse(payload(10)).success).toBe(true);
    expect(saveBudgetSchema.safeParse(payload(null)).success).toBe(true);
    const raw = payload(36);
    const bad = saveBudgetSchema.safeParse(raw);
    expect(bad.success).toBe(false);
    expect(bad.error!.issues.map((i) => issueText(i, raw))).toEqual([`Partida 06: ${DAILY_HOURS_MESSAGE}`]);
  });
});
