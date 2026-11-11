import { describe, expect, it } from "vitest";
import { editorReducer, newPartidaParent, type EditorState, type EditorWbsNode } from "@/components/budget/editor-state";
import { equipmentFieldSchema, equipmentPhotoKey, equipmentPhotoUrl, safeFolder } from "@/lib/inventory/equipment";
import { stockStatus } from "@/lib/inventory/stock-status";

describe("Semáforo de stock (APU y Requerimiento)", () => {
  it("en stock, parcial con faltante y por comprar", () => {
    expect(stockStatus(790, 1000)).toEqual({ state: "EN_STOCK", shortfall: 0 });
    expect(stockStatus(790, 790)).toEqual({ state: "EN_STOCK", shortfall: 0 });
    expect(stockStatus(790, 100)).toEqual({ state: "PARCIAL", shortfall: 690 });
    expect(stockStatus(790, 0)).toEqual({ state: "SIN_STOCK", shortfall: 790 });
    expect(stockStatus(0, 0)).toEqual({ state: "EN_STOCK", shortfall: 0 }); // nada que atender
    expect(stockStatus(5, -3).state).toBe("SIN_STOCK"); // disponible negativo = 0
  });
});

describe("«+ Partida» desde la barra del presupuesto", () => {
  const node = (id: string, code: string, itemType: "TITULO" | "PARTIDA", parentId: string | null = null): EditorWbsNode => ({
    id, parentId, code, itemType, description: id, unit: itemType === "PARTIDA" ? "und" : null, quantity: 1, sortOrder: 1,
    apu: itemType === "PARTIDA" ? { dailyOutput: 1, dailyHours: null, lines: [] } : null, directUnitPrice: null,
  });
  const wbs = [node("t1", "01.00.00", "TITULO"), node("p1", "01.01.00", "PARTIDA", "t1"), node("t2", "02.00.00", "TITULO"), node("t21", "02.01.00", "TITULO", "t2")];

  it("junto a la partida seleccionada; si no, en el último título; sin títulos, en el primer nivel", () => {
    expect(newPartidaParent(wbs, "p1")).toBe("t1");
    expect(newPartidaParent(wbs, null)).toBe("t21");
    expect(newPartidaParent(wbs, "t2")).toBe("t2");
    expect(newPartidaParent([], null)).toBeNull();
  });

  it("crea la partida con el id pedido: und, metrado 1, APU en blanco con rendimiento 1 y la jornada de la cotización", () => {
    const state: EditorState = {
      params: { calcMethod: "SAT_APU", executionDays: 16, exchangeRate: null },
      wbs,
      overhead: [],
      markup: { ggMode: "PORCENTAJE", ggPercent: 0.1, utilityPct: 0.1, discountPct: 0, igvRate: 0.18, applyIgv: true },
      supervisionAllocation: "GASTOS_GENERALES",
      dirty: false,
    };
    const next = editorReducer(state, { type: "ADD_NODE", parentId: "t1", itemType: "PARTIDA", id: "nueva" });
    const created = next.wbs.find((n) => n.id === "nueva")!;
    expect(created).toMatchObject({ parentId: "t1", code: "01.02.00", itemType: "PARTIDA", unit: "und", quantity: 1, directUnitPrice: null });
    expect(created.apu).toEqual({ dailyOutput: 1, dailyHours: null, lines: [] });
    expect(next.dirty).toBe(true);

    // «+ Agregar equipo» con E-00000 (tarifa 0 en el maestro): entra como 5 % de la mano de obra
    const tools = { id: "e0", code: "E-00000", name: "Herramientas generales", category: "EQUIPO_HERRAMIENTA" as const, unit: "%MO", unitPrice: 0 };
    const withTools = editorReducer(next, { type: "ADD_APU_LINE", nodeId: "nueva", resource: tools });
    expect(withTools.wbs.find((n) => n.id === "nueva")!.apu!.lines[0]).toMatchObject({ quantityMode: "PORCENTAJE", percent: 0.05, percentBase: "MANO_DE_OBRA" });
    // Material: cantidad 1 al precio marginado del maestro
    const mat = { id: "m2", code: "M-00002", name: "Consumibles", category: "MATERIAL" as const, unit: "glb", unitPrice: 6.5 };
    const withMat = editorReducer(withTools, { type: "ADD_APU_LINE", nodeId: "nueva", resource: mat });
    expect(withMat.wbs.find((n) => n.id === "nueva")!.apu!.lines[1]).toMatchObject({ resourceCode: "M-00002", quantityMode: "CANTIDAD_FIJA", quantity: 1, unitPrice: 6.5 });
  });
});

describe("Ficha de equipos", () => {
  it("carpeta segura en storage/equipos y URL versionada por hash", () => {
    expect(safeFolder("E-00011")).toBe("E-00011");
    expect(safeFolder("../../etc")).toBe("_.._etc");
    expect(safeFolder("EQ 01/A")).toBe("EQ_01_A");
    const sha = "ab".repeat(32);
    expect(equipmentPhotoKey("E-00011", "placa", sha, "jpg")).toBe("E-00011/placa-abababababab.jpg");
    expect(equipmentPhotoUrl("res1", "principal", sha)).toBe("/api/equipos/res1/foto/principal?v=abababababab");
  });

  it("valida la ficha: textos vacíos → null, horómetro no negativo, estado del catálogo", () => {
    const ok = equipmentFieldSchema.parse({ resourceId: "r", status: "EN_OBRA", serialNumber: "  ", brand: "Leica", model: "", hourMeter: 1250.5 });
    expect(ok).toMatchObject({ status: "EN_OBRA", serialNumber: null, brand: "Leica", model: null, hourMeter: 1250.5, removePhotos: [] });
    expect(equipmentFieldSchema.safeParse({ resourceId: "r", status: "OPERATIVO", serialNumber: "", brand: "", model: "", hourMeter: -1 }).success).toBe(false);
    expect(equipmentFieldSchema.safeParse({ resourceId: "r", status: "PERDIDO", serialNumber: "", brand: "", model: "", hourMeter: null }).success).toBe(false);
  });
});
