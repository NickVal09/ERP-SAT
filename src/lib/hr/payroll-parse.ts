/**
 * Lectura de la PLANILLA MENSUAL (Excel .xlsx / .xlsm) con exceljs. Busca la
 * fila de encabezados (APELLIDOS … DNI), une las filas combinadas del bloque
 * de encabezados (filas 10 a 12 en el formato SAT), verifica las letras del
 * formato contra el texto y, si no coinciden, ubica las columnas por el texto.
 * Lee las filas hasta «TOTAL PLANILLA» y la leyenda de colores (PERSONAL
 * ACTIVO, PERSONAL DE BAJA…). Solo lectura: no toca la base.
 *
 * Usa exceljs y jszip: impórtese solo desde el servidor o las pruebas.
 */
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { cellText } from "@/lib/inventory/import-parse";
import type { PayrollRow } from "./payroll-import";
import { foldText, headerMatches, REQUIRED_FIELDS, resolveColumns, type PayrollField, type ResolvedColumn } from "./payroll-rules";

/** Filas iniciales donde se busca el encabezado. */
const HEADER_SCAN_ROWS = 40;
/** Filas que puede ocupar el bloque de encabezados (celdas combinadas). */
const HEADER_BLOCK_MAX = 4;
/** Columnas que se revisan (la planilla SAT llega a BI = 61). */
const MAX_COLS = 200;
/** Filas que se revisan después de los datos para hallar la leyenda. */
const LEGEND_SCAN_ROWS = 40;

export interface PayrollSheetInfo {
  name: string;
  hidden: boolean;
  /** Tiene la fila de encabezados de la planilla */
  hasHeader: boolean;
}

export interface ParsedPayroll {
  sheets: PayrollSheetInfo[];
  /** Hoja leída */
  sheet: string;
  /** Filas del bloque de encabezados (primera y última) */
  headerRows: [number, number] | null;
  columns: Partial<Record<PayrollField, ResolvedColumn>>;
  missing: PayrollField[];
  rows: PayrollRow[];
  legend: { label: string; color: string }[];
  /** Datos del encabezado de la planilla (Periodo, RUC, Denominación) */
  title: { period: string | null; ruc: string | null; company: string | null };
  /** Problema que impide importar la hoja (sin encabezado, faltan columnas obligatorias) */
  problem: string | null;
}

// -----------------------------------------------------------------------------
//  Celdas de fecha ISO (t="d")
// -----------------------------------------------------------------------------

/**
 * Algunas planillas guardan las fechas como celdas ISO 8601 (`<c t="d"><v>2024-11-04</v>`).
 * exceljs las lee como número (2024 → 16/07/1905). Antes de cargar el libro se
 * convierten al número de serie de Excel, que exceljs entrega como fecha.
 */
export async function fixIsoDateCells(data: Uint8Array): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(data);
  const sheets = Object.keys(zip.files).filter((n) => /^xl\/worksheets\/[^/]+\.xml$/i.test(n));
  const workbookXml = (await zip.file("xl/workbook.xml")?.async("string")) ?? "";
  const date1904 = /date1904="(1|true)"/i.test(workbookXml);
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  let changed = false;
  for (const name of sheets) {
    const xml = await zip.file(name)!.async("string");
    if (!xml.includes('t="d"')) continue;
    const fixed = xml.replace(/<c\b([^>]*?)\st="d"([^>]*)>\s*<v>([^<]*)<\/v>/g, (whole, a: string, b: string, value: string) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?)?/.exec(value.trim());
      if (!m) return `<c${a} t="inlineStr"${b}><is><t>${value}</t></is>`;
      const ms = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0), Math.floor(+(m[6] ?? 0)));
      changed = true;
      return `<c${a}${b}><v>${(ms - epoch) / 86_400_000}</v>`;
    });
    zip.file(name, fixed);
  }
  return changed ? zip.generateAsync({ type: "uint8array", compression: "DEFLATE" }) : data;
}

// -----------------------------------------------------------------------------
//  Hoja
// -----------------------------------------------------------------------------

function rowTexts(ws: ExcelJS.Worksheet, r: number, maxCol: number): (string | null)[] {
  const row = ws.getRow(r);
  const out: (string | null)[] = [];
  for (let c = 1; c <= maxCol; c++) out.push(cellText(row.getCell(c).value));
  return out;
}

