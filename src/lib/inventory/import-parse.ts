/**
 * Lectura del Excel institucional de inventario con exceljs. Cada hoja visible
 * tiene su propia fila de encabezados (debajo de títulos combinados): se busca
 * la fila que contiene UBICACIÓN y DESCRIPCIÓN y las columnas se asignan por el
 * texto del encabezado, no por su posición. Solo lectura: no toca la base.
 *
 * Usa exceljs: impórtese solo desde el servidor o las pruebas.
 */
import ExcelJS from "exceljs";
import { cleanText, FIELD_LABEL, headerField, isHeaderRow, type ImportField } from "./import-rules";
import type { ImportRow, ImportSheetInfo } from "./import-plan";

/** Filas iniciales donde se busca el encabezado. */
const HEADER_SCAN_ROWS = 40;
/** Campos que hacen que una fila cuente como dato (ubicación u observaciones solas no). */
const DATA_FIELDS: readonly ImportField[] = ["description", "brand", "model", "serial", "unit", "stock", "cost"];

export type ParsedSheet = ImportSheetInfo;

export interface ParsedWorkbook {
  sheets: ParsedSheet[];
  rows: ImportRow[];
  /** Hojas ocultas que no se leyeron */
  hiddenSheets: string[];
}

/** Texto de una celda de exceljs (texto enriquecido, fórmula, hipervínculo, fecha…); vacía = null. */
export function cellText(value: ExcelJS.CellValue | undefined): string | null {
  if (value == null) return null;
  if (typeof value === "string") return cleanText(value);
  if (typeof value === "number") return Number.isFinite(value) ? cleanText(numberText(value)) : null;
  if (typeof value === "boolean") return value ? "SI" : "NO";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    if ("richText" in value && Array.isArray(value.richText)) return cleanText(value.richText.map((t) => t.text ?? "").join(""));
    if ("error" in value) return null;
    if ("formula" in value || "sharedFormula" in value) {
      const result = (value as { result?: unknown }).result;
      return result == null || (typeof result === "object" && !(result instanceof Date) && "error" in result) ? null : cellText(result as ExcelJS.CellValue);
    }
    if ("text" in value) {
      const t = (value as { text?: unknown }).text;
      return typeof t === "string" ? cleanText(t) : t && typeof t === "object" && "richText" in t ? cellText(t as ExcelJS.CellValue) : null;
    }
  }
  return null;
}

/** 2011704202401 → "2011704202401" (sin notación científica); 0.1+0.2 → "0.3". */
function numberText(n: number) {
  if (Number.isInteger(n)) return Math.abs(n) < 1e21 ? n.toLocaleString("en-US", { useGrouping: false }) : String(n);
  return String(Number(n.toPrecision(12)));
}

function rowTexts(ws: ExcelJS.Worksheet, r: number, maxCol: number): (string | null)[] {
  const row = ws.getRow(r);
  const out: (string | null)[] = [];
  for (let c = 1; c <= maxCol; c++) out.push(cellText(row.getCell(c).value));
  return out;
}

/** Lee las hojas visibles de un libro ya cargado. */
export function parseInventorySheets(wb: ExcelJS.Workbook): ParsedWorkbook {
  const sheets: ParsedSheet[] = [];
  const rows: ImportRow[] = [];
  const hiddenSheets: string[] = [];

  for (const ws of wb.worksheets) {
    if (ws.state && ws.state !== "visible") {
      hiddenSheets.push(ws.name);
      continue;
    }
    const maxCol = Math.max(ws.columnCount, ws.actualColumnCount, 1);
    const lastRow = ws.rowCount;
    let headerRow: number | null = null;
    let headers: (string | null)[] = [];
    for (let r = 1; r <= Math.min(lastRow, HEADER_SCAN_ROWS); r++) {
      const texts = rowTexts(ws, r, maxCol);
      if (isHeaderRow(texts)) {
        headerRow = r;
        headers = texts;
        break;
      }
    }
    if (headerRow == null) {
      // Hojas auxiliares (resúmenes, listas) se informan pero no se leen
      if (lastRow > 0) sheets.push({ name: ws.name, headerRow: null, columns: {}, ignored: [], rows: 0, notes: ["No tiene fila de encabezados con UBICACIÓN y DESCRIPCIÓN: no se lee."] });
      continue;
    }

    const colOf: Partial<Record<ImportField, number>> = {};
    const columns: Partial<Record<ImportField, string>> = {};
    const ignored: string[] = [];
    headers.forEach((h, i) => {
      if (!h) return;
      const field = headerField(h);
      if (field && colOf[field] == null) {
        colOf[field] = i + 1;
        columns[field] = h;
      } else ignored.push(h);
    });
    const notes: string[] = [];
    for (const f of ["unit", "stock"] as const) if (colOf[f] == null) notes.push(`No tiene columna de ${FIELD_LABEL[f].toLowerCase()}.`);

    let count = 0;
    for (let r = headerRow + 1; r <= lastRow; r++) {
      const row = ws.getRow(r);
      const get = (f: ImportField) => (colOf[f] == null ? null : cellText(row.getCell(colOf[f]!).value));
      const values = {
        location: get("location"),
        description: get("description"),
        brand: get("brand"),
        model: get("model"),
        serial: get("serial"),
        unit: get("unit"),
        stock: get("stock"),
        cost: get("cost"),
        notes: get("notes"),
        delivery: get("delivery"),
      };
      if (!DATA_FIELDS.some((f) => values[f as keyof typeof values] != null)) continue;
      rows.push({ id: `${ws.name}!${r}`, sheet: ws.name, row: r, ...values });
      count++;
    }
    sheets.push({ name: ws.name, headerRow, columns, ignored, rows: count, notes });
  }
  return { sheets, rows, hiddenSheets };
}

/** Carga el .xlsx (Buffer / ArrayBuffer) y lee sus hojas visibles. */
export async function parseInventoryWorkbook(data: ArrayBuffer | Uint8Array): Promise<ParsedWorkbook> {
  const wb = new ExcelJS.Workbook();
  const buffer = data instanceof Uint8Array ? data : new Uint8Array(data);
  await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  return parseInventorySheets(wb);
}
