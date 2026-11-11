// Sin "server-only": lo usan el servicio de TDR y sus pruebas (vitest). Usa
// jszip, exceljs y pdfjs-dist (Node): impórtese solo desde el servidor.
import { existsSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { analyzeTdr, DEFAULT_UNIT_CODES, type TdrAnalysis, type TdrCell } from "@/lib/quotes/tdr-parser";

/**
 * Lectura de los Términos de Referencia que entrega el cliente:
 *
 *   PDF   → pdfjs-dist (build «legacy» para Node; el worker corre en el mismo hilo)
 *   Word  → jszip: párrafos y tablas de word/document.xml
 *   Excel → exceljs: todas las hojas, fila por fila
 *
 * El formato se reconoce por el contenido (firma %PDF o ZIP con word/ o xl/),
 * no por la extensión. Un PDF escaneado (solo imágenes) no tiene texto: queda
 * como adjunto (SIN_TEXTO) y las partidas se registran a mano.
 */

export type TdrFormat = "pdf" | "docx" | "xlsx";

export const TDR_MIME: Record<TdrFormat, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export const TDR_MAX_BYTES = 25 * 1024 * 1024;
/** Texto guardado para consulta (lo demás se descarta) */
const MAX_TEXT = 400_000;
const MAX_PDF_PAGES = 150;
const MAX_SHEET_ROWS = 5_000;
const MAX_SHEET_COLS = 60;
/** Menos caracteres que esto (sin espacios) = sin texto útil */
const MIN_TEXT_CHARS = 20;

// -----------------------------------------------------------------------------
//  Formato
// -----------------------------------------------------------------------------

const isPdf = (b: Uint8Array) => Buffer.from(b.subarray(0, 1024)).toString("latin1").includes("%PDF-");
const isZip = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
const isOle = (b: Uint8Array) => b.length > 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;

/** Formato real del archivo; null si no es PDF, .docx ni .xlsx. Lanza un mensaje claro para .doc/.xls. */
export async function detectTdrFormat(bytes: Uint8Array): Promise<TdrFormat | null> {
  if (isPdf(bytes)) return "pdf";
  if (isOle(bytes)) throw new TdrFormatError("Es un archivo de Office antiguo (.doc / .xls). Ábralo y guárdelo como .docx o .xlsx antes de cargarlo.");
  if (!isZip(bytes)) return null;
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    return null;
  }
  if (zip.file("word/document.xml")) return "docx";
  if (zip.file("xl/workbook.xml")) return "xlsx";
  return null;
}

export class TdrFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TdrFormatError";
  }
}

// -----------------------------------------------------------------------------
//  Word (.docx)
// -----------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decodeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? "";
  });

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

export interface DocxContent {
  /** Párrafos fuera de tablas */
  lines: string[];
  /** Tablas: filas × celdas */
  tables: string[][][];
  /** Texto en el orden del documento (las filas de tabla con « | ») */
  text: string;
}

/**
 * Párrafos y tablas de word/document.xml, en orden. Un lector de etiquetas
 * basta: w:p (párrafo), w:t (texto), w:tab, w:br, w:tbl / w:tr / w:tc (tabla).
 * Tablas anidadas se aplanan dentro de su celda.
 */
export function parseDocumentXml(xml: string): DocxContent {
  const TAG = /<(\/?)w:(tbl|tr|tc|p|t|tab|br|cr)(?=[\s>/])[^>]*?(\/?)>|<[^>]*>|([^<]+)/g;
  type Table = { rows: string[][]; row: string[] | null; cell: string[] | null };
  const lines: string[] = [];
  const tables: string[][][] = [];
  const ordered: string[] = [];
  const tableStack: Table[] = [];
  const paraStack: string[] = [];
  let inText = false;

  const appendText = (s: string) => {
    if (paraStack.length) paraStack[paraStack.length - 1] += s;
  };

  for (const m of xml.matchAll(TAG)) {
    const [, close, name, selfClose, text] = m;
    if (text !== undefined) {
      if (inText) appendText(decodeXml(text));
      continue;
    }
    if (!name) continue;
    switch (name) {
      case "t":
        inText = !close && !selfClose;
        break;
      case "tab":
        if (!close) appendText("\t");
        break;
      case "br":
      case "cr":
        if (!close) appendText(" ");
        break;
      case "p": {
        if (selfClose) break;
        if (!close) {
          paraStack.push("");
          break;
        }
        const p = squash(paraStack.pop() ?? "");
        const table = tableStack[tableStack.length - 1];
        if (table?.cell) {
          if (p) table.cell.push(p);
        } else if (!tableStack.length && p) {
          lines.push(p);
          ordered.push(p);
        }
        break;
      }
      case "tbl": {
        if (!close) {
          tableStack.push({ rows: [], row: null, cell: null });
          break;
        }
        const t = tableStack.pop();
        if (!t) break;
        const parent = tableStack[tableStack.length - 1];
        if (parent?.cell) parent.cell.push(...t.rows.map((r) => r.filter(Boolean).join(" | ")));
        else {
          tables.push(t.rows);
          ordered.push(...t.rows.map((r) => r.join(" | ")).filter((r) => r.replace(/[|\s]/g, "")));
        }
        break;
      }
      case "tr": {
        const t = tableStack[tableStack.length - 1];
        if (!t) break;
        if (!close) t.row = [];
        else {
          if (t.row) t.rows.push(t.row);
          t.row = null;
        }
        break;
      }
      case "tc": {
        const t = tableStack[tableStack.length - 1];
        if (!t) break;
        if (!close) t.cell = [];
        else {
          if (t.row) t.row.push(squash((t.cell ?? []).join(" ")));
          t.cell = null;
        }
        break;
      }
    }
  }
  return { lines, tables, text: ordered.join("\n") };
}

