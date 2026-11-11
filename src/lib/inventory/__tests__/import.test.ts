import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { cellText, parseInventorySheets, parseInventoryWorkbook } from "@/lib/inventory/import-parse";
import {
  analyzeRows,
  confirmImportSchema,
  planImport,
  rowsWithChoices,
  type CatalogEquipment,
  type CatalogMaterial,
  type ImportRow,
  type PlanContext,
  type StockSnapshot,
} from "@/lib/inventory/import-plan";
import { cleanSerial, equipmentKey, headerField, mapUnit, materialKey, matchText, resolveUnitCode, suggestCategory } from "@/lib/inventory/import-rules";

// -----------------------------------------------------------------------------
//  Libros sintéticos con la forma del Excel institucional
// -----------------------------------------------------------------------------

type Cell = ExcelJS.CellValue;

/** Hoja con títulos combinados arriba, encabezado en `headerRow` y datos desde la columna B. */
function addSheet(wb: ExcelJS.Workbook, name: string, headerRow: number, headers: string[], data: Cell[][], title = "MATERILES - EQUIPOS ELECTRICOS - 2025") {
  const ws = wb.addWorksheet(name);
  if (headerRow > 2) {
    ws.getCell(headerRow - 2, 2).value = title;
    ws.mergeCells(headerRow - 2, 2, headerRow - 2, 1 + headers.length);
    ws.getCell(headerRow - 1, 2).value = "DETALLE DEL EQUIPO";
    ws.mergeCells(headerRow - 1, 2, headerRow - 1, 1 + headers.length);
  }
  headers.forEach((h, i) => (ws.getCell(headerRow, 2 + i).value = h));
  data.forEach((row, r) => row.forEach((v, c) => v != null && (ws.getCell(headerRow + 1 + r, 2 + c).value = v)));
  return ws;
}

const H1 = ["UBICACIÓN", "DESCRIPCION", "MARCA", "MODELO", "# SERIE", "UND", "STOCK FISICO ", "IMÁGENES ", "OBSERVACIONES ", "STOCK SISTEMA ALMACEN "];
const H2 = ["UBICACION", "DESCRIPCIÓN ", "MARCA", "MODELO", "# SERIE", "UND", "STOCK FÍSICO", "IMAGEN ", "OBSERVACIONES ", "ENTREGA / UBICACIÓN ", "F. Prox. Cal. ", "Columna1", "P. UNIT"];

