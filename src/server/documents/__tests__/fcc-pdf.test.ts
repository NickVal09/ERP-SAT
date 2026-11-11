import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { DEFAULT_COMPANY_PROFILE } from "@/lib/validation/documents";
import { renderFccPdf, type FccData, type FccRow } from "../fcc-pdf";
import { textWidth, toWinAnsi } from "../pdf/fonts";
import { toPdfImage } from "../pdf/image";
import { png, rand, scanlines } from "./png-fixture";
import { Composer } from "../pdf/layout";
import { PdfWriter } from "../pdf/writer";

// --- Lectura mínima del PDF generado ---------------------------------------------

function parsePdf(buf: Buffer) {
  const text = buf.toString("latin1");
  const startxref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)?.[1]);
  const xref = text.slice(startxref);
  const [, first, count] = /^xref\n(\d+) (\d+)\n/.exec(xref) ?? [];
  const entries = xref
    .split("\n")
    .slice(2, 2 + Number(count))
    .map((l) => Number(l.slice(0, 10)));
  const contents: string[] = [];
  entries.forEach((offset, i) => {
    if (i === 0) return;
    const head = `${i} 0 obj\n`;
    expect(text.slice(offset, offset + head.length), `objeto ${i} en su offset`).toBe(head);
    const dict = text.slice(offset, text.indexOf("\n", offset + head.length));
    if (!dict.includes("/FlateDecode")) return;
    const start = offset + text.slice(offset).indexOf("stream\n") + 7;
    const len = Number(/\/Length (\d+)/.exec(dict)?.[1]);
    contents.push(inflateSync(buf.subarray(start, start + len)).toString("latin1"));
  });
  const pageCount = Number(/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/.exec(text)?.[1]);
  const mediaBoxes = [...text.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [Number(m[1]), Number(m[2])]);
  return { first: Number(first), count: Number(count), pageCount, contents, mediaBoxes, text };
}

const hexOf = (s: string) => Buffer.from(toWinAnsi(s)).toString("hex").toUpperCase();
const countHex = (contents: string[], s: string) => contents.join("\n").split(`<${hexOf(s)}>`).length - 1;

// --- Datos de ejemplo --------------------------------------------------------------

function row(over: Partial<FccRow> & Pick<FccRow, "id" | "code" | "description">): FccRow {
  return { itemType: "PARTIDA", level: 1, unit: "m", quantity: 1, unitPrice: 0, total: 0, supplyUnit: 0, supply: 0, serviceUnit: 0, service: 0, ...over };
}

function sample(partidas = 2): FccData {
  const rows: FccRow[] = [
    row({ id: "t1", code: "01.00.00", description: "Instalaciones eléctricas", itemType: "TITULO", level: 0, unit: null, total: 0 }),
  ];
  for (let i = 1; i <= partidas; i++) {
    rows.push(
      row({
        id: `p${i}`,
        code: `01.${String(i).padStart(2, "0")}.00`,
        description: `Tendido de cable NYY 3×10 mm² en bandeja — tramo ${i}`,
        quantity: 250,
        unitPrice: 33.1,
        total: 8275,
        supplyUnit: 13.38,
        supply: 3345,
        serviceUnit: 19.72,
        service: 4930,
      }),
    );
  }
  rows[0]!.total = 8275 * partidas;
  rows[0]!.supply = 3345 * partidas;
  rows[0]!.service = 4930 * partidas;
  const cd = 8275 * partidas;
  return {
    company: { ...DEFAULT_COMPANY_PROFILE, ruc: "20000000001", address: "Chiclayo, Perú", signatoryName: "Firmante Demo", signatoryTitle: "Gerente General" },
    quote: {
      code: "SAT-26-PE-0001",
      revision: "C",
      title: "Instalación de tablero general y alimentadores",
      discipline: "Eléctrica",
      currency: "PEN",
      quoteDate: new Date("2026-11-08T00:00:00Z"),
      validityDays: 15,
      location: "Planta Chiclayo",
      startDate: new Date("2026-11-16T00:00:00Z"),
      endDate: new Date("2026-11-28T00:00:00Z"),
      workingDays: 11,
      executionDays: null,
      client: { name: "Cliente Demo S.A.C.", ruc: "20100000001", address: null },
      contact: { name: "Jefe de Mantenimiento", position: "Mantenimiento" },
      owner: { name: "Comercial", title: "Ejecutivo comercial" },
      terms: {
        scope: "Suministro e instalación.\n- Pruebas de aislamiento\n- Protocolos firmados",
        paymentTerms: "30 % de adelanto; saldo contra valorización.",
        deliveryTerms: null,
        warrantyTerms: "Doce (12) meses.",
        exclusions: "Obras civiles.",
        notes: null,
      },
    },
    rows,
    summary: {
      laborCost: 0, materialCost: 0, equipmentCost: 0, subcontractCost: 0,
      directCostBase: cd, proratedSupervision: 0, directCost: cd,
      overhead: 1000, overheadFixed: 500, overheadVariable: 500, overheadPct: 1000 / cd,
      utility: cd * 0.1, utilityPct: 0.1, subtotalBeforeDiscount: cd * 1.1 + 1000, discount: 0,
      subtotal: cd * 1.1 + 1000, tax: (cd * 1.1 + 1000) * 0.18, igvRate: 0.18, total: (cd * 1.1 + 1000) * 1.18,
    },
    applyIgv: true,
    overhead: {
      mode: "DESAGREGADO",
      prorated: false,
      supervision: 0,
      fixed: 500,
      variable: 500,
      lines: [
        { group: "PERSONAL_TECNICO", description: "Ingeniero residente", basis: "DIAS_HABILES", quantity: 1, participation: 0.5, duration: 11, unitCost: 90.91, partial: 500, isSupervision: true },
        { group: "SEGUROS_Y_FIANZAS", description: "Carta fianza", basis: "GLOBAL", quantity: 1, participation: 1, duration: 1, unitCost: 500, partial: 500, isSupervision: false },
      ],
    },
    apus: [
      {
        code: "01.01.00",
        description: "Tendido de cable NYY 3×10 mm² en bandeja",
        unit: "m",
        quantity: 250,
        dailyOutput: 100,
        dailyHours: 8,
        unitCost: 33.1,
        offeredUnitCost: 33.1,
        byCategory: { MANO_DE_OBRA: 18.24, MATERIAL: 13.38, EQUIPO_HERRAMIENTA: 0.55, SUBCONTRATO: 0.93 },
        lines: [
          { category: "MANO_DE_OBRA", code: "MO-0001", name: "Operario electricista", unit: "hh", mode: "CUADRILLA", crew: 1, quantity: 0.08, unitPrice: 25.4, partial: 2.03 },
          { category: "EQUIPO_HERRAMIENTA", code: "EQ-0001", name: "Herramientas manuales", unit: "%MO", mode: "PORCENTAJE", crew: null, quantity: 0.03, unitPrice: 18.24, partial: 0.55 },
        ],
      },
    ],
  };
}

