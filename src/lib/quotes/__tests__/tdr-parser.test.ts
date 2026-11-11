import { describe, expect, it } from "vitest";
import {
  analyzeTdr,
  extractConditions,
  extractTerm,
  findHeaderRow,
  fold,
  itemFromLine,
  itemsFromLines,
  itemsFromTable,
  normalizeUnit,
  parseNumber,
  splitTable,
  toParagraphs,
} from "../tdr-parser";

describe("texto y números", () => {
  it("fold conserva la longitud y quita tildes", () => {
    const s = "Plazo de EJECUCIÓN: 30 días";
    expect(fold(s)).toBe("plazo de ejecucion: 30 dias");
    expect(fold(s)).toHaveLength(s.length);
  });

  it.each([
    ["1,250.50", 1250.5],
    ["1.250,50", 1250.5],
    ["2,5", 2.5],
    ["1,250", 1250],
    ["1.250.000", 1250000],
    ["12", 12],
    ["0.75", 0.75],
    ["S/ 1,500.00", 1500],
    ["abc", null],
    ["", null],
  ])("parseNumber(%j) = %j", (raw, expected) => {
    expect(parseNumber(raw)).toBe(expected);
  });

  it("acepta números de Excel", () => {
    expect(parseNumber(3.5)).toBe(3.5);
    expect(parseNumber(null)).toBeNull();
  });
});

describe("unidades", () => {
  it.each([
    ["Und.", "und"],
    ["UNIDAD", "und"],
    ["M2", "m2"],
    ["m²", "m2"],
    ["ML", "m"],
    ["Glb", "glb"],
    ["Global", "glb"],
    ["Est.", "glb"],
    ["kg", "kg"],
    ["%MO", "%MO"],
    ["Días", "dia"],
    ["H-H", "hh"],
    ["Pto", "pto"],
    ["jgo", null],
    ["", null],
  ])("normalizeUnit(%j) = %j", (raw, expected) => {
    expect(normalizeUnit(raw)).toBe(expected);
  });

  it("respeta la tabla de unidades recibida", () => {
    expect(normalizeUnit("m2", ["und", "m"])).toBeNull();
    expect(normalizeUnit("jgo", ["und", "jgo"])).toBe("jgo");
  });
});

describe("partidas desde líneas numeradas", () => {
  it("lee ítem, descripción, unidad y metrado al final", () => {
    expect(itemFromLine("1.01 Desmontaje de motor eléctrico de 50 HP   und   2")).toEqual({
      code: "1.01",
      description: "Desmontaje de motor eléctrico de 50 HP",
      unit: "und",
      quantity: 2,
    });
    expect(itemFromLine("2.3.1 Tendido de cable NYY 3-1x50 mm2 120.50 m")).toEqual({
      code: "2.3.1",
      description: "Tendido de cable NYY 3-1x50 mm2",
      unit: "m",
      quantity: 120.5,
    });
    expect(itemFromLine("4\tPintura de estructuras metálicas\tm2\t1,250.00")).toMatchObject({ code: "4", unit: "m2", quantity: 1250 });
  });

  it("ignora precio unitario y parcial después del metrado (presupuesto referencial)", () => {
    expect(itemFromLine("01.02  Cable NYY 3 x 10 mm2  m  120.00  15.50  1,860.00")).toEqual({
      code: "01.02",
      description: "Cable NYY 3 x 10 mm2",
      unit: "m",
      quantity: 120,
    });
  });

  it("descarta títulos y frases que terminan en un número", () => {
    expect(itemFromLine("1. ALCANCE DEL SERVICIO")).toBeNull();
    expect(itemFromLine("3. El contratista ejecutará los trabajos en 30 días")).toBeNull();
    expect(itemFromLine("5.2 La excavación tendrá una profundidad de 0.60 m")).toBeNull();
    expect(itemFromLine("6.1 Plazo de ejecución 15 días")).toBeNull();
    expect(itemFromLine("Desmontaje de motor und 2")).toBeNull();
  });

  it("itemsFromLines recorre todas las líneas", () => {
    const items = itemsFromLines(["1. MECÁNICA", "1.01 Alineamiento de bomba und 1", "1.02 Cambio de rodamientos jgo 4", "2. ELÉCTRICA", "2.01 Megado de motor glb 1"]);
    expect(items.map((i) => i.code)).toEqual(["1.01", "2.01"]);
  });
});

describe("partidas desde tablas", () => {
  const rows = [
    ["TÉRMINOS DE REFERENCIA — PARADA DE PLANTA", null, null, null],
    ["Cliente: Minera Ficticia S.A.C.", null, null, null],
    ["Ítem", "Descripción de partida", "Und.", "Metrado"],
    ["01", "OBRAS PROVISIONALES", null, null],
    ["01.01", "Movilización y desmovilización", "Glb", 1],
    ["01.02", "Andamios certificados", "m2", "120,5"],
    ["02", "MECÁNICA", null, null],
    ["02.01", "Cambio de liners de molino", "jgo", 2],
    [null, "Subtotal", null, 123.5],
    ["Nota: los metrados son referenciales.", null, null, null],
  ];

  it("encuentra la fila de encabezados", () => {
    expect(findHeaderRow(rows)).toEqual({ row: 2, cols: { code: 0, description: 1, unit: 2, quantity: 3 } });
  });

  it("toma solo las partidas (no títulos ni subtotales)", () => {
    expect(itemsFromTable(rows)).toEqual([
      { code: "01.01", description: "Movilización y desmovilización", unit: "glb", quantity: 1 },
      { code: "01.02", description: "Andamios certificados", unit: "m2", quantity: 120.5 },
      { code: "02.01", description: "Cambio de liners de molino", unit: "jgo", quantity: 2 },
    ]);
  });

  it("deja las demás filas como texto", () => {
    const { textRows } = splitTable(rows);
    expect(textRows).toContain("Nota: los metrados son referenciales.");
    expect(textRows).toContain("Cliente: Minera Ficticia S.A.C.");
  });

  it("«Descripción» manda sobre «Partida» (código)", () => {
    const h = findHeaderRow([["Partida", "Descripción", "Unidad", "Cantidad"]]);
    expect(h?.cols).toEqual({ code: 0, description: 1, unit: 2, quantity: 3 });
  });

  it("sin encabezado reconocible no propone partidas", () => {
    expect(itemsFromTable([["a", "b"], ["c", "d"]])).toEqual([]);
  });
});