function sampleWorkbook() {
  const wb = new ExcelJS.Workbook();
  addSheet(wb, "PC01.01.A", 7, H1, [
    ["PC01.01.A", "MESA PEGABLE 120  ", "GARDEN ", null, null, "UND", 1, "IMAGEN ", "EN EL BAUL AZUL", 3],
    ["PC01.01.A", { richText: [{ text: "TUBO PVC " }, { font: { bold: true }, text: "1/2\"  X 3 MT" }] }, "KOPLAST", null, null, "UND", { formula: "2+2", result: 4 }, null, null, null],
    ["PC01.01.A", "ESCALERA TELESCOPICA DE 24 PASOS ", "BULL AMERICAN ", null, "ES-02", "UND", 1, null, null, null],
    ["PC01.01.C", "JABON LIQUIDO ", "SAT", null, null, "ML", 500, null, null, null],
    ["PC01.01.E", "TERROCAL", null, null, null, null, 0.5, null, null, null],
    ["PC01.01.C", "SILICONA COLOR GRIS ", "SIKA", null, null, "UND", 0, null, null, null],
    ["PC01.01.A", "STOCK RARO", null, null, null, "UND", "dos", null, null, null],
    ["PC01.01.A", null, "MARCA SOLA", null, null, "UND", 1, null, null, null],
    [null, null, null, null, null, null, null, "IMAGEN", null, null], // solo la columna de imágenes: no es dato
    ["PC01.01.A", "PASILLO CENTRAL 01- ESTANTE 01 - A-B-C-D-E", null, null, null, null, null, null, null, null],
  ]);
  addSheet(wb, "ESTANTE02 PE01.02", 5, H2, [
    ["PE01.02.A", "KIT SOLDADURA AUTOGENEA 17PCS", "UYUSTOOLS ", null, "-", "KIT", 1, "IMAGEN", "FALTAN GUANTES", "ALMACEN ESTANTE 02", null, null, 120.5],
    ["PE01.02.A", "EQUIPO DE PUESTA A TIERRA ", "FAMEGA", "PIMT-BT-TW2164", "-", "EQUI", null, null, "INCLUYE CAJA", "ALMACEN ESTANTE 02", null, null, null],
    ["PE01.02.D", "MULTIMETRO ", "FLUKE", 179, 54600556, "UND", 1, null, null, "SE ENTREGO A J. PEREZ", "F. Prox. Cal. 2025/07/28", null, null],
    ["PE01.02.D", "MULTIMETRO", "FLUKE", 179, 17450067, "UND", 1, null, null, null, null, null, null],
    ["PE01.01.A", "ESCALERA TIPO TIJERA SIMPLE 150KG", "AMERICAN VOLCANO ", "4 PASOS ", null, "UND", 1, null, null, null, null, null, null],
    ["PE01.01.A", "ESCALERA  TIPO TIJERA SIMPLE 150KG ", "AMERICAN VOLCANO", "4 PASOS", "-", "UND", 1, null, null, null, null, null, null],
    ["PE01.02.E", "PINZA AMPERIMETRICA", "FLUKE ", "376 FC", "NO SE VE ", "UND", 1, null, null, null, null, null, null],
    ["PE01.02.E", "CALIBRADOR DE PROCESOS", "FLUKE", 725, 1882091, "UND", null, null, "MAL ESTADO", "TALLER", null, null, null],
    ["PE01.02.E", "STOCK NEGATIVO", null, null, null, "UND", -2, null, null, null, null, null, null],
  ]);
  const hidden = addSheet(wb, "OCULTA", 3, H1, [["X", "NO DEBE LEERSE", null, null, null, "UND", 1]]);
  hidden.state = "hidden";
  const aux = wb.addWorksheet("RESUMEN");
  aux.getCell("A1").value = "Total";
  return wb;
}

const ERP_UNITS = ["hh", "hm", "und", "m", "m2", "m3", "kg", "gal", "glb", "dia", "mes", "%MO", "pto", "par"];
const ctx = (over: Partial<PlanContext> = {}): PlanContext => ({ units: ERP_UNITS, materials: [], equipment: [], stock: [], ...over });

function row(over: Partial<ImportRow> & { description: string | null }, n = 1): ImportRow {
  return { id: `H!${n}`, sheet: "H", row: n, location: "A1", brand: null, model: null, serial: null, unit: "UND", stock: "1", cost: null, notes: null, delivery: null, ...over };
}

// -----------------------------------------------------------------------------
//  Lectura del Excel
// -----------------------------------------------------------------------------