export async function extractDocx(bytes: Uint8Array): Promise<DocxContent> {
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file("word/document.xml")?.async("string");
  if (xml == null) throw new TdrFormatError("El Word no tiene el cuerpo del documento (word/document.xml).");
  return parseDocumentXml(xml);
}

// -----------------------------------------------------------------------------
//  Excel (.xlsx)
// -----------------------------------------------------------------------------

function cellValue(v: ExcelJS.CellValue | undefined): TdrCell {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") return squash(v) || null;
  if (typeof v === "boolean") return v ? "SI" : "NO";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("richText" in v && Array.isArray(v.richText)) return squash(v.richText.map((t) => t.text ?? "").join("")) || null;
    if ("error" in v) return null;
    if ("formula" in v || "sharedFormula" in v) {
      const r = (v as { result?: unknown }).result;
      return r == null || (typeof r === "object" && !(r instanceof Date)) ? null : cellValue(r as ExcelJS.CellValue);
    }
    if ("text" in v) {
      const t = (v as { text?: unknown }).text;
      return typeof t === "string" ? squash(t) || null : t && typeof t === "object" ? cellValue(t as ExcelJS.CellValue) : null;
    }
  }
  return null;
}

export interface XlsxContent {
  sheets: { name: string; rows: TdrCell[][] }[];
  text: string;
}

export async function extractXlsx(bytes: Uint8Array): Promise<XlsxContent> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ExcelJS.Buffer);
  const sheets: XlsxContent["sheets"] = [];
  const text: string[] = [];
  wb.eachSheet((ws) => {
    const rows: TdrCell[][] = [];
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      if (n > MAX_SHEET_ROWS) return;
      const cells: TdrCell[] = [];
      const last = Math.min(row.cellCount, MAX_SHEET_COLS);
      for (let c = 1; c <= last; c++) cells.push(cellValue(row.getCell(c).value));
      while (cells.length && cells[cells.length - 1] == null) cells.pop();
      if (cells.some((c) => c != null)) rows.push(cells);
    });
    sheets.push({ name: ws.name, rows });
    if (rows.length) {
      text.push(`— Hoja «${ws.name}» —`);
      for (const r of rows) text.push(r.map((c) => (c == null ? "" : String(c))).join(" | "));
    }
  });
  return { sheets, text: text.join("\n") };
}

// -----------------------------------------------------------------------------
//  PDF
// -----------------------------------------------------------------------------

type Pdfjs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjsLoading: Promise<Pdfjs> | null = null;

/**
 * pdf.js para Node. En Node no hay Web Worker: pdf.js usa un «worker falso» en el
 * mismo hilo y, para cargarlo, haría un import() relativo a su propio archivo
 * (que falla si el código quedó empaquetado). Importar antes el worker lo
 * registra en globalThis.pdfjsWorker y pdf.js lo usa directamente.
 */
function loadPdfjs(): Promise<Pdfjs> {
  pdfjsLoading ??= (async () => {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    if (!(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker) await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
    return pdfjs;
  })().catch((e) => {
    pdfjsLoading = null;
    throw e;
  });
  return pdfjsLoading;
}

/** Carpeta de recursos de pdf.js (CMaps, fuentes estándar) si está instalada; pdf.js exige «/» final. */
function pdfjsAsset(dir: string): string | undefined {
  const full = path.join(process.cwd(), "node_modules", "pdfjs-dist", dir);
  return existsSync(full) ? `${full}/` : undefined;
}

export interface PdfContent {
  pages: number;
  /** Páginas leídas (máx. 150) */
  readPages: number;
  lines: string[];
  text: string;
}

type TextItem = { str: string; hasEOL: boolean; transform: number[]; width: number; height: number };

export async function extractPdf(bytes: Uint8Array): Promise<PdfContent> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({
    // Copia: pdf.js puede transferir (vaciar) el buffer que recibe
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
    cMapUrl: pdfjsAsset("cmaps"),
    cMapPacked: true,
    standardFontDataUrl: pdfjsAsset("standard_fonts"),
  });
  try {
    const doc = await task.promise;
    const lines: string[] = [];
    const readPages = Math.min(doc.numPages, MAX_PDF_PAGES);
    for (let p = 1; p <= readPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      let line = "";
      let lastY: number | null = null;
      let lastEnd: number | null = null;
      const flush = () => {
        const t = line.replace(/[ \t]+$/, "");
        if (t.trim()) lines.push(t.trim());
        line = "";
        lastEnd = null;
      };
      for (const raw of content.items) {
        if (!("str" in raw)) continue;
        const it = raw as TextItem;
        const x = it.transform[4] ?? 0;
        const y = it.transform[5] ?? 0;
        // Cambio de renglón sin marca de fin de línea
        if (lastY != null && Math.abs(y - lastY) > Math.max(2, (it.height || 10) * 0.6) && line.trim()) flush();
        if (lastEnd != null && it.str && x - lastEnd > 1 && !/\s$/.test(line) && !/^\s/.test(it.str)) line += x - lastEnd > 12 ? "  " : " ";
        line += it.str;
        lastY = y;
        lastEnd = x + (it.width || 0);
        if (it.hasEOL) {
          flush();
          lastY = null;
        }
      }
      flush();
      page.cleanup();
    }
    const out = { pages: doc.numPages, readPages, lines, text: lines.join("\n") };
    await doc.destroy();
    return out;
  } finally {
    await task.destroy().catch(() => undefined);
  }
}