const preview = { kind: "preview" as const, watermark: "BORRADOR", issuedAt: new Date("2026-11-08T15:00:00Z") };

// --- Tests ---------------------------------------------------------------------------

describe("fuentes WinAnsi", () => {
  it("codifica tildes, eñe y símbolos del rubro", () => {
    expect(toWinAnsi("Ñandú × 3 mm² – 10 °C €")).toEqual([
      0xd1, 0x61, 0x6e, 0x64, 0xfa, 0x20, 0xd7, 0x20, 0x33, 0x20, 0x6d, 0x6d, 0xb2, 0x20, 0x96, 0x20, 0x31, 0x30, 0x20, 0xb0, 0x43, 0x20, 0x80,
    ]);
    expect(toWinAnsi("≥ 5")).toEqual([0x3e, 0x3d, 0x20, 0x35]);
    expect(toWinAnsi("ő")).toEqual([0x6f]); // letra base
    expect(toWinAnsi("中")).toEqual([0x3f]);
  });

  it("mide con las métricas de Helvetica", () => {
    expect(textWidth("Hola", "regular", 10)).toBeCloseTo((722 + 556 + 222 + 556) / 100, 6);
    expect(textWidth("á", "bold", 10)).toBe(textWidth("a", "bold", 10));
  });
});

describe("maquetación", () => {
  it("parte líneas por palabras y corta palabras más largas que la columna", () => {
    const c = new Composer(new PdfWriter({ title: "t", author: "a", creationDate: new Date() }), { margin: 36, header: 0, footer: 0 });
    c.newPage();
    const lines = c.wrap("Tendido de cable NYY en bandeja\nXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX", 80, "regular", 9);
    expect(lines.length).toBeGreaterThan(3);
    for (const l of lines) expect(textWidth(l, "regular", 9)).toBeLessThanOrEqual(80);
    expect(lines.join("")).toContain("Tendido");
  });
});