describe("plazo de ejecución", () => {
  it("prefiere el plazo de ejecución sobre el de pago", () => {
    const text = [
      "El plazo para el pago de las facturas será de 30 días.",
      "El plazo de ejecución del servicio será de cuarenta y cinco (45) días calendario, contados desde la entrega de terreno.",
    ].join("\n");
    const term = extractTerm(text);
    expect(term).toMatchObject({ days: 45, dayType: "CALENDARIO" });
    expect(term?.text).toContain("plazo de ejecución del servicio");
  });

  it("convierte semanas y meses y reconoce días hábiles", () => {
    expect(extractTerm("Plazo de ejecución: 3 semanas")).toMatchObject({ days: 21, dayType: null });
    expect(extractTerm("Plazo de ejecución: 2 meses")).toMatchObject({ days: 60 });
    expect(extractTerm("Los trabajos tendrán un plazo máximo de 10 días hábiles para la entrega.")).toMatchObject({ days: 10, dayType: "HABILES" });
    expect(extractTerm("PLAZO DE EJECUCIÓN 20 (veinte) DÍAS CALENDARIO")).toMatchObject({ days: 20, dayType: "CALENDARIO" });
  });

  it("null si solo hay plazos de pago o validez", () => {
    expect(extractTerm("Plazo de validez de la oferta: 30 días. Plazo de pago: 45 días.")).toBeNull();
    expect(extractTerm("Sin plazos indicados.")).toBeNull();
  });
});

describe("condiciones comerciales", () => {
  const lines = [
    "CONDICIONES COMERCIALES",
    "La forma de pago será a 30 días de presentada la factura con la conformidad del área usuaria.",
    "Se otorgará un adelanto del 20% contra entrega de carta fianza.",
    "El contratista presentará una carta fianza de fiel cumplimiento por el 10% del monto contratado.",
    "Se aplicará una penalidad del 1 por mil del monto por cada día de atraso.",
    "La validez de la oferta será de 30 días calendario.",
    "Los precios deberán estar expresados en soles.",
    "El servicio está sujeto a detracción del 12%.",
    "Todo el personal deberá contar con SCTR salud y pensión vigente.",
    "El horario de trabajo es de lunes a sábado de 07:00 a 17:00 horas.",
    "El personal deberá aprobar la inducción de seguridad y contar con EMO vigente.",
    "La planta se encuentra a 2 horas de la ciudad.",
  ];

  it("clasifica cada frase por tema", () => {
    const c = extractConditions(lines);
    const topics = c.map((x) => x.topic);
    expect(topics).toEqual(["PAGO", "ADELANTO", "GARANTIA", "PENALIDAD", "VALIDEZ", "MONEDA", "RETENCION", "SEGUROS", "HORARIO", "SSOMA"]);
    expect(c.find((x) => x.topic === "PAGO")?.text).toMatch(/^La forma de pago será a 30 días/);
    expect(c.some((x) => x.text.includes("2 horas de la ciudad"))).toBe(false);
  });

  it("une las líneas cortadas del PDF", () => {
    expect(toParagraphs(["La forma de pago será a 30 días de", "presentada la factura.", "Otra frase."])).toEqual([
      "La forma de pago será a 30 días de presentada la factura.",
      "Otra frase.",
    ]);
  });

  it("no repite frases ni pasa de 4 por tema", () => {
    const many = Array.from({ length: 8 }, (_, i) => `Penalidad número ${i + 1} por incumplimiento del cronograma.`);
    const c = extractConditions([...many, many[0]!]);
    expect(c.filter((x) => x.topic === "PENALIDAD")).toHaveLength(4);
  });
});

describe("análisis completo", () => {
  it("une partidas de tablas y de líneas sin duplicar, y lee plazo y condiciones", () => {
    const a = analyzeTdr({
      lines: [
        "TÉRMINOS DE REFERENCIA",
        "1.01 Movilización y desmovilización glb 1",
        "Plazo de ejecución: 15 días calendario.",
        "Forma de pago: 30 días después de la conformidad.",
      ],
      tables: [
        [
          ["Ítem", "Descripción", "Und", "Cant."],
          ["1.01", "Movilización y desmovilización", "glb", 1],
          ["1.02", "Mantenimiento de tablero eléctrico", "und", 3],
        ],
      ],
    });
    expect(a.items.map((i) => i.code)).toEqual(["1.01", "1.02"]);
    expect(a.term).toMatchObject({ days: 15, dayType: "CALENDARIO" });
    expect(a.conditions).toEqual([{ topic: "PAGO", text: "Forma de pago: 30 días después de la conformidad." }]);
  });
});