describe("lectura del Excel de inventario", () => {
  it("encuentra el encabezado de cada hoja (fila distinta, con o sin tildes y espacios) y asigna columnas por nombre", async () => {
    const buffer = await sampleWorkbook().xlsx.writeBuffer();
    const parsed = await parseInventoryWorkbook(new Uint8Array(buffer as ArrayBuffer));

    expect(parsed.hiddenSheets).toEqual(["OCULTA"]);
    const [a, b, aux] = parsed.sheets;
    expect(a).toMatchObject({ name: "PC01.01.A", headerRow: 7, rows: 9 });
    expect(a!.columns).toMatchObject({ location: "UBICACIÓN", description: "DESCRIPCION", serial: "# SERIE", unit: "UND", stock: "STOCK FISICO", notes: "OBSERVACIONES" });
    expect(a!.ignored).toEqual(["IMÁGENES", "STOCK SISTEMA ALMACEN"]);
    expect(b).toMatchObject({ name: "ESTANTE02 PE01.02", headerRow: 5, rows: 9 });
    expect(b!.columns).toMatchObject({ description: "DESCRIPCIÓN", stock: "STOCK FÍSICO", delivery: "ENTREGA / UBICACIÓN", cost: "P. UNIT" });
    expect(b!.ignored).toEqual(["IMAGEN", "F. Prox. Cal.", "Columna1"]);
    expect(aux).toMatchObject({ name: "RESUMEN", headerRow: null, rows: 0 });
    expect(parsed.rows).toHaveLength(18);
    expect(parsed.rows.some((r) => r.description === "NO DEBE LEERSE")).toBe(false);
  });

  it("texto enriquecido, fórmulas, números de serie y espacios sobrantes", async () => {
    const buffer = await sampleWorkbook().xlsx.writeBuffer();
    const { rows } = await parseInventoryWorkbook(new Uint8Array(buffer as ArrayBuffer));
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get("PC01.01.A!8")).toMatchObject({ location: "PC01.01.A", description: "MESA PEGABLE 120", brand: "GARDEN", unit: "UND", stock: "1", notes: "EN EL BAUL AZUL" });
    expect(byId.get("PC01.01.A!9")).toMatchObject({ description: 'TUBO PVC 1/2" X 3 MT', stock: "4" });
    expect(byId.get("ESTANTE02 PE01.02!8")).toMatchObject({ model: "179", serial: "54600556", delivery: "SE ENTREGO A J. PEREZ" });
    expect(byId.get("ESTANTE02 PE01.02!6")).toMatchObject({ serial: "-", cost: "120.5" });
    expect(byId.get("PC01.01.A!12")!.unit).toBeNull();
  });

  it("cellText cubre los tipos de celda de exceljs", () => {
    expect(cellText(null)).toBeNull();
    expect(cellText("  A  B ")).toBe("A B");
    expect(cellText(2011704202401)).toBe("2011704202401");
    expect(cellText(0.1 + 0.2)).toBe("0.3");
    expect(cellText({ richText: [{ text: "ab" }, { text: "c " }] })).toBe("abc");
    expect(cellText({ formula: "A1*2", result: 6 } as Cell)).toBe("6");
    expect(cellText({ sharedFormula: "A1", result: "x" } as Cell)).toBe("x");
    expect(cellText({ formula: "1/0", result: { error: "#DIV/0!" } } as Cell)).toBeNull();
    expect(cellText({ text: "enlace", hyperlink: "http://x" })).toBe("enlace");
    expect(cellText({ error: "#N/A" } as Cell)).toBeNull();
    expect(cellText(new Date("2025-07-28T00:00:00Z"))).toBe("2025-07-28");
  });

  it("un libro sin el formato no tiene encabezados", () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Hoja1").getCell("A1").value = "CODIGO";
    const parsed = parseInventorySheets(wb);
    expect(parsed.sheets.every((s) => s.headerRow == null)).toBe(true);
    expect(parsed.rows).toHaveLength(0);
  });
});

// -----------------------------------------------------------------------------
//  Reglas
// -----------------------------------------------------------------------------