describe("renderFccPdf", () => {
  it("genera un PDF válido: tabla xref coherente, A4 vertical y textos clave", () => {
    const pdf = parsePdf(renderFccPdf(sample(), { breakdown: false, stamp: preview }));
    expect(pdf.text.startsWith("%PDF-1.4\n")).toBe(true);
    const summaryPages = countHex(pdf.contents, "RESUMEN DE CANTIDADES Y COSTOS");
    expect(summaryPages).toBeGreaterThanOrEqual(1);
    expect(pdf.pageCount).toBe(summaryPages + 1); // resumen + detalle
    expect(pdf.mediaBoxes.every(([w, h]) => w === 595.28 && h === 841.89)).toBe(true);
    expect(countHex(pdf.contents, "COSTO DIRECTO")).toBe(2);
    expect(countHex(pdf.contents, "SAT INDUSTRIALES S.A.C.")).toBe(pdf.pageCount + 1); // cabeceras + firma
    expect(countHex(pdf.contents, "Hoja")).toBe(pdf.pageCount);
    expect(countHex(pdf.contents, `${pdf.pageCount} de ${pdf.pageCount}`)).toBe(1);
    expect(countHex(pdf.contents, "Firmante Demo")).toBe(1);
    expect(pdf.contents.join("").includes("/GS1 gs")).toBe(true); // marca de agua
    // Sin desagregado no aparecen APU ni gastos generales
    expect(countHex(pdf.contents, "ANÁLISIS DE PRECIOS UNITARIOS")).toBe(0);
    expect(countHex(pdf.contents, "Tarifa suministro")).toBe(0);
  });

  it("desagregado: detalle apaisado con suministro/servicio, GG y APU", () => {
    const pdf = parsePdf(renderFccPdf(sample(), { breakdown: true, stamp: preview }));
    const summaryPages = countHex(pdf.contents, "RESUMEN DE CANTIDADES Y COSTOS");
    expect(pdf.pageCount).toBe(summaryPages + 3);
    expect(pdf.mediaBoxes[summaryPages]).toEqual([841.89, 595.28]);
    expect(countHex(pdf.contents, "Tarifa suministro")).toBe(1);
    expect(countHex(pdf.contents, "DETALLE DE GASTOS GENERALES")).toBe(1);
    expect(countHex(pdf.contents, "ANÁLISIS DE PRECIOS UNITARIOS")).toBe(1);
    expect(countHex(pdf.contents, "3.00 %")).toBe(1); // herramientas 3 % MO
  });

  it("parte tablas largas en varias hojas repitiendo la cabecera", () => {
    const pdf = parsePdf(renderFccPdf(sample(120), { breakdown: false, stamp: preview }));
    expect(pdf.pageCount).toBeGreaterThanOrEqual(4);
    const summaryPages = countHex(pdf.contents, "RESUMEN DE CANTIDADES Y COSTOS");
    expect(countHex(pdf.contents, "Descripción de partidas")).toBe(pdf.pageCount - summaryPages);
    expect(countHex(pdf.contents, `${pdf.pageCount} de ${pdf.pageCount}`)).toBe(1);
  });

  it("logo: un solo XObject con máscara alfa, dibujado en la cabecera de cada hoja", () => {
    const next = rand(3);
    const rows = Array.from({ length: 30 }, () => Array.from({ length: 60 * 4 }, (_, i) => (i % 4 === 3 ? (next() > 128 ? 255 : 0) : next())));
    const logo = toPdfImage(png({ width: 60, height: 30, colorType: 6, depth: 8 }, Buffer.from(scanlines(rows, 4))));
    const pdf = parsePdf(renderFccPdf({ ...sample(), logo }, { breakdown: true, stamp: preview }));
    expect(pdf.text.match(/\/Subtype \/Image/g)).toHaveLength(2); // imagen + máscara
    expect(pdf.text).toMatch(/\/Width 60 \/Height 30 \/BitsPerComponent 8 \/ColorSpace \/DeviceRGB \/Filter \/FlateDecode \/Interpolate true \/SMask \d+ 0 R/);
    expect(pdf.text.match(/\/XObject << \/Im1 \d+ 0 R >>/g)).toHaveLength(pdf.pageCount);
    expect(pdf.contents.join("\n").match(/ cm \/Im1 Do Q/g)).toHaveLength(pdf.pageCount);
    // Con logo la razón social sigue en cada cabecera (y en la firma)
    expect(countHex(pdf.contents, "SAT INDUSTRIALES S.A.C.")).toBe(pdf.pageCount + 1);
  });

  it("sin logo no hay imágenes ni recursos XObject", () => {
    const pdf = parsePdf(renderFccPdf(sample(), { breakdown: false, stamp: preview }));
    expect(pdf.text.includes("/XObject")).toBe(false);
    expect(pdf.contents.join("").includes(" Do Q")).toBe(false);
  });

  it("documento oficial: sin marca de agua, con número y huella en el pie", () => {
    const pdf = parsePdf(
      renderFccPdf(sample(), {
        breakdown: false,
        stamp: { kind: "official", number: "FCC-26-0001", contentHash: "ab".repeat(32), issuedAt: preview.issuedAt, issuedBy: "Usuario" },
      }),
    );
    expect(pdf.contents.join("").includes("/GS1 gs")).toBe(false);
    expect(pdf.contents.join("").includes(hexOf("FCC N° FCC-26-0001"))).toBe(true);
    expect(pdf.contents.join("").includes(hexOf(`Huella del presupuesto aprobado: ${"ab".repeat(8)}`))).toBe(true);
  });
});
