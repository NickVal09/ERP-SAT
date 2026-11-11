import { Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from "docx";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { detectTdrFormat, extractTdr, parseDocumentXml, TdrFormatError } from "../tdr-extract";

// Datos ficticios

/** PDF mínimo de una página con texto Helvetica (una línea por elemento). */
function makePdf(lines: string[]): Buffer {
  const esc = (l: string) => l.replace(/[()\\]/g, (c) => `\\${c}`);
  const content = ["BT", "/F1 11 Tf", "14 TL", "50 780 Td", ...lines.map((l) => `(${esc(l)}) Tj T*`), "ET"].join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const cell = (text: string) => new TableCell({ children: [new Paragraph(text)] });

async function makeDocx(): Promise<Buffer> {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ children: [new TextRun({ text: "TÉRMINOS DE REFERENCIA", bold: true })] }),
          new Paragraph("Servicio de mantenimiento de fajas transportadoras — Planta Ficticia."),
          new Paragraph("El plazo de ejecución del servicio será de veinte (20) días calendario."),
          new Paragraph("Forma de pago: factura a 45 días, previa conformidad del servicio."),
          new Table({
            rows: [
              new TableRow({ children: [cell("Ítem"), cell("Descripción"), cell("Und."), cell("Metrado")] }),
              new TableRow({ children: [cell("1"), cell("MECÁNICA"), cell(""), cell("")] }),
              new TableRow({ children: [cell("1.01"), cell("Cambio de polines de carga"), cell("und"), cell("24")] }),
              new TableRow({ children: [cell("1.02"), cell("Empalme vulcanizado de faja"), cell("glb"), cell("1")] }),
            ],
          }),
          new Paragraph("Todo el personal deberá contar con SCTR vigente."),
        ],
      },
    ],
  });
  return Packer.toBuffer(doc);
}

async function makeXlsx(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Metrados");
  ws.addRow(["PRESUPUESTO REFERENCIAL"]);
  ws.addRow([]);
  ws.addRow(["Item", "Descripción", "Unidad", "Cantidad"]);
  ws.addRow(["01", "TRABAJOS PRELIMINARES"]);
  ws.addRow(["01.01", "Movilización de equipos", "Glb", 1]);
  ws.addRow(["01.02", { richText: [{ text: "Andamio " }, { text: "multidireccional" }] }, "m2", { formula: "10*12", result: 120 }]);
  ws.addRow(["", "Total", "", 121]);
  const notes = wb.addWorksheet("Condiciones");
  notes.addRow(["Plazo de ejecución: 10 días hábiles."]);
  notes.addRow(["Se aplicará una penalidad de 0.5% por día de atraso."]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("formato por contenido", () => {
  it("reconoce PDF, Word y Excel", async () => {
    expect(await detectTdrFormat(makePdf(["Hola"]))).toBe("pdf");
    expect(await detectTdrFormat(await makeDocx())).toBe("docx");
    expect(await detectTdrFormat(await makeXlsx())).toBe("xlsx");
  });

  it("rechaza otros archivos", async () => {
    expect(await detectTdrFormat(Buffer.from("texto plano"))).toBeNull();
    const zip = new JSZip();
    zip.file("hola.txt", "x");
    expect(await detectTdrFormat(await zip.generateAsync({ type: "uint8array" }))).toBeNull();
    await expect(detectTdrFormat(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]))).rejects.toBeInstanceOf(TdrFormatError);
  });
});

describe("Word", () => {
  it("lee párrafos y tablas de document.xml", () => {
    const xml =
      '<w:document><w:body><w:p><w:r><w:t xml:space="preserve">Hola </w:t></w:r><w:r><w:t>&amp; chau</w:t></w:r></w:p>' +
      "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:tbl>" +
      "<w:p><w:pPr><w:tabs><w:tab w:val=\"left\" w:pos=\"720\"/></w:tabs></w:pPr><w:r><w:t>Fin</w:t></w:r></w:p></w:body></w:document>";
    expect(parseDocumentXml(xml)).toEqual({ lines: ["Hola & chau", "Fin"], tables: [[["A", "B"]]], text: "Hola & chau\nA | B\nFin" });
  });

  it("propone partidas de la tabla, plazo y condiciones", async () => {
    const r = await extractTdr(await makeDocx(), "docx");
    expect(r.status).toBe("PROCESADO");
    expect(r.analysis?.items).toEqual([
      { code: "1.01", description: "Cambio de polines de carga", unit: "und", quantity: 24 },
      { code: "1.02", description: "Empalme vulcanizado de faja", unit: "glb", quantity: 1 },
    ]);
    expect(r.analysis?.term).toMatchObject({ days: 20, dayType: "CALENDARIO" });
    expect(r.analysis?.conditions.map((c) => c.topic)).toEqual(["PAGO", "SEGUROS"]);
    expect(r.text).toContain("1.01 | Cambio de polines de carga | und | 24");
    expect(r.message).toMatch(/^2 partidas sugeridas, plazo de 20 días calendario, 2 condiciones comerciales/);
  });
});

describe("Excel", () => {
  it("lee todas las hojas, texto enriquecido y fórmulas", async () => {
    const r = await extractTdr(await makeXlsx(), "xlsx");
    expect(r.status).toBe("PROCESADO");
    expect(r.analysis?.items).toEqual([
      { code: "01.01", description: "Movilización de equipos", unit: "glb", quantity: 1 },
      { code: "01.02", description: "Andamio multidireccional", unit: "m2", quantity: 120 },
    ]);
    expect(r.analysis?.term).toMatchObject({ days: 10, dayType: "HABILES" });
    expect(r.analysis?.conditions.map((c) => c.topic)).toEqual(["PENALIDAD"]);
    expect(r.text).toContain("— Hoja «Condiciones» —");
  });

  it("un libro vacío queda SIN_TEXTO", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Hoja1");
    const r = await extractTdr(Buffer.from(await wb.xlsx.writeBuffer()), "xlsx");
    expect(r.status).toBe("SIN_TEXTO");
  });
});

describe("PDF", () => {
  it("extrae el texto con pdf.js y propone partidas y plazo", async () => {
    const bytes = makePdf([
      "TERMINOS DE REFERENCIA",
      "1.01 Desmontaje de motor eléctrico und 2",
      "1.02 Rebobinado de motor de 50 HP und 1",
      "Plazo de ejecución: 30 días calendario.",
      "La validez de la oferta será de 15 días.",
    ]);
    const r = await extractTdr(bytes, "pdf");
    expect(r.status).toBe("PROCESADO");
    expect(r.analysis?.items).toEqual([
      { code: "1.01", description: "Desmontaje de motor eléctrico", unit: "und", quantity: 2 },
      { code: "1.02", description: "Rebobinado de motor de 50 HP", unit: "und", quantity: 1 },
    ]);
    expect(r.analysis?.term).toMatchObject({ days: 30, dayType: "CALENDARIO" });
    expect(r.analysis?.conditions).toEqual([{ topic: "VALIDEZ", text: "La validez de la oferta será de 15 días." }]);
    // El buffer original no se vacía (se guarda después en disco)
    expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("un PDF sin texto (escaneo) queda SIN_TEXTO", async () => {
    const r = await extractTdr(makePdf([]), "pdf");
    expect(r.status).toBe("SIN_TEXTO");
    expect(r.message).toMatch(/escaneo/);
  });

  it("un PDF dañado queda ERROR sin lanzar", async () => {
    const r = await extractTdr(Buffer.from("%PDF-1.4\nbasura sin estructura"), "pdf");
    expect(r.status).toBe("ERROR");
    expect(r.analysis).toBeNull();
  });
});