const isNameHeader = (t: string | null) => headerMatches("name", [t]);
const isDniHeader = (t: string | null) => headerMatches("dni", [t]);

/** Un encabezado es un rótulo corto (no una nota o instrucción). */
const HEADER_MAX_LENGTH = 70;

/** Fila de encabezados: la primera con APELLIDOS… y, en otra celda, DNI / CARNET. */
function findHeaderRow(ws: ExcelJS.Worksheet, maxCol: number): { row: number; nameCol: number } | null {
  for (let r = 1; r <= Math.min(ws.rowCount, HEADER_SCAN_ROWS); r++) {
    const texts = rowTexts(ws, r, maxCol).map((t) => (t && t.length <= HEADER_MAX_LENGTH ? t : null));
    const nameIdx = texts.findIndex(isNameHeader);
    if (nameIdx >= 0 && texts.some((t, i) => i !== nameIdx && isDniHeader(t))) return { row: r, nameCol: nameIdx + 1 };
  }
  return null;
}

/** Color de relleno de una celda como llave (argb o tema + matiz); blanco o sin relleno = null. */
function fillKey(cell: ExcelJS.Cell): string | null {
  const fill = cell.fill as ExcelJS.FillPattern | undefined;
  if (!fill || fill.type !== "pattern" || fill.pattern === "none") return null;
  const c = fill.fgColor as { argb?: string; theme?: number; tint?: number } | undefined;
  if (!c) return null;
  if (c.argb) return /^(FF)?FFFFFF$/i.test(c.argb) ? null : `argb:${c.argb.toUpperCase()}`;
  if (c.theme != null) return c.theme === 0 && !c.tint ? null : `theme:${c.theme}:${c.tint ?? 0}`;
  return null;
}

function sheetTitle(ws: ExcelJS.Worksheet, untilRow: number, maxCol: number) {
  const title = { period: null as string | null, ruc: null as string | null, company: null as string | null };
  for (let r = 1; r < untilRow; r++) {
    const texts = rowTexts(ws, r, Math.min(maxCol, 30));
    texts.forEach((t, i) => {
      const f = foldText(t).replace(/[^A-Z]/g, "");
      const next = texts.slice(i + 1).find((x) => x != null) ?? null;
      if (!next) return;
      if (f === "PERIODO" && !title.period) title.period = next;
      else if (f === "RUC" && !title.ruc) title.ruc = next;
      else if (f === "DENOMINACION" && !title.company) title.company = next;
    });
  }
  return title;
}