describe("reglas de normalización, unidades y categoría", () => {
  it("encabezados: variantes de texto y columnas que no se usan", () => {
    expect(headerField("UBICACIÓN")).toBe("location");
    expect(headerField("ENTREGA / UBICACIÓN ")).toBe("delivery");
    expect(headerField("# SERIE")).toBe("serial");
    expect(headerField("N° de serie")).toBe("serial");
    expect(headerField("STOCK FISICO ")).toBe("stock");
    expect(headerField("STOCK SISTEMA ALMACEN")).toBeNull();
    expect(headerField("IMÁGENES ")).toBeNull();
    expect(headerField("COSTO UNIT")).toBe("cost");
    expect(headerField("Costo unit. (S/)")).toBe("cost");
    expect(headerField("PRECIO")).toBe("cost");
    expect(headerField("PRECIO TOTAL")).toBeNull();
  });

  it("tabla de unidades del inventario", () => {
    const code = (u: string | null) => mapUnit(u).code;
    expect([code("UND"), code("GL"), code("MT"), code("PAR"), code("EQUI"), code("KIT"), code("LT"), code("GR"), code("ROLLO"), code("JGO")]).toEqual([
      "und", "gal", "m", "par", "und", "kit", "lt", "g", "rll", "jgo",
    ]);
    expect(mapUnit("ML")).toMatchObject({ code: "lt", factor: 0.001 });
    expect(mapUnit("lt ")).toMatchObject({ code: "lt", factor: 1, raw: "lt" });
    expect(mapUnit(null)).toMatchObject({ code: "und", blank: true });
    expect(mapUnit("U.N.D.")).toMatchObject({ code: "und", unknown: false });
    expect(mapUnit("XYZ")).toMatchObject({ code: "xyz", unknown: true });
    // Se reutiliza la unidad existente aunque cambie la mayúscula o el alias
    expect(resolveUnitCode(mapUnit("LT"), ["und", "L"])).toBe("L");
    expect(resolveUnitCode(mapUnit("KIT"), ERP_UNITS)).toBeNull();
    expect(resolveUnitCode(mapUnit("GL"), ERP_UNITS)).toBe("gal");
  });

  it("series: «-» es vacía; «NO SE VE» es ilegible", () => {
    expect(cleanSerial("-")).toEqual({ serial: null, unreadable: false });
    expect(cleanSerial(" -- ")).toEqual({ serial: null, unreadable: false });
    expect(cleanSerial("NO SE VE ")).toEqual({ serial: null, unreadable: true });
    expect(cleanSerial("CAR - 01")).toEqual({ serial: "CAR - 01", unreadable: false });
  });

  it("categoría sugerida y llaves de coincidencia", () => {
    expect(suggestCategory({ hasSerial: true, unitRaw: "UND", caption: false })).toBe("EQUIPO");
    expect(suggestCategory({ hasSerial: false, unitRaw: "EQUI", caption: false })).toBe("EQUIPO");
    expect(suggestCategory({ hasSerial: false, unitRaw: "UND", caption: false })).toBe("MATERIAL");
    expect(suggestCategory({ hasSerial: false, unitRaw: null, caption: true })).toBe("OMITIR");
    expect(matchText(" Telurómetro  digital ")).toBe("TELUROMETRO DIGITAL");
    expect(matchText("TUBO 3/4¨ 3MT")).toBe(matchText('tubo 3/4" 3mt'));
    expect(materialKey("Pequeña ", "Sika", null)).toBe(materialKey("PEQUENA", "SIKA", ""));
    expect(equipmentKey("Multímetro", "FLUKE", "179", "54600556")).not.toBe(equipmentKey("Multímetro", "FLUKE", "179", "17450067"));
  });
});

// -----------------------------------------------------------------------------
//  Análisis, duplicados y validación
// -----------------------------------------------------------------------------

