import { describe, expect, it } from "vitest";
import { calculateQuote, explodeResources } from "@/lib/engine/apu-engine";
import { draftToWbs, endDateFor, numberDraftRows, quickMarkup, suggestQuoteCode, todayInLima, type DraftRow } from "../new-quote";
import { newQuoteSchema } from "@/lib/validation/new-quote";
import { saveBudgetSchema } from "@/lib/validation/budget";

const row = (id: string, kind: DraftRow["kind"], unitPrice = 0, quantity = 1, unit: string | null = "und"): DraftRow => ({
  id,
  kind,
  description: id,
  unit: kind === "PARTIDA" ? unit : null,
  quantity: kind === "PARTIDA" ? quantity : 0,
  unitPrice,
});

describe("Autonumerado de ítems", () => {
  it("títulos, subtítulos y partidas en formato 01.00.00", () => {
    const { rows, error } = numberDraftRows([
      row("t1", "TITULO"),
      row("p1", "PARTIDA"),
      row("s1", "SUBTITULO"),
      row("p2", "PARTIDA"),
      row("p3", "PARTIDA"),
      row("t2", "TITULO"),
      row("p4", "PARTIDA"),
    ]);
    expect(error).toBeNull();
    expect(rows.map((r) => r.code)).toEqual(["01.00.00", "01.01.00", "01.02.00", "01.02.01", "01.02.02", "02.00.00", "02.01.00"]);
    expect(rows.map((r) => r.parentId)).toEqual([null, "t1", "t1", "s1", "s1", null, "t2"]);
    expect(rows.map((r) => r.level)).toEqual([0, 1, 1, 2, 2, 0, 1]);
  });

  it("partidas sin título van a la raíz; un subtítulo sin título se trata como título", () => {
    const { rows } = numberDraftRows([row("p1", "PARTIDA"), row("s1", "SUBTITULO"), row("p2", "PARTIDA")]);
    expect(rows.map((r) => [r.code, r.itemType])).toEqual([
      ["01.00.00", "PARTIDA"],
      ["02.00.00", "TITULO"],
      ["02.01.00", "PARTIDA"],
    ]);
  });

  it("avisa si un nivel supera 99 ítems", () => {
    const many = Array.from({ length: 100 }, (_, i) => row(`p${i}`, "PARTIDA"));
    expect(numberDraftRows(many).error).toMatch(/Máximo 99/);
  });
});

describe("Cotización a precio unitario directo", () => {
  const { rows } = numberDraftRows([row("t", "TITULO"), row("a", "PARTIDA", 850, 1, "glb"), row("b", "PARTIDA", 12.35, 120.5, "m")]);
  const calc = calculateQuote({ dailyHours: 8, wbs: draftToWbs(rows), overheadItems: [], markup: quickMarkup(true, 0.18) });

  it("subtotal = Σ cantidad × P.U.; IGV y total", () => {
    expect(calc.summary.directCost).toBe(2338.18); // 850 + 1488.175 → 1488.18
    expect(calc.summary.subtotal).toBe(2338.18);
    expect(calc.summary.tax).toBe(420.87);
    expect(calc.summary.total).toBe(2759.05);
    expect(calc.rows.find((r) => r.id === "t")!.total).toBe(2338.18);
  });

  it("sin APU: no aporta a categorías, horas-hombre ni explosión, y no advierte 'sin APU'", () => {
    expect(calc.summary.laborCost + calc.summary.materialCost).toBe(0);
    expect(calc.warnings.filter((w) => /sin APU/.test(w))).toEqual([]);
    expect(explodeResources(draftToWbs(rows), { quoteDailyHours: 8 }).lines).toEqual([]);
  });

  it("cálculo APU.xlsx en US$: el P.U. se guarda como costo en S/ (× TC) y la oferta vuelve al mismo P.U.", () => {
    const wbs = draftToWbs(rows, 3.45);
    expect(wbs.find((n) => n.id === "a")!.directUnitPrice).toBe(2932.5);
    expect(wbs.find((n) => n.id === "b")!.directUnitPrice).toBe(42.6075);
    const sat = calculateQuote({
      method: "SAT_APU",
      currency: "USD",
      exchangeRate: 3.45,
      dailyHours: 8,
      wbs,
      overheadItems: [],
      markup: quickMarkup(true, 0.18),
    });
    expect(sat.rows.find((r) => r.id === "b")!.unitCostWithSupervision).toBe(12.35);
    expect(sat.summary.directCost).toBe(2338.18);
    expect(sat.summary.total).toBe(2759.05);
    expect(sat.offer!.factor).toBe(1);
  });

  it("sin IGV", () => {
    const noIgv = calculateQuote({ dailyHours: 8, wbs: draftToWbs(rows), overheadItems: [], markup: quickMarkup(false, 0.18) });
    expect(noIgv.summary.tax).toBe(0);
    expect(noIgv.summary.total).toBe(2338.18);
  });

  it("el precio directo manda sobre un APU y se redondea a 2 decimales", () => {
    const wbs = [
      {
        id: "x",
        parentId: null,
        code: "01.00.00",
        itemType: "PARTIDA" as const,
        description: "x",
        quantity: 2,
        directUnitPrice: 10.005,
        apu: { dailyOutput: 1, lines: [{ id: "l", resourceId: "r", category: "MATERIAL" as const, quantityMode: "CANTIDAD_FIJA" as const, quantity: 1, unitPrice: 999 }] },
      },
    ];
    const r = calculateQuote({ dailyHours: 8, wbs, overheadItems: [], markup: quickMarkup(true, 0.18) });
    expect(r.rows[0]!.unitCost).toBe(10.01);
    expect(r.rows[0]!.apu).toBeNull();
    expect(r.summary.directCost).toBe(20.02);
  });
});