/** Lee una hoja ya cargada. */
export function parsePayrollSheet(wb: ExcelJS.Workbook, sheetName?: string | null): ParsedPayroll {
  const sheets: PayrollSheetInfo[] = wb.worksheets.map((ws) => {
    const maxCol = Math.min(Math.max(ws.columnCount, ws.actualColumnCount, 1), MAX_COLS);
    return { name: ws.name, hidden: !!ws.state && ws.state !== "visible", hasHeader: findHeaderRow(ws, maxCol) != null };
  });
  const wanted = sheetName?.trim();
  const ws =
    (wanted ? wb.worksheets.find((w) => w.name === sheetName) ?? wb.worksheets.find((w) => w.name.trim() === wanted) : undefined) ??
    wb.worksheets.find((w) => foldText(w.name) === "PLANILLA" && sheets.find((s) => s.name === w.name)?.hasHeader) ??
    wb.worksheets.find((w) => sheets.find((s) => s.name === w.name && !s.hidden && s.hasHeader)) ??
    wb.worksheets.find((w) => !w.state || w.state === "visible") ??
    wb.worksheets[0];
  const empty: ParsedPayroll = {
    sheets,
    sheet: ws?.name ?? "",
    headerRows: null,
    columns: {},
    missing: [...REQUIRED_FIELDS],
    rows: [],
    legend: [],
    title: { period: null, ruc: null, company: null },
    problem: null,
  };
  if (!ws) return { ...empty, problem: "El libro no tiene hojas." };

  const maxCol = Math.min(Math.max(ws.columnCount, ws.actualColumnCount, 1), MAX_COLS);
  const found = findHeaderRow(ws, maxCol);
  if (!found) {
    return { ...empty, problem: `La hoja «${ws.name.trim()}» no tiene la fila de encabezados de la planilla (APELLIDOS Y NOMBRES, DNI…). Elija otra hoja.` };
  }

  // Bloque de encabezados: filas siguientes que repiten el encabezado de nombres (celdas combinadas)
  let last = found.row;
  while (last - found.row + 1 < HEADER_BLOCK_MAX && isNameHeader(cellText(ws.getRow(last + 1).getCell(found.nameCol).value))) last++;
  const headers = new Map<number, string[]>();
  for (let r = found.row; r <= last; r++) {
    rowTexts(ws, r, maxCol).forEach((t, i) => {
      if (!t) return;
      const list = headers.get(i + 1) ?? [];
      if (!list.includes(t)) list.push(t);
      headers.set(i + 1, list);
    });
  }
  const { columns, missing } = resolveColumns(headers);
  const title = sheetTitle(ws, found.row, maxCol);
  const missingRequired = missing.filter((f) => REQUIRED_FIELDS.includes(f));
  if (missingRequired.length) {
    return { ...empty, headerRows: [found.row, last], columns, missing, title, problem: `Faltan columnas obligatorias: ${missingRequired.join(", ")}.` };
  }

  const nameCol = columns.name!.col;
  const colorCol = nameCol > 1 ? nameCol - 1 : nameCol;
  const rows: (PayrollRow & { color: string | null })[] = [];
  let stop = ws.rowCount + 1;
  for (let r = last + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const get = (f: PayrollField) => (columns[f] ? cellText(row.getCell(columns[f]!.col).value) : null);
    const name = get("name");
    const dni = get("dni");
    const marks = [name, get("jobTitle"), dni].map((t) => foldText(t));
    if (marks.some((t) => /^TOTAL\b/.test(t)) || marks[0] === "LEYENDA") {
      stop = r;
      break;
    }
    if (!name && !dni) continue;
    rows.push({
      id: `${ws.name}!${r}`,
      row: r,
      name,
      jobTitle: get("jobTitle"),
      dni,
      hireDate: get("hireDate"),
      endDate: get("endDate"),
      familyFlag: get("familyFlag"),
      salary: get("salary"),
      familyAmount: get("familyAmount"),
      pension: get("pension"),
      cuspp: get("cuspp"),
      bank: get("bank"),
      account: get("account"),
      legend: null,
      color: fillKey(row.getCell(colorCol)),
    });
  }

  // Leyenda: «LEYENDA» y debajo filas con un color y su etiqueta
  const legend: { label: string; color: string }[] = [];
  const legendEnd = Math.min(ws.rowCount, stop + LEGEND_SCAN_ROWS);
  let legendRow: number | null = null;
  for (let r = stop; r <= legendEnd && legendRow == null; r++) {
    if (rowTexts(ws, r, nameCol + 2).some((t) => foldText(t) === "LEYENDA")) legendRow = r;
  }
  if (legendRow != null) {
    for (let r = legendRow + 1; r <= Math.min(ws.rowCount, legendRow + 12); r++) {
      const row = ws.getRow(r);
      let color: string | null = null;
      let label: string | null = null;
      for (let c = 1; c <= nameCol + 2 && !(color && label); c++) {
        const cell = row.getCell(c);
        color ??= fillKey(cell);
        label ??= cellText(cell.value);
      }
      if (color && label && !legend.some((l) => l.color === color)) legend.push({ label, color });
    }
  }
  const labelOf = new Map(legend.map((l) => [l.color, l.label] as const));

  return {
    sheets,
    sheet: ws.name,
    headerRows: [found.row, last],
    columns,
    missing,
    rows: rows.map(({ color, ...r }) => ({ ...r, legend: color ? (labelOf.get(color) ?? null) : null })),
    legend,
    title,
    problem: rows.length === 0 ? `La hoja «${ws.name.trim()}» no tiene filas de personal debajo de los encabezados.` : null,
  };
}

/** Carga el .xlsx / .xlsm (Buffer / ArrayBuffer) y lee la hoja elegida (por defecto PLANILLA). */
export async function parsePayrollWorkbook(data: ArrayBuffer | Uint8Array, sheetName?: string | null): Promise<ParsedPayroll> {
  const bytes = await fixIsoDateCells(data instanceof Uint8Array ? data : new Uint8Array(data));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ExcelJS.Buffer);
  return parsePayrollSheet(wb, sheetName);
}