describe("análisis de filas", () => {
  it("clasifica, convierte unidades, valida y agrupa repetidas", async () => {
    const buffer = await sampleWorkbook().xlsx.writeBuffer();
    const { rows } = await parseInventoryWorkbook(new Uint8Array(buffer as ArrayBuffer));
    const lines = analyzeRows(rows);
    const byDesc = (d: string) => lines.find((l) => l.description === d)!;

    expect(lines).toHaveLength(17); // 18 filas, una repetida
    expect(byDesc("MESA PEGABLE 120")).toMatchObject({ suggested: "MATERIAL", quantity: 1, errors: [] });
    expect(byDesc("ESCALERA TELESCOPICA DE 24 PASOS")).toMatchObject({ suggested: "EQUIPO", serial: "ES-02" });
    expect(byDesc("EQUIPO DE PUESTA A TIERRA")).toMatchObject({ suggested: "EQUIPO", serial: null, quantity: null });
    expect(byDesc("KIT SOLDADURA AUTOGENEA 17PCS")).toMatchObject({ suggested: "MATERIAL", serial: null, unitCost: 120.5, notes: "FALTAN GUANTES · Entrega / ubicación: ALMACEN ESTANTE 02" });
    expect(byDesc("JABON LIQUIDO")).toMatchObject({ quantity: 0.5, unit: expect.objectContaining({ code: "lt", raw: "ML" }) });
    expect(byDesc("PINZA AMPERIMETRICA")).toMatchObject({ suggested: "EQUIPO", serial: null, serialUnreadable: true });
    expect(byDesc("PASILLO CENTRAL 01- ESTANTE 01 - A-B-C-D-E")).toMatchObject({ caption: true, suggested: "OMITIR" });
    expect(byDesc("TERROCAL")).toMatchObject({ suggested: "MATERIAL", unit: expect.objectContaining({ blank: true, code: "und" }), caption: false });

    // Errores
    expect(byDesc("STOCK RARO").errors).toEqual(["Stock no numérico: «dos»."]);
    expect(byDesc("STOCK NEGATIVO").errors[0]).toMatch(/Stock negativo/);
    expect(lines.find((l) => l.description == null)!.errors).toEqual(["Sin descripción."]);

    // Repetidas: misma descripción (espacios distintos), marca, modelo y serie («-» = vacía)
    const ladder = byDesc("ESCALERA TIPO TIJERA SIMPLE 150KG");
    expect(ladder.refs.map((r) => r.row)).toEqual([10, 11]);
    expect(ladder.quantity).toBe(2);
    expect(ladder.warnings[0]).toMatch(/Fila repetida .*cantidades sumadas \(2\)/);
    // Mismo modelo con series distintas: dos equipos
    expect(lines.filter((l) => l.description === "MULTIMETRO")).toHaveLength(2);
  });

  it("repetidas con unidades distintas: error", () => {
    const lines = analyzeRows([row({ description: "CINTA", unit: "UND" }, 1), row({ description: "cinta ", unit: "ROLLO" }, 2)]);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.errors.at(-1)).toMatch(/unidades distintas/);
  });
});

// -----------------------------------------------------------------------------
//  Plan contra el ERP
// -----------------------------------------------------------------------------

const W = "alm-1";
const mat = (over: Partial<CatalogMaterial> = {}): CatalogMaterial => ({ id: "r1", code: "MT-0001", name: "Silicona color gris", unit: "und", baseCost: 12.5, isActive: true, brand: "Sika", model: null, ...over });
const eq = (over: Partial<CatalogEquipment> = {}): CatalogEquipment => ({ id: "e1", code: "EQ-0001", name: "Multímetro", isActive: true, brand: "Fluke", model: "179", serial: "54600556", location: "PE01.02.D", units: 1, ...over });
const stock = (over: Partial<StockSnapshot> = {}): StockSnapshot => ({ warehouseId: W, resourceId: "r1", quantity: 0, avgCost: 0, reserved: 0, movements: 0, ...over });
const silicona = (qty: string | null, extra: Partial<ImportRow> = {}) => row({ description: "SILICONA COLOR GRIS ", brand: "SIKA", stock: qty, ...extra });