describe("Validaciones", () => {
  const base = {
    code: "sat-26-pe-0005",
    title: "Proyecto",
    client: { mode: "existing" as const, id: "c1" },
    contactId: null,
    location: "",
    discipline: "GENERAL" as const,
    quoteDate: "2026-11-08",
    validityDays: 15,
    currency: "USD" as const,
    exchangeRate: 3.45,
    executionDays: 30,
    startDate: null,
    ownerId: null,
    applyIgv: true,
    igvRate: 0.18,
    items: [row("p", "PARTIDA", 10)],
    scope: "",
    paymentTerms: "",
    exclusions: "",
    notes: "",
  };

  it("acepta una cotización mínima y normaliza el código", () => {
    const r = newQuoteSchema.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.code).toBe("SAT-26-PE-0005");
      expect(r.data.location).toBeNull();
    }
  });

  it("rechaza: solo títulos, partida sin unidad, T.C. en soles, inicio sin plazo", () => {
    expect(newQuoteSchema.safeParse({ ...base, items: [row("t", "TITULO")] }).success).toBe(false);
    expect(newQuoteSchema.safeParse({ ...base, items: [row("p", "PARTIDA", 10, 1, null)] }).success).toBe(false);
    expect(newQuoteSchema.safeParse({ ...base, currency: "PEN", exchangeRate: 3.7 }).success).toBe(false);
    expect(newQuoteSchema.safeParse({ ...base, exchangeRate: null }).success).toBe(false); // US$ sin T.C.
    expect(newQuoteSchema.safeParse({ ...base, startDate: "2026-11-10", executionDays: null }).success).toBe(false);
    expect(newQuoteSchema.safeParse({ ...base, code: "SAT 26" }).success).toBe(false);
  });

  it("guardar presupuesto: partida con APU o precio directo, no ambos ni ninguno", () => {
    const node = { id: "n", parentId: null, code: "01.00.00", itemType: "PARTIDA" as const, description: "x", unit: "und", quantity: 1, sortOrder: 1 };
    const payload = (n: object) => ({
      quoteId: "q",
      expectedUpdatedAt: new Date().toISOString(),
      wbs: [n],
      overhead: [],
      markup: quickMarkup(true, 0.18),
      supervisionAllocation: "GASTOS_GENERALES",
    });
    const apu = { dailyOutput: 1, dailyHours: null, lines: [] };
    expect(saveBudgetSchema.safeParse(payload({ ...node, apu: null, directUnitPrice: 5 })).success).toBe(true);
    expect(saveBudgetSchema.safeParse(payload({ ...node, apu, directUnitPrice: null })).success).toBe(true);
    expect(saveBudgetSchema.safeParse(payload({ ...node, apu, directUnitPrice: 5 })).success).toBe(false);
    expect(saveBudgetSchema.safeParse(payload({ ...node, apu: null, directUnitPrice: null })).success).toBe(false);
  });
});

describe("Utilidades", () => {
  it("código sugerido, fecha de término y fecha de Lima", () => {
    expect(suggestQuoteCode([], 2027)).toBe("SAT-27-PE-0001");
    expect(suggestQuoteCode(["SAT-26-PE-0009", "SAT-26-PE-0010", "SAT-26-PE-X"], 2026)).toBe("SAT-26-PE-0011");
    expect(endDateFor("2026-11-16", 20)).toBe("2026-12-05");
    expect(endDateFor("2026-12-31", 1)).toBe("2026-12-31");
    expect(todayInLima(new Date("2026-11-09T03:00:00Z"))).toBe("2026-11-08"); // 22:00 en Lima
  });
});