// -----------------------------------------------------------------------------
//  Proceso completo
// -----------------------------------------------------------------------------

export type TdrParseStatus = "PROCESADO" | "SIN_TEXTO" | "ERROR";

export interface TdrExtraction {
  status: TdrParseStatus;
  message: string;
  text: string | null;
  analysis: TdrAnalysis | null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function summarizeAnalysis(a: TdrAnalysis): string {
  const parts = [
    plural(a.items.length, "partida sugerida", "partidas sugeridas"),
    a.term?.days ? `plazo de ${a.term.days} días${a.term.dayType === "HABILES" ? " hábiles" : a.term.dayType === "CALENDARIO" ? " calendario" : ""}` : "sin plazo detectado",
    plural(a.conditions.length, "condición comercial", "condiciones comerciales"),
  ];
  return `${parts.join(", ")}. Revíselas y corríjalas antes de usarlas.`;
}

function pdfError(e: unknown): string {
  const name = e instanceof Error ? e.name : "";
  if (name === "PasswordException") return "El PDF está protegido con contraseña: no se pudo leer su texto. Quedó guardado como adjunto.";
  if (name === "InvalidPDFException") return "El PDF está dañado o incompleto: no se pudo leer su texto. Quedó guardado como adjunto.";
  return "No se pudo leer el texto del archivo. Quedó guardado como adjunto; registre las partidas y condiciones a mano.";
}

/**
 * Extrae el texto y propone partidas, plazo y condiciones. Nunca lanza: un
 * archivo ilegible queda como ERROR y uno sin texto (escaneo) como SIN_TEXTO.
 */
export async function extractTdr(bytes: Uint8Array, format: TdrFormat, units: readonly string[] = DEFAULT_UNIT_CODES): Promise<TdrExtraction> {
  try {
    let lines: string[] = [];
    let tables: TdrCell[][][] = [];
    let text = "";
    let note = "";
    if (format === "pdf") {
      const pdf = await extractPdf(bytes);
      lines = pdf.lines;
      text = pdf.text;
      if (pdf.readPages < pdf.pages) note = ` Se leyeron las primeras ${pdf.readPages} de ${pdf.pages} páginas.`;
    } else if (format === "docx") {
      const doc = await extractDocx(bytes);
      lines = doc.lines;
      tables = doc.tables;
      text = doc.text;
    } else {
      const xlsx = await extractXlsx(bytes);
      tables = xlsx.sheets.map((s) => s.rows);
      text = xlsx.text;
    }
    // Caracteres de control (frecuentes en PDF): PostgreSQL no los admite
    const ctl = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
    lines = lines.map(ctl);
    tables = tables.map((t) => t.map((r) => r.map((c) => (typeof c === "string" ? ctl(c) : c))));
    text = ctl(text);
    if (text.replace(/\s/g, "").length < MIN_TEXT_CHARS) {
      return {
        status: "SIN_TEXTO",
        message:
          format === "pdf"
            ? "El PDF no tiene texto seleccionable (probablemente es un escaneo). Quedó guardado como adjunto: registre las partidas, el plazo y las condiciones a mano."
            : "El archivo no tiene texto. Quedó guardado como adjunto: registre las partidas, el plazo y las condiciones a mano.",
        text: null,
        analysis: { items: [], term: null, conditions: [] },
      };
    }
    const analysis = analyzeTdr({ lines, tables }, units);
    const stored = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n[… texto recortado …]` : text;
    return { status: "PROCESADO", message: summarizeAnalysis(analysis) + note, text: stored, analysis };
  } catch (e) {
    if (e instanceof TdrFormatError) return { status: "ERROR", message: e.message, text: null, analysis: null };
    const known = e instanceof Error && (e.name === "PasswordException" || e.name === "InvalidPDFException");
    if (!known) console.error("No se pudo procesar el TDR", e);
    return { status: "ERROR", message: pdfError(e), text: null, analysis: null };
  }
}