describe("plan de importación", () => {
  it("material nuevo: saldo inicial a costo 0 con aviso; unidades que faltan se crean", () => {
    const plan = planImport(analyzeRows([row({ description: "KIT SOLDADURA", unit: "KIT", stock: "2" })]), W, ctx());
    const l = plan.lines[0]!;
    expect(l).toMatchObject({ category: "MATERIAL", status: "NUEVO", unitCode: "kit", unitIsNew: true });
    expect(l.movement).toMatchObject({ type: "SALDO_INICIAL", quantity: 2, unitCost: 0, costSource: "CERO" });
    expect(l.warnings).toContain("Sin costo: el kardex valoriza este saldo inicial en 0.");
    expect(plan.summary).toMatchObject({ materials: 1, newItems: 1, movements: 1, zeroCost: 1, unitsToCreate: [{ code: "kit", name: "Kit" }] });
  });

  it("material existente sin movimientos: saldo inicial al costo del archivo o al de lista", () => {
    const withList = planImport(analyzeRows([silicona("6")]), W, ctx({ materials: [mat()] })).lines[0]!;
    expect(withList).toMatchObject({ status: "EXISTE", match: { code: "MT-0001" }, unitCode: "und" });
    expect(withList.movement).toMatchObject({ type: "SALDO_INICIAL", quantity: 6, unitCost: 12.5, costSource: "LISTA" });
    const withFile = planImport(analyzeRows([silicona("6", { cost: "15,30" })]), W, ctx({ materials: [mat()] })).lines[0]!;
    expect(withFile.movement).toMatchObject({ unitCost: 15.3, costSource: "ARCHIVO" });
  });

  it("material con stock: el archivo es un conteo físico (ajuste +/−, o nada si es igual)", () => {
    const c = (s: Partial<StockSnapshot>) => ctx({ materials: [mat()], stock: [stock({ movements: 3, ...s })] });
    expect(planImport(analyzeRows([silicona("10")]), W, c({ quantity: 6, avgCost: 11 })).lines[0]!.movement).toMatchObject({
      type: "AJUSTE_POSITIVO", quantity: 4, unitCost: 11, costSource: "PROMEDIO", before: 6, after: 10,
    });
    expect(planImport(analyzeRows([silicona("4")]), W, c({ quantity: 6, avgCost: 11 })).lines[0]!.movement).toMatchObject({ type: "AJUSTE_NEGATIVO", quantity: 2, before: 6, after: 4 });
    const zero = planImport(analyzeRows([silicona("0")]), W, c({ quantity: 6, avgCost: 11 })).lines[0]!;
    expect(zero.movement).toMatchObject({ type: "AJUSTE_NEGATIVO", quantity: 6 });
    const same = planImport(analyzeRows([silicona("6")]), W, c({ quantity: 6 })).lines[0]!;
    expect(same.movement).toBeNull();
    expect(same.warnings.at(-1)).toMatch(/igual al saldo/);
    // Vacío: no se toca el saldo
    expect(planImport(analyzeRows([silicona(null)]), W, c({ quantity: 6 })).lines[0]!.movement).toBeNull();
    // Otro almacén: sin historia allí → saldo inicial
    expect(planImport(analyzeRows([silicona("3")]), "otro", c({ quantity: 6 })).lines[0]!.movement).toMatchObject({ type: "SALDO_INICIAL", quantity: 3 });
  });

  it("ajuste negativo que invade lo reservado para OT: error", () => {
    const plan = planImport(analyzeRows([silicona("1")]), W, ctx({ materials: [mat()], stock: [stock({ quantity: 6, avgCost: 10, reserved: 4, movements: 2 })] }));
    expect(plan.lines[0]!.errors[0]).toMatch(/reservado para OT/);
    expect(plan.summary.errors).toBe(1);
    // Marcado Omitir deja de bloquear
    expect(planImport(analyzeRows([silicona("1")]), W, ctx({ materials: [mat()], stock: [stock({ quantity: 6, reserved: 4, movements: 2 })] }), { "H!1": "OMITIR" }).summary.errors).toBe(0);
  });

  it("unidad del material existente: distinta = error; vacía = se usa la del maestro", () => {
    const wrong = planImport(analyzeRows([silicona("1", { unit: "GL" })]), W, ctx({ materials: [mat()] })).lines[0]!;
    expect(wrong.errors[0]).toMatch(/MT-0001 se controla en «und»/);
    const blank = planImport(analyzeRows([silicona("1", { unit: null })]), W, ctx({ materials: [mat({ unit: "gal" })] })).lines[0]!;
    expect(blank).toMatchObject({ unitCode: "gal", errors: [] });
    expect(blank.warnings).toContain("Sin unidad: se usa la del material existente (gal).");
  });

  it("equipos: la serie debe coincidir; unidades enteras; stock 0 o vacío = 1 unidad con aviso", () => {
    const rows = [
      row({ description: "MULTIMETRO ", brand: "FLUKE", model: "179", serial: "54600556", stock: "1", location: "PE01.02.B" }, 1),
      row({ description: "MULTIMETRO", brand: "FLUKE", model: "179", serial: "17450067", stock: "1" }, 2),
      row({ description: "MODULO DE PRESION", serial: "97550829", stock: "0" }, 3),
      row({ description: "ESCALERA", serial: "ES-01", stock: "1.5" }, 4),
      row({ description: "ESCALERA DE ARRIMO", stock: "2" }, 5),
    ];
    const plan = planImport(analyzeRows(rows), W, ctx({ equipment: [eq()] }), { "H!5": "EQUIPO" });
    const [a, b, c, d, e] = plan.lines;
    expect(a).toMatchObject({ category: "EQUIPO", status: "EXISTE", match: { code: "EQ-0001" }, equipmentUpdate: { location: "PE01.02.B", units: 1 } });
    expect(b).toMatchObject({ status: "NUEVO", equipmentUnits: 1 });
    expect(c!.equipmentUnits).toBe(1);
    expect(c!.warnings.at(-1)).toMatch(/Stock 0/);
    expect(d!.errors[0]).toMatch(/unidades enteras/);
    expect(e).toMatchObject({ category: "EQUIPO", equipmentUnits: 2, movement: null });
    expect(plan.summary).toMatchObject({ equipment: 5, newItems: 4, existing: 1, movements: 0, errors: 1 });
  });

  it("materiales iguales con series distintas (cambiados a Material): se suman en la primera línea", () => {
    const rows = [
      row({ description: "PINTURA SPRAY", brand: "SHARK", serial: "#65", stock: "2", location: "PC01.01.C" }, 1),
      row({ description: "PINTURA SPRAY", brand: "SHARK", serial: "#15", stock: "3", location: "PC01.01.D" }, 2),
    ];
    const lines = analyzeRows(rows);
    expect(lines.map((l) => l.suggested)).toEqual(["EQUIPO", "EQUIPO"]);
    const plan = planImport(lines, W, ctx(), { "H!1": "MATERIAL", "H!2": "MATERIAL" });
    const [owner, other] = plan.lines;
    expect(owner).toMatchObject({ status: "NUEVO", groupQuantity: 5, location: "PC01.01.C / PC01.01.D" });
    expect(owner!.movement).toMatchObject({ type: "SALDO_INICIAL", quantity: 5 });
    expect(other).toMatchObject({ status: "SUMADO", mergedInto: "H!1", movement: null });
    expect(plan.summary).toMatchObject({ materials: 2, newItems: 1, movements: 1 });
  });

  it("categorías elegidas viajan en cada fila (repetidas incluidas) y el contrato las valida", () => {
    const rows = [row({ description: "BAUL AZUL" }, 1), row({ description: "BAUL AZUL " }, 2), row({ description: "CONOS" }, 3)];
    const lines = analyzeRows(rows);
    const sent = rowsWithChoices(rows, lines, { "H!1": "OMITIR" });
    expect(sent.map((r) => r.category)).toEqual(["OMITIR", "OMITIR", "MATERIAL"]);
    // El servidor reconstruye la categoría desde las filas
    expect(planImport(analyzeRows(sent), W, ctx()).summary).toMatchObject({ omitted: 1, materials: 1 });

    const ok = confirmImportSchema.safeParse({ warehouseId: W, fileName: "inv.xlsx", sha256: "a".repeat(64), rows: sent, expected: { newItems: 1, movements: 1 } });
    expect(ok.success).toBe(true);
    expect(confirmImportSchema.safeParse({ warehouseId: W, fileName: "inv.xlsx", sha256: "xyz", rows: sent }).success).toBe(false);
    expect(confirmImportSchema.safeParse({ warehouseId: W, fileName: "inv.xlsx", sha256: "a".repeat(64), rows: [sent[0], sent[0]] }).success).toBe(false);
    expect(confirmImportSchema.safeParse({ warehouseId: W, fileName: "inv.xlsx", sha256: "a".repeat(64), rows: [{ ...sent[0], category: "OTRA" }] }).success).toBe(false);
  });

  it("rótulos de pasillo sugeridos como Omitir no cuentan como error ni como aviso", () => {
    const plan = planImport(analyzeRows([row({ description: "PASILLO 01- ESTANTE 02 - A", unit: null, stock: null })]), W, ctx());
    expect(plan.lines[0]).toMatchObject({ category: "OMITIR", status: "OMITIR" });
    expect(plan.summary).toMatchObject({ omitted: 1, errors: 0, warnings: 0, materials: 0 });
  });
});
