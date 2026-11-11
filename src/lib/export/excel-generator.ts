/**
 * Presupuesto en Excel (.xlsx) con el formato corporativo de SAT INDUSTRIALES S.A.C.
 * (cabecera con logo y datos de la empresa, bloque del cliente, colores de la
 * marca, moneda S/ o $) y fórmulas nativas auditables:
 *
 *   1 Resumen FCC         actividades (01.00.00…) con subtotales, composición del costo
 *                         directo, resumen económico (CD, GG, Utilidad, Valor de venta,
 *                         IGV, Total), control «Diferencia vs. ERP», condiciones de la
 *                         oferta (alcance, condiciones comerciales, forma de pago,
 *                         garantía, exclusiones) y firma
 *   2 Desagregado         cada partida: metrado × P.U. = parcial, repartido en mano de
 *                         obra · materiales · equipos · subcontratos
 *   3 APU                 cada partida: rendimiento, jornada, cuadrilla, consumo
 *                         unitario, precio y parcial por recurso
 *   4 Req. Personal (HH)  horas hombre por cargo y por categoría laboral
 *   5 Req. Materiales     cantidad neta + desperdicio = cantidad total
 *   6 Req. Equipos        horas máquina por equipo
 *   7 Req. Subcontratos
 *   8 GG.GG.              detalle de gastos generales (solo si son desagregados)
 *
 * Las fórmulas replican la política de redondeo del motor (S10: cantidades a 4
 * decimales, precios y parciales a 2) y llevan el resultado calculado por el
 * ERP como valor en caché: el libro muestra los mismos montos al abrirse y al
 * recalcular. La hoja Resumen incluye el control «Diferencia vs. ERP» (0.00).
 *
 * Función pura (sin base de datos): recibe los datos ya calculados por el motor.
 */
import ExcelJS from "exceljs";
import { BRAND_HEX } from "@/lib/brand";
import type { ApuQuantityMode, BudgetSummary, CategoryAmounts, ResourceCategory } from "@/lib/engine/types";
import { amountInWords } from "@/lib/fcc/amount-in-words";

// --- Contrato -----------------------------------------------------------------

export interface XlsxApuLine {
  code: string;
  name: string;
  unit: string;
  category: ResourceCategory;
  quantityMode: ApuQuantityMode;
  crew: number | null;
  /** CANTIDAD_FIJA: cantidad ingresada (antes del desperdicio) */
  baseQuantity: number | null;
  wastePct: number;
  percent: number | null;
  percentBase: ResourceCategory | null;
  /** Resultados del motor */
  quantity: number;
  unitPrice: number;
  partial: number;
}

export interface XlsxRow {
  id: string;
  childIds: string[];
  code: string;
  description: string;
  itemType: "TITULO" | "PARTIDA";
  level: number;
  unit: string | null;
  quantity: number;
  unitCost: number;
  total: number;
  byCategory: CategoryAmounts;
  /** Partida cotizada a precio unitario directo (sin APU) */
  directPrice: boolean;
  apu: { dailyOutput: number; dailyHours: number; unitCost: number; byCategory: CategoryAmounts; lines: XlsxApuLine[] } | null;
}

export interface XlsxOverheadLine {
  /** Grupo para agrupar el detalle (Personal técnico, SSOMA…) */
  group?: string;
  description: string;
  nature: "FIJO" | "VARIABLE";
  basis: "DIAS_HABILES" | "MESES" | "GLOBAL" | "DIAS_PLAZO";
  quantity: number;
  participation: number;
  duration: number;
  unitCost: number;
  partial: number;
  isSupervision: boolean;
}

export interface XlsxRequirement {
  code: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  total: number;
  /** Códigos de las partidas que lo consumen */
  sources: string;
  /** Mano de obra: categoría laboral · Equipos: tenencia (propio, alquilado…) */
  group?: string | null;
  /** Materiales: Σ metrado × cantidad base (sin desperdicio) */
  netQuantity?: number | null;
}

export interface XlsxTerms {
  scope: string | null;
  paymentTerms: string | null;
  deliveryTerms: string | null;
  warrantyTerms: string | null;
  exclusions: string | null;
  notes: string | null;
}

export interface BudgetXlsxData {
  company: {
    legalName: string;
    ruc: string;
    address?: string;
    phone?: string;
    email?: string;
    website?: string;
    /** "Área de Ingeniería" */
    area?: string;
    signatoryName?: string;
    signatoryTitle?: string;
  };
  logo?: { data: Uint8Array; extension: "png" | "jpeg"; width: number; height: number } | null;
  quote: {
    code: string;
    revision: string;
    title: string;
    status: string;
    clientName: string;
    clientRuc: string;
    /** "Ing. Ana Ruiz — Jefa de mantenimiento" */
    contact?: string | null;
    location: string | null;
    discipline?: string | null;
    currency: "PEN" | "USD";
    /** AAAA-MM-DD */
    quoteDate: string;
    validityDays?: number;
    executionDays: number | null;
    workingDays: number;
    dailyHours: number;
    /** AAAA-MM-DD */
    startDate?: string | null;
    endDate?: string | null;
    owner?: { name: string; title: string | null } | null;
    terms?: Partial<XlsxTerms>;
  };
  /** Filas del motor en preorden (título antes que sus hijos) */
  rows: XlsxRow[];
  markup: { ggMode: "PORCENTAJE" | "DESAGREGADO"; ggPercent: number; utilityPct: number; discountPct: number; igvRate: number; applyIgv: boolean };
  /** Supervisión prorrateada a las partidas (sale de GG y se suma al CD) */
  prorate: boolean;
  overhead: XlsxOverheadLine[];
  summary: BudgetSummary;
  requirements: Record<ResourceCategory, XlsxRequirement[]>;
}

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function budgetXlsxFileName(code: string, revision: string) {
  return `${code} Rev ${revision} - Presupuesto.xlsx`;
}

/** Nombres de las hojas (las fórmulas entre hojas los citan). */
export const XLSX_SHEETS = {
  summary: "Resumen FCC",
  breakdown: "Desagregado",
  apu: "APU",
  labor: "Req. Personal (HH)",
  material: "Req. Materiales",
  equipment: "Req. Equipos",
  subcontract: "Req. Subcontratos",
  overhead: "GG.GG.",
} as const;

/** Formato de moneda: Soles `S/ #,##0.00`, Dólares `$ #,##0.00`. */
export const MONEY_FORMAT = {
  PEN: '"S/ "#,##0.00;-"S/ "#,##0.00',
  USD: '"$ "#,##0.00;-"$ "#,##0.00',
} as const;

// --- Estilo -------------------------------------------------------------------

const FONT = "Arial";
const argb = (hex: string) => `FF${hex}`;
const COLOR = {
  navy: argb(BRAND_HEX.navy),
  blue: argb(BRAND_HEX.blue),
  text: argb(BRAND_HEX.text),
  subtle: argb(BRAND_HEX.subtle),
  border: argb(BRAND_HEX.border),
  zebra: argb(BRAND_HEX.zebra),
  /** Azul claro institucional: cabeceras de tabla y actividades */
  tint: "FFDCE8F4",
  white: "FFFFFFFF",
  okFill: "FFDCFCE7",
  okText: "FF166534",
  badFill: "FFFEE2E2",
  badText: "FF991B1B",
};
const THIN = { style: "thin" as const, color: { argb: COLOR.border } };
const GRID = { top: THIN, bottom: THIN, left: THIN, right: THIN };
const solid = (c: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb: c } });
const NUM = { qty: "#,##0.00##", qty4: "#,##0.0000", hours: "#,##0.00", pct: "0.00%", date: "dd/mm/yyyy" };
const CATS: ResourceCategory[] = ["MANO_DE_OBRA", "MATERIAL", "EQUIPO_HERRAMIENTA", "SUBCONTRATO"];
const CAT_LABEL: Record<ResourceCategory, string> = {
  MANO_DE_OBRA: "Mano de obra",
  MATERIAL: "Materiales",
  EQUIPO_HERRAMIENTA: "Equipos y herramientas",
  SUBCONTRATO: "Subcontratos",
};
const NATURE_LABEL = { FIJO: "Fijo", VARIABLE: "Variable" } as const;
const BASIS_LABEL = { DIAS_HABILES: "Días hábiles", MESES: "Meses", GLOBAL: "Global", DIAS_PLAZO: "Días de plazo" } as const;
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];
const MISSING = "No especificado en la cotización.";

type Value = string | number | Date | null | { formula: string; result: number };
interface Style {
  fmt?: string;
  bold?: boolean;
  italic?: boolean;
  size?: number;
  color?: string;
  fill?: string;
  align?: "left" | "right" | "center";
  valign?: "top" | "middle";
  indent?: number;
  wrap?: boolean;
  border?: boolean;
  rotate?: number;
  /** Reducir el texto hasta que entre en la celda (Excel «Reducir hasta ajustar») */
  shrink?: boolean;
}
/** Contexto de una hoja: libro, logo y formato de moneda. */
interface Ctx {
  d: BudgetXlsxData;
  logoId: number | null;
  money: string;
  /** Referencias de la hoja Desagregado (para conciliar las hojas Req.) */
  bd?: BreakdownRefs;
}

const f = (formula: string, result: number): Value => ({ formula, result });
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;
const colNum = (letters: string) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const colName = (n: number) => {
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};
/** Referencia absoluta a otra hoja: 'APU'!$J$12 */
const sheetRef = (sheet: string, ref: string) => `'${sheet}'!${ref.replace(/^([A-Z]+)(\d+)$/, "$$$1$$$2")}`;
const asDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`);
const fmtDate = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const addDays = (iso: string, days: number) => {
  const dt = asDate(iso);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
};
const pctLabel = (rate: number) => `${Number((rate * 100).toFixed(2))}%`;
/** Texto seguro dentro de un formato numérico personalizado (sin comillas). */
const fmtText = (s: string) => s.replace(/["\\]/g, "");

function put(ws: ExcelJS.Worksheet, ref: string, value: Value, s: Style = {}): ExcelJS.Cell {
  const c = ws.getCell(ref);
  c.value = value as ExcelJS.CellValue;
  c.font = { name: FONT, size: s.size ?? 9, bold: s.bold, italic: s.italic, color: { argb: s.color ?? COLOR.text } };
  if (s.fmt) c.numFmt = s.fmt;
  if (s.fill) c.fill = solid(s.fill);
  c.alignment = { vertical: s.valign ?? "middle", horizontal: s.align, indent: s.indent, wrapText: s.wrap, textRotation: s.rotate, shrinkToFit: s.shrink };
  if (s.border) c.border = GRID;
  return c;
}

/** Escribe en un rango combinado de una fila (bordes y relleno en todas sus celdas). */
function span(ws: ExcelJS.Worksheet, row: number, from: string, to: string, value: Value, s: Style = {}): ExcelJS.Cell {
  if (from !== to) ws.mergeCells(`${from}${row}:${to}${row}`);
  const c = put(ws, `${from}${row}`, value, s);
  for (let i = colNum(from) + 1; i <= colNum(to); i++) {
    const x = ws.getRow(row).getCell(i);
    if (s.border) x.border = GRID;
    if (s.fill) x.fill = solid(s.fill);
  }
  return c;
}

/** Alto de fila para que un texto quepa en el ancho del rango (Excel no ajusta celdas combinadas). */
function textHeight(ws: ExcelJS.Worksheet, text: string, from: string, to: string, size = 9) {
  let width = 0;
  for (let i = colNum(from); i <= colNum(to); i++) width += ws.getColumn(i).width ?? 9;
  const perLine = Math.max(8, Math.floor(width * 1.2 * (9 / size)));
  const lines = text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
  return lines * (size + 3.4) + 4;
}

function fitRow(ws: ExcelJS.Worksheet, row: number, parts: [string, string, string, number?][], min = 15) {
  ws.getRow(row).height = Math.max(min, ...parts.map(([text, from, to, size]) => textHeight(ws, text, from, to, size)));
}

function setWidths(ws: ExcelJS.Worksheet, widths: number[]) {
  // exceljs no escribe las columnas de ancho exactamente 9 (su "ancho por defecto")
  // y Excel las mostraría con 8.43: se fuerza un ancho distinto.
  ws.columns = widths.map((width) => ({ width: width === 9 ? 9.14 : width }));
}

/** Barra de sección: fondo azul marino, texto blanco. */
function bar(ws: ExcelJS.Worksheet, row: number, from: string, to: string, text: string) {
  span(ws, row, from, to, text, { bold: true, size: 10, color: COLOR.white, fill: COLOR.navy, indent: 1 });
  ws.getRow(row).height = Math.max(18, textHeight(ws, text, from, to, 10));
}

/** Cabecera de tabla; cada celda es "C" o un rango "C:F". */
function headCells(ws: ExcelJS.Worksheet, row: number, cells: [string, string][]) {
  for (const [range, label] of cells) {
    const [a, b = a] = range.split(":") as [string, string?];
    span(ws, row, a, b, label, { bold: true, color: COLOR.navy, fill: COLOR.tint, align: "center", wrap: true, border: true });
  }
  ws.getRow(row).height = 26;
}

function gridRow(ws: ExcelJS.Worksheet, row: number, from: string, to: string, fill?: string) {
  for (let i = colNum(from); i <= colNum(to); i++) {
    const c = ws.getRow(row).getCell(i);
    c.border = GRID;
    if (fill) c.fill = solid(fill);
  }
}

function plazoText(q: BudgetXlsxData["quote"]) {
  const base = q.executionDays
    ? `${q.executionDays} días calendario`
    : q.workingDays > 0
      ? `${q.workingDays} días hábiles (según cronograma)`
      : "Según cronograma";
  return q.startDate && q.endDate ? `${base}, del ${fmtDate(q.startDate)} al ${fmtDate(q.endDate)}` : base;
}

function validityText(q: BudgetXlsxData["quote"]) {
  return q.validityDays ? `${q.validityDays} días calendario (hasta el ${fmtDate(addDays(q.quoteDate, q.validityDays))})` : "—";
}

const currencyText = (c: "PEN" | "USD") => (c === "PEN" ? "Soles (S/)" : "Dólares americanos ($)");

// --- Cabecera institucional y bloque del cliente ---------------------------------

interface Frame {
  last: string;
  /** Columnas del bloque central (empresa, RUC, título) */
  center: [string, string];
  /** Etiqueta y rango del valor del bloque derecho (N°, revisión, fecha) */
  info: [string, string, string];
}

/** Logo, empresa, título de la hoja y datos del documento. Devuelve la siguiente fila libre. */
function docHeader(ws: ExcelJS.Worksheet, ctx: Ctx, title: string, fr: Frame): number {
  const { d } = ctx;
  ws.getRow(1).height = 6;
  for (const r of [2, 3, 4]) ws.getRow(r).height = 21;
  if (ctx.logoId != null && d.logo) {
    // Ancho de la columna B en píxeles (ancho × 7 px por carácter + 5 de margen):
    // el logo puede invadir a lo sumo ~28 px de la columna C para no montarse
    // sobre el título centrado de la hoja (las hojas Req. tienen títulos largos).
    const colBpx = Math.floor((ws.getColumn(2).width ?? 9) * 7 + 5);
    const k = Math.min((colBpx + 28) / d.logo.width, 60 / d.logo.height);
    ws.addImage(ctx.logoId, { tl: { col: 1.05, row: 1.1 }, ext: { width: Math.round(d.logo.width * k), height: Math.round(d.logo.height * k) }, editAs: "oneCell" });
  } else {
    ws.mergeCells("B2:B4");
    put(ws, "B2", d.company.legalName.split(" ")[0] ?? "", { bold: true, size: 18, color: COLOR.navy, align: "center" });
  }
  const [c1, c2] = fr.center;
  span(ws, 2, c1, c2, d.company.legalName, { bold: true, size: 14, color: COLOR.navy, align: "center" });
  span(ws, 3, c1, c2, [`RUC ${d.company.ruc}`, d.company.area?.trim()].filter(Boolean).join(" · "), { color: COLOR.subtle, align: "center" });
  span(ws, 4, c1, c2, title, { bold: true, size: 12, color: COLOR.navy, align: "center" });
  const [label, v1, v2] = fr.info;
  const info: [string, Value, string?][] = [
    ["Cotización N°:", d.quote.code],
    ["Revisión:", d.quote.revision],
    ["Fecha:", asDate(d.quote.quoteDate), NUM.date],
  ];
  info.forEach(([k, v, fmt], i) => {
    put(ws, `${label}${2 + i}`, k, { bold: true, color: COLOR.subtle, align: "right" });
    span(ws, 2 + i, v1, v2, v, { bold: true, color: COLOR.navy, fmt, align: "left" });
  });
  ws.getRow(5).height = 5;
  for (let i = 2; i <= colNum(fr.last); i++) ws.getRow(5).getCell(i).border = { bottom: { style: "medium", color: { argb: COLOR.navy } } };
  return 7;
}

/** Columnas [etiqueta desde, etiqueta hasta, valor desde, valor hasta] de cada lado. */
interface BlockCols {
  l: [string, string, string, string];
  r: [string, string, string, string];
}

/**
 * Datos del cliente y de la oferta. Completo (hoja Resumen): Cliente, RUC,
 * Atención, Proyecto/Obra, Lugar/Planta | Fecha, Validez, Plazo, Moneda,
 * Disciplina. Compacto (demás hojas): proyecto, cliente, lugar y moneda.
 */
function clientBlock(ws: ExcelJS.Worksheet, ctx: Ctx, start: number, c: BlockCols, full: boolean): number {
  const q = ctx.d.quote;
  const left: [string, string][] = full
    ? [
        ["Cliente", q.clientName],
        ["RUC", q.clientRuc],
        ["Atención", q.contact?.trim() || "—"],
        ["Proyecto / Obra", q.title],
        ["Lugar / Planta", q.location?.trim() || "—"],
      ]
    : [
        ["Proyecto / Obra", q.title],
        ["Cliente", `${q.clientName} · RUC ${q.clientRuc}`],
      ];
  const right: [string, string][] = full
    ? [
        ["Fecha", fmtDate(q.quoteDate)],
        ["Validez de la oferta", validityText(q)],
        ["Plazo de ejecución", plazoText(q)],
        ["Moneda", currencyText(q.currency)],
        ["Disciplina", q.discipline?.trim() || "—"],
      ]
    : [
        ["Lugar / Planta", q.location?.trim() || "—"],
        ["Moneda", currencyText(q.currency)],
      ];
  // Reducir hasta ajustar: en hojas con la columna B angosta «Proyecto / Obra:» no entra
  const labelStyle: Style = { bold: true, color: COLOR.navy, fill: COLOR.zebra, border: true, indent: 1, shrink: true };
  left.forEach(([k, v], i) => {
    const r = start + i;
    const [rk, rv] = right[i]!;
    span(ws, r, c.l[0], c.l[1], `${k}:`, labelStyle);
    span(ws, r, c.l[2], c.l[3], v, { border: true, wrap: true, indent: 1, bold: k === "Cliente" || k === "Proyecto / Obra" });
    span(ws, r, c.r[0], c.r[1], `${rk}:`, labelStyle);
    span(ws, r, c.r[2], c.r[3], rv, { border: true, wrap: true, indent: 1 });
    fitRow(ws, r, [
      [v, c.l[2], c.l[3]],
      [rv, c.r[2], c.r[3]],
    ], 16);
  });
  return start + left.length + 1;
}

/** Pie de página, márgenes y área de impresión comunes. */
function pageSetup(ws: ExcelJS.Worksheet, d: BudgetXlsxData, opts: { last: string; lastRow: number; landscape?: boolean; titlesRow?: number }) {
  const esc = (s: string) => s.replace(/&/g, "&&");
  ws.headerFooter.oddFooter = `&L&"Arial"&8${esc(d.company.legalName)} · ${esc(d.quote.code)} Rev ${esc(d.quote.revision)}&R&"Arial"&8Página &P de &N`;
  ws.pageSetup = {
    paperSize: 9,
    orientation: opts.landscape ? "landscape" : "portrait",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printArea: `A1:${opts.last}${opts.lastRow}`,
    printTitlesRow: opts.titlesRow ? `${opts.titlesRow}:${opts.titlesRow}` : undefined,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 },
  };
}

// --- Hoja 3: APU (se arma primero: las otras hojas referencian sus celdas) ------

interface ApuRefs {
  unitCost: string;
  byCategory: Partial<Record<ResourceCategory, string>>;
}

function buildApuSheet(ws: ExcelJS.Worksheet, ctx: Ctx): Map<string, ApuRefs> {
  const { d, money } = ctx;
  setWidths(ws, [1.5, 12, 40, 7, 10, 12, 9, 12, 15, 16]);
  let r = docHeader(ws, ctx, "ANÁLISIS DE PRECIOS UNITARIOS (APU)", { last: "J", center: ["C", "G"], info: ["H", "I", "J"] });
  r = clientBlock(ws, ctx, r, { l: ["B", "B", "C", "E"], r: ["F", "G", "H", "J"] }, false);
  const refs = new Map<string, ApuRefs>();

  for (const row of d.rows) {
    if (!row.apu || row.childIds.length > 0) continue;
    const apu = row.apu;
    const unit = row.unit ?? "und";
    bar(ws, r, "B", "J", `Partida ${row.code} — ${row.description}`);
    r++;
    // Datos de la partida: rendimiento, jornada, metrado y costo unitario
    const info: Style = { fill: COLOR.zebra, border: true };
    put(ws, `B${r}`, "Rendimiento:", { ...info, bold: true, color: COLOR.navy });
    put(ws, `C${r}`, apu.dailyOutput, { ...info, fmt: `#,##0.00##" ${fmtText(unit)}/día"`, align: "left" });
    span(ws, r, "D", "E", "Jornada:", { ...info, bold: true, color: COLOR.navy, align: "right" });
    put(ws, `F${r}`, apu.dailyHours, { ...info, fmt: '0.00" h/día"', align: "left" });
    put(ws, `G${r}`, "Metrado:", { ...info, bold: true, color: COLOR.navy, align: "right" });
    put(ws, `H${r}`, row.quantity, { ...info, fmt: `#,##0.00##" ${fmtText(unit)}"`, align: "left" });
    put(ws, `I${r}`, "C.U. directo:", { ...info, bold: true, color: COLOR.navy, align: "right" });
    const infoRow = r;
    const rend = `$C$${r}`;
    const jornada = `$F$${r}`;
    r++;
    headCells(ws, r, [
      ["B", "Código"],
      ["C", "Descripción del recurso"],
      ["D", "Und."],
      ["E", "Cuadrilla"],
      ["F", "Cant. base / %"],
      ["G", "% Desp."],
      ["H", "Consumo unitario"],
      ["I", "Precio"],
      ["J", "Parcial"],
    ]);
    r++;

    // Pasada 1: líneas con cantidad propia; pasada 2: porcentuales (dependen de las bases)
    const subtotals: Partial<Record<ResourceCategory, string>> = {};
    const plainCells: Record<ResourceCategory, string[]> = { MANO_DE_OBRA: [], MATERIAL: [], EQUIPO_HERRAMIENTA: [], SUBCONTRATO: [] };
    const pending: { cell: string; line: XlsxApuLine }[] = [];

    for (const cat of CATS) {
      const lines = apu.lines.filter((l) => l.category === cat);
      if (lines.length === 0) continue;
      span(ws, r, "B", "J", CAT_LABEL[cat], { bold: true, color: COLOR.navy, fill: COLOR.zebra, border: true });
      r++;
      const partials: string[] = [];
      for (const l of lines) {
        put(ws, `B${r}`, l.code);
        put(ws, `C${r}`, l.name, { wrap: true });
        put(ws, `D${r}`, l.quantityMode === "PORCENTAJE" ? "%" : l.unit, { align: "center" });
        if (l.quantityMode === "CUADRILLA") {
          put(ws, `E${r}`, l.crew ?? 0, { fmt: NUM.qty });
          put(ws, `H${r}`, f(`IF(${rend}=0,0,ROUND(${jornada}/${rend}*E${r},4))`, l.quantity), { fmt: NUM.qty4 });
          put(ws, `I${r}`, l.unitPrice, { fmt: money });
          plainCells[cat].push(`J${r}`);
        } else if (l.quantityMode === "CANTIDAD_FIJA") {
          put(ws, `F${r}`, l.baseQuantity ?? 0, { fmt: NUM.qty4 });
          put(ws, `G${r}`, l.wastePct, { fmt: NUM.pct });
          put(ws, `H${r}`, f(`ROUND(F${r}*(1+G${r}),4)`, l.quantity), { fmt: NUM.qty4 });
          put(ws, `I${r}`, l.unitPrice, { fmt: money });
          plainCells[cat].push(`J${r}`);
        } else {
          put(ws, `F${r}`, l.percent ?? 0, { fmt: NUM.pct });
          put(ws, `H${r}`, f(`F${r}`, l.quantity), { fmt: NUM.pct });
          pending.push({ cell: `I${r}`, line: l });
        }
        put(ws, `J${r}`, f(`ROUND(H${r}*I${r},2)`, l.partial), { fmt: money });
        gridRow(ws, r, "B", "J");
        fitRow(ws, r, [[l.name, "C", "C"]]);
        partials.push(`J${r}`);
        r++;
      }
      span(ws, r, "B", "I", `Subtotal ${CAT_LABEL[cat].toLowerCase()}`, { bold: true, align: "right" });
      const sub = lines.reduce((s, l) => s + l.partial, 0);
      put(ws, `J${r}`, f(`SUM(${partials.join(",")})`, round2(sub)), { fmt: money, bold: true, border: true });
      subtotals[cat] = `J${r}`;
      r++;
    }
    // Base de las porcentuales = Σ parciales (no porcentuales) de la categoría base
    for (const { cell, line } of pending) {
      const base = plainCells[line.percentBase ?? "MANO_DE_OBRA"];
      put(ws, cell, f(base.length ? `ROUND(SUM(${base.join(",")}),2)` : "0", line.unitPrice), { fmt: money });
    }

    span(ws, r, "B", "I", `Costo unitario directo por ${unit}`, { bold: true, color: COLOR.white, fill: COLOR.navy, align: "right" });
    put(ws, `J${r}`, f(`ROUND(SUM(${Object.values(subtotals).join(",")}),2)`, apu.unitCost), { fmt: money, bold: true, color: COLOR.white, fill: COLOR.navy, border: true });
    put(ws, `J${infoRow}`, f(`J${r}`, apu.unitCost), { fmt: money, bold: true, fill: COLOR.zebra, border: true });
    refs.set(row.id, {
      unitCost: sheetRef(XLSX_SHEETS.apu, `J${r}`),
      byCategory: Object.fromEntries(Object.entries(subtotals).map(([k, v]) => [k, sheetRef(XLSX_SHEETS.apu, v)])),
    });
    r += 2;
  }
  if (refs.size === 0) {
    span(ws, r, "B", "J", "La cotización no tiene partidas con APU (todas a precio unitario directo).", { italic: true, color: COLOR.subtle });
    r++;
  }
  ws.views = [{ showGridLines: false }];
  pageSetup(ws, d, { last: "J", lastRow: r });
  return refs;
}

// --- Hoja 2: Desagregado parcial ----------------------------------------------

const catKey = (c: ResourceCategory) =>
  ({ MANO_DE_OBRA: "laborCost", MATERIAL: "materialCost", EQUIPO_HERRAMIENTA: "equipmentCost", SUBCONTRATO: "subcontractCost" })[c] as
    | "laborCost"
    | "materialCost"
    | "equipmentCost"
    | "subcontractCost";

function sumDirect(d: BudgetXlsxData, row: XlsxRow): number {
  const byId = new Map(d.rows.map((x) => [x.id, x]));
  const walk = (x: XlsxRow): number => (x.childIds.length ? x.childIds.reduce((s, c) => s + walk(byId.get(c)!), 0) : x.directPrice ? x.total : 0);
  return round2(walk(row));
}

interface BreakdownRefs {
  /** Celda del parcial de cada fila (por id) en la hoja Desagregado */
  rowCell: Map<string, string>;
  /** Totales por categoría (+ precio directo) en la fila de total */
  cats: { label: string; cell: string; value: number }[];
}

function buildBreakdownSheet(ws: ExcelJS.Worksheet, ctx: Ctx, apuRefs: Map<string, ApuRefs>): BreakdownRefs {
  const { d, money } = ctx;
  setWidths(ws, [1.5, 14, 44, 7, 11, 14, 16, 15, 15, 15, 15, 15]);
  let r = docHeader(ws, ctx, "DESAGREGADO PARCIAL DEL PRESUPUESTO", { last: "L", center: ["C", "I"], info: ["J", "K", "L"] });
  r = clientBlock(ws, ctx, r, { l: ["B", "B", "C", "F"], r: ["G", "H", "I", "L"] }, false);
  bar(ws, r, "B", "L", "COSTO DIRECTO POR PARTIDA Y POR CATEGORÍA DE RECURSO");
  r++;
  headCells(ws, r, [
    ["B", "Ítem"],
    ["C", "Descripción"],
    ["D", "Und."],
    ["E", "Metrado"],
    ["F", "P.U."],
    ["G", "Parcial"],
    ["H", "Mano de obra"],
    ["I", "Materiales"],
    ["J", "Equipos"],
    ["K", "Subcontratos"],
    ["L", "Precio directo (sin APU)"],
  ]);
  const headAt = r;
  r++;
  const COLS = ["H", "I", "J", "K"] as const;
  const rowAt = new Map<string, number>();
  d.rows.forEach((row, i) => rowAt.set(row.id, r + i));
  const children = new Set(d.rows.flatMap((x) => x.childIds));
  const roots: number[] = [];

  for (const row of d.rows) {
    const at = rowAt.get(row.id)!;
    if (!children.has(row.id)) roots.push(at);
    const isGroup = row.childIds.length > 0;
    put(ws, `B${at}`, row.code, { bold: isGroup });
    put(ws, `C${at}`, row.description, { indent: row.level, wrap: true, bold: isGroup });
    if (isGroup) {
      const sum = (col: string) => `SUM(${row.childIds.map((c) => `${col}${rowAt.get(c)}`).join(",")})`;
      put(ws, `G${at}`, f(sum("G"), row.total), { fmt: money, bold: true });
      COLS.forEach((col, i) => put(ws, `${col}${at}`, f(sum(col), row.byCategory[CATS[i]!]), { fmt: money, bold: true }));
      put(ws, `L${at}`, f(sum("L"), sumDirect(d, row)), { fmt: money, bold: true });
      gridRow(ws, at, "B", "L", row.level === 0 ? COLOR.tint : COLOR.zebra);
    } else {
      put(ws, `D${at}`, row.unit ?? "", { align: "center" });
      put(ws, `E${at}`, row.quantity, { fmt: NUM.qty });
      const ref = apuRefs.get(row.id);
      put(ws, `F${at}`, ref ? f(ref.unitCost, row.unitCost) : row.unitCost, { fmt: money });
      put(ws, `G${at}`, f(`ROUND(E${at}*F${at},2)`, row.total), { fmt: money, bold: true });
      CATS.forEach((cat, i) => {
        const cell = ref?.byCategory[cat];
        put(ws, `${COLS[i]}${at}`, cell ? f(`ROUND(E${at}*${cell},2)`, row.byCategory[cat]) : 0, { fmt: money });
      });
      put(ws, `L${at}`, row.directPrice ? f(`G${at}`, row.total) : 0, { fmt: money });
      gridRow(ws, at, "B", "L");
    }
    fitRow(ws, at, [[row.description, "C", "C"]]);
  }
  r += d.rows.length;

  const s = d.summary;
  const direct = round2(d.rows.filter((x) => !children.has(x.id)).reduce((a, x) => a + sumDirect(d, x), 0));
  const totals: Record<string, number> = { G: s.directCostBase, H: s.laborCost, I: s.materialCost, J: s.equipmentCost, K: s.subcontractCost, L: direct };
  span(ws, r, "B", "F", "COSTO DIRECTO DE PARTIDAS", { bold: true, color: COLOR.white, fill: COLOR.navy, align: "right" });
  for (const col of ["G", ...COLS, "L"]) {
    put(ws, `${col}${r}`, f(roots.length ? `SUM(${roots.map((x) => `${col}${x}`).join(",")})` : "0", totals[col]!), {
      fmt: money,
      bold: true,
      color: COLOR.white,
      fill: COLOR.navy,
      border: true,
    });
  }
  const totalRow = r;
  r++;
  const catSum = round2(s.laborCost + s.materialCost + s.equipmentCost + s.subcontractCost + direct);
  span(ws, r, "B", "F", "Control de redondeo: Parcial − Σ categorías (céntimos por redondear cada categoría)", { italic: true, color: COLOR.subtle, align: "right" });
  put(ws, `G${r}`, f(`G${totalRow}-SUM(H${totalRow}:L${totalRow})`, round2(s.directCostBase - catSum)), { fmt: money, italic: true, color: COLOR.subtle, border: true });

  ws.views = [{ state: "frozen", xSplit: 3, ySplit: headAt, showGridLines: false }];
  pageSetup(ws, d, { last: "L", lastRow: r, landscape: true, titlesRow: headAt });
  return {
    rowCell: new Map([...rowAt].map(([id, at]) => [id, sheetRef(XLSX_SHEETS.breakdown, `G${at}`)])),
    cats: [
      ...CATS.map((c, i) => ({ label: CAT_LABEL[c], cell: sheetRef(XLSX_SHEETS.breakdown, `${COLS[i]}${totalRow}`), value: s[catKey(c)] })),
      { label: "Partidas a precio unitario directo", cell: sheetRef(XLSX_SHEETS.breakdown, `L${totalRow}`), value: direct },
    ],
  };
}

// --- Hoja 8: Gastos generales desagregados -------------------------------------

interface OverheadRefs {
  /** GG que pasan al resumen (sin la supervisión prorrateada) */
  net: string;
  /** Supervisión prorrateada a partidas (o null) */
  supervision: string | null;
}

function buildOverheadSheet(ws: ExcelJS.Worksheet, ctx: Ctx): OverheadRefs {
  const { d, money } = ctx;
  setWidths(ws, [1.5, 14, 38, 11, 13, 10, 12, 10, 14, 16]);
  let r = docHeader(ws, ctx, "DETALLE DE GASTOS GENERALES", { last: "J", center: ["C", "G"], info: ["H", "I", "J"] });
  r = clientBlock(ws, ctx, r, { l: ["B", "B", "C", "E"], r: ["F", "G", "H", "J"] }, false);
  bar(ws, r, "B", "J", "GASTOS GENERALES DESAGREGADOS (FIJOS Y VARIABLES SEGÚN EL PLAZO)");
  r++;
  headCells(ws, r, [
    ["B", "Ítem"],
    ["C", "Descripción"],
    ["D", "Naturaleza"],
    ["E", "Base"],
    ["F", "Cantidad"],
    ["G", "Participación"],
    ["H", "Duración"],
    ["I", "Costo unitario"],
    ["J", "Parcial"],
  ]);
  const headAt = r;
  r++;
  const groups: string[] = [];
  for (const o of d.overhead) if (!groups.includes(o.group ?? "Gastos generales")) groups.push(o.group ?? "Gastos generales");
  const partials: string[] = [];
  const supPartials: string[] = [];
  groups.forEach((g, gi) => {
    put(ws, `B${r}`, `${gi + 1}`, { bold: true, color: COLOR.navy, align: "center" });
    span(ws, r, "C", "J", g.toUpperCase(), { bold: true, color: COLOR.navy });
    gridRow(ws, r, "B", "J", COLOR.tint);
    r++;
    d.overhead
      .filter((o) => (o.group ?? "Gastos generales") === g)
      .forEach((o, li) => {
        const label = o.isSupervision ? `${o.description} (supervisión)` : o.description;
        put(ws, `B${r}`, `${gi + 1}.${li + 1}`, { align: "center" });
        put(ws, `C${r}`, label, { wrap: true });
        put(ws, `D${r}`, NATURE_LABEL[o.nature], { align: "center" });
        put(ws, `E${r}`, BASIS_LABEL[o.basis], { align: "center" });
        put(ws, `F${r}`, o.quantity, { fmt: NUM.qty });
        put(ws, `G${r}`, o.participation, { fmt: NUM.pct });
        put(ws, `H${r}`, o.duration, { fmt: NUM.qty });
        put(ws, `I${r}`, o.unitCost, { fmt: money });
        put(ws, `J${r}`, f(`ROUND(F${r}*G${r}*H${r}*I${r},2)`, o.partial), { fmt: money });
        gridRow(ws, r, "B", "J");
        fitRow(ws, r, [[label, "C", "C"]]);
        partials.push(`J${r}`);
        if (o.isSupervision) supPartials.push(`J${r}`);
        r++;
      });
  });
  const total = round2(d.overhead.reduce((a, o) => a + o.partial, 0));
  span(ws, r, "B", "I", "TOTAL GASTOS GENERALES", { bold: true, color: COLOR.white, fill: COLOR.navy, align: "right" });
  put(ws, `J${r}`, f(`SUM(${partials.join(",")})`, total), { fmt: money, bold: true, color: COLOR.white, fill: COLOR.navy, border: true });
  const totalCell = `J${r}`;
  r++;
  let net = totalCell;
  let supervision: string | null = null;
  if (d.prorate) {
    const sup = round2(d.overhead.filter((o) => o.isSupervision).reduce((a, o) => a + o.partial, 0));
    span(ws, r, "B", "I", "(−) Supervisión prorrateada a las partidas (pasa al costo directo)", { align: "right" });
    put(ws, `J${r}`, f(supPartials.length ? `SUM(${supPartials.join(",")})` : "0", sup), { fmt: money, border: true });
    supervision = `J${r}`;
    r++;
    span(ws, r, "B", "I", "GASTOS GENERALES NETOS (pasan al resumen)", { bold: true, align: "right" });
    put(ws, `J${r}`, f(`${totalCell}-${supervision}`, round2(total - sup)), { fmt: money, bold: true, fill: COLOR.tint, border: true });
    net = `J${r}`;
    r++;
  }
  ws.views = [{ state: "frozen", ySplit: headAt, showGridLines: false }];
  pageSetup(ws, d, { last: "J", lastRow: r, landscape: true, titlesRow: headAt });
  return { net: sheetRef(XLSX_SHEETS.overhead, net), supervision: supervision ? sheetRef(XLSX_SHEETS.overhead, supervision) : null };
}

// --- Hoja 1: Resumen de cantidades y costos (FCC) -------------------------------

function buildSummarySheet(ws: ExcelJS.Worksheet, ctx: Ctx, bd: BreakdownRefs, gg: OverheadRefs | null) {
  const { d, money } = ctx;
  const s = d.summary;
  const m = d.markup;
  const q = d.quote;
  setWidths(ws, [1.5, 14, 40, 8, 19, 11, 18, 11]);
  let r = docHeader(ws, ctx, "RESUMEN DE CANTIDADES Y COSTOS (FCC)", { last: "H", center: ["C", "E"], info: ["F", "G", "H"] });
  r = clientBlock(ws, ctx, r, { l: ["B", "B", "C", "D"], r: ["E", "E", "F", "H"] }, true);

  // I. Actividades con sus subtotales (enlazan al Desagregado)
  const children = new Set(d.rows.flatMap((x) => x.childIds));
  const roots = d.rows.filter((x) => !children.has(x.id));
  bar(ws, r, "B", "H", "I.   RESUMEN POR ACTIVIDADES");
  r++;
  headCells(ws, r, [
    ["B", "Ítem"],
    ["C:F", "Descripción de actividades"],
    ["G", "Subtotal"],
    ["H", "Incidencia"],
  ]);
  r++;
  const first = r;
  const cdRow = first + Math.max(roots.length, 1);
  const cdBase = `$G$${cdRow}`;
  roots.forEach((root, i) => {
    const zebra = i % 2 === 1 ? COLOR.zebra : undefined;
    put(ws, `B${r}`, root.code, { bold: true, border: true, fill: zebra });
    span(ws, r, "C", "F", root.description, { bold: true, wrap: true, border: true, fill: zebra });
    put(ws, `G${r}`, f(bd.rowCell.get(root.id)!, root.total), { fmt: money, border: true, fill: zebra });
    put(ws, `H${r}`, f(`IF(${cdBase}=0,0,G${r}/${cdBase})`, s.directCostBase ? root.total / s.directCostBase : 0), { fmt: NUM.pct, border: true, fill: zebra });
    fitRow(ws, r, [[root.description, "C", "F"]], 18);
    r++;
  });
  if (roots.length === 0) {
    span(ws, r, "B", "H", "El presupuesto no tiene partidas.", { italic: true, color: COLOR.subtle, border: true });
    r++;
  }
  span(ws, r, "B", "F", "COSTO DIRECTO DE PARTIDAS", { bold: true, color: COLOR.navy, fill: COLOR.tint, align: "right", border: true });
  put(ws, `G${r}`, f(roots.length ? `SUM(G${first}:G${r - 1})` : "0", s.directCostBase), { fmt: money, bold: true, fill: COLOR.tint, border: true });
  put(ws, `H${r}`, f(roots.length ? `SUM(H${first}:H${r - 1})` : "0", roots.length && s.directCostBase ? 1 : 0), { fmt: NUM.pct, bold: true, fill: COLOR.tint, border: true });
  r += 2;

  // II. Composición del costo directo por categoría de recurso
  bar(ws, r, "B", "H", "II.   COMPOSICIÓN DEL COSTO DIRECTO");
  r++;
  headCells(ws, r, [
    ["B", "N°"],
    ["C:F", "Concepto"],
    ["G", "Monto"],
    ["H", "Incidencia"],
  ]);
  r++;
  bd.cats.forEach((c, i) => {
    put(ws, `B${r}`, i + 1, { align: "center", border: true });
    span(ws, r, "C", "F", c.label, { border: true, indent: 1 });
    put(ws, `G${r}`, f(c.cell, c.value), { fmt: money, border: true });
    put(ws, `H${r}`, f(`IF(${cdBase}=0,0,G${r}/${cdBase})`, s.directCostBase ? c.value / s.directCostBase : 0), { fmt: NUM.pct, border: true });
    r++;
  });
  if (round2(bd.cats.reduce((a, c) => a + c.value, 0)) !== round2(s.directCostBase)) {
    span(ws, r, "B", "H", "Los montos por categoría se redondean partida por partida y pueden diferir en céntimos del costo directo.", { italic: true, color: COLOR.subtle, size: 8 });
    r++;
  }
  r++;

  // III. Resumen económico con fórmulas
  bar(ws, r, "B", "H", "III.   RESUMEN ECONÓMICO");
  r++;
  headCells(ws, r, [
    ["C:E", "Concepto"],
    ["F", "%"],
    ["G", "Monto"],
  ]);
  r++;
  const line = (label: string, pct: Value | null, amount: Value, opts: { strong?: boolean; total?: boolean; muted?: boolean } = {}) => {
    const look: Style = opts.total
      ? { bold: true, color: COLOR.white, fill: COLOR.navy, border: true }
      : { bold: opts.strong, italic: opts.muted, color: opts.muted ? COLOR.subtle : COLOR.text, fill: opts.strong ? COLOR.tint : undefined, border: true };
    span(ws, r, "C", "E", label, { ...look, indent: 1 });
    put(ws, `F${r}`, pct, { ...look, fmt: NUM.pct, align: "right" });
    put(ws, `G${r}`, amount, { ...look, fmt: money });
    if (opts.total) ws.getRow(r).height = 20;
    return `G${r++}`;
  };
  const blockStart = r;
  let cd: string;
  if (d.prorate) {
    const base = line("Costo directo de partidas", null, f(cdBase, s.directCostBase));
    const sup = line("Supervisión prorrateada a las partidas", null, f(gg?.supervision ?? "0", s.proratedSupervision));
    cd = line("COSTO DIRECTO", null, f(`${base}+${sup}`, s.directCost), { strong: true });
  } else {
    cd = line("COSTO DIRECTO", null, f(cdBase, s.directCost), { strong: true });
  }
  // Las fórmulas con `F${r}` apuntan a la fila que `line` está por escribir (su % en la columna F)
  let ggCell: string;
  if (m.ggMode === "PORCENTAJE") {
    ggCell = line("Gastos generales", m.ggPercent, f(`ROUND(${cd}*F${r},2)`, s.overhead));
  } else if (gg) {
    // Desagregados (como el FCC de SAT): el monto viene de la hoja GG.GG. y el % es GG ÷ CD
    ggCell = line(`Gastos generales (detalle en hoja ${XLSX_SHEETS.overhead})`, f(`IF(${cd}=0,0,G${r}/${cd})`, s.directCost ? s.overhead / s.directCost : 0), f(gg.net, s.overhead));
  } else {
    ggCell = line("Gastos generales", 0, 0);
  }
  const ut = line("Utilidad", m.utilityPct, f(`ROUND(${cd}*F${r},2)`, s.utility));
  let vv: string;
  if (m.discountPct > 0) {
    const sbd = line("Subtotal", null, f(`${cd}+${ggCell}+${ut}`, s.subtotalBeforeDiscount));
    const disc = line("Descuento", m.discountPct, f(`ROUND(${sbd}*F${r},2)`, s.discount));
    vv = line("SUBTOTAL (VALOR DE VENTA)", null, f(`${sbd}-${disc}`, s.subtotal), { strong: true });
  } else {
    vv = line("SUBTOTAL (VALOR DE VENTA)", null, f(`${cd}+${ggCell}+${ut}`, s.subtotal), { strong: true });
  }
  ws.mergeCells(`B${blockStart}:B${r - 1}`);
  put(ws, `B${blockStart}`, "SIN IGV", { bold: true, size: 8, color: COLOR.navy, fill: COLOR.zebra, align: "center", rotate: 90, border: true });
  const igvRate = m.applyIgv ? m.igvRate : 0;
  const igv = line(m.applyIgv ? `IGV (${pctLabel(igvRate)})` : "IGV (no aplica)", igvRate, f(`ROUND(${vv}*F${r},2)`, s.tax));
  const total = line("TOTAL GENERAL", null, f(`${vv}+${igv}`, s.total), { total: true });
  span(ws, r, "C", "H", `SON: ${amountInWords(s.total, q.currency)}`, { bold: true, size: 8.5, wrap: true });
  fitRow(ws, r, [[`SON: ${amountInWords(s.total, q.currency)}`, "C", "H", 8.5]]);
  r += 2;
  const erp = line("Total según el ERP (control)", null, s.total, { muted: true });
  const diff = line("Diferencia vs. ERP (debe ser 0.00)", null, f(`ROUND(${total}-${erp},2)`, 0), { strong: true });
  ws.addConditionalFormatting({
    ref: diff,
    rules: [
      { type: "expression", priority: 1, formulae: [`ABS(${diff})<0.005`], style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: COLOR.okFill } }, font: { color: { argb: COLOR.okText }, bold: true } } },
      { type: "expression", priority: 2, formulae: [`ABS(${diff})>=0.005`], style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: COLOR.badFill } }, font: { color: { argb: COLOR.badText }, bold: true } } },
    ],
  });
  r++;

  // IV. Condiciones de la oferta
  bar(ws, r, "B", "H", "IV.   CONDICIONES DE LA OFERTA");
  r += 2;
  const t = q.terms ?? {};
  const text = (v: string | null | undefined) => v?.trim() || null;
  const commercial: [string, string][] = [
    ["Plazo de ejecución", plazoText(q)],
    ...(text(t.deliveryTerms) ? [["Plazo de entrega", text(t.deliveryTerms)!] as [string, string]] : []),
    ...(text(q.location) ? [["Lugar de ejecución", text(q.location)!] as [string, string]] : []),
    ["Validez de la oferta", validityText(q)],
    ["Moneda", `${currencyText(q.currency)}. ${m.applyIgv ? "Los precios no incluyen IGV; el IGV se detalla por separado." : "El IGV no aplica a esta oferta."}`],
  ];
  const sections: [string, string | null | [string, string][]][] = [
    ["ALCANCE", text(t.scope)],
    ["CONDICIONES COMERCIALES", commercial],
    ["FORMA DE PAGO", text(t.paymentTerms)],
    ["GARANTÍA", text(t.warrantyTerms)],
    ["EXCLUSIONES", text(t.exclusions)],
    ...(text(t.notes) ? [["OBSERVACIONES", text(t.notes)] as [string, string]] : []),
  ];
  sections.forEach(([title, body], i) => {
    put(ws, `B${r}`, `${ROMAN[i]}.`, { bold: true, color: COLOR.navy, align: "right" });
    span(ws, r, "C", "H", title, { bold: true, color: COLOR.navy });
    for (let c = 3; c <= 8; c++) ws.getRow(r).getCell(c).border = { bottom: THIN };
    r++;
    if (Array.isArray(body)) {
      for (const [k, v] of body) {
        put(ws, `C${r}`, `${k}:`, { bold: true, indent: 1, valign: "top" });
        span(ws, r, "D", "H", v, { wrap: true, valign: "top" });
        fitRow(ws, r, [[v, "D", "H"]]);
        r++;
      }
    } else {
      span(ws, r, "C", "H", body ?? MISSING, { wrap: true, valign: "top", indent: 1, italic: !body, color: body ? COLOR.text : COLOR.subtle });
      fitRow(ws, r, [[body ?? MISSING, "C", "H"]]);
      r++;
    }
    r++;
  });

  // Cierre y firma
  const closing =
    `${d.company.legalName} será respetuoso de todos los acuerdos que se tomen antes del inicio de obra. ` +
    "Sin otro particular por el momento, quedamos a su disposición para cualquier consulta adicional.";
  span(ws, r, "B", "H", closing, { wrap: true });
  fitRow(ws, r, [[closing, "B", "H"]]);
  r++;
  put(ws, `B${r}`, "Muy atentamente,");
  r += 4;
  const signer = d.company.signatoryName?.trim()
    ? { name: d.company.signatoryName.trim(), title: d.company.signatoryTitle?.trim() ?? "" }
    : { name: q.owner?.name ?? "", title: q.owner?.title ?? "" };
  for (const [i, [value, bold]] of ([[signer.name, true], [signer.title, false], [d.company.legalName, false]] as const).entries()) {
    const c = put(ws, `C${r}`, value || null, { bold, color: bold ? COLOR.navy : COLOR.subtle, align: "center" });
    if (i === 0) c.border = { top: { style: "thin", color: { argb: COLOR.navy } } };
    r++;
  }
  const contact = [d.company.address, d.company.phone && `Telf. ${d.company.phone}`, d.company.email, d.company.website].map((x) => x?.trim()).filter(Boolean).join(" · ");
  if (contact) {
    r++;
    span(ws, r, "B", "H", contact, { size: 8, color: COLOR.subtle, align: "center" });
    r++;
  }

  ws.views = [{ showGridLines: false }];
  pageSetup(ws, d, { last: "H", lastRow: r });
}

// --- Hojas 4 a 7: requerimientos consolidados -----------------------------------

function emptyRow(ws: ExcelJS.Worksheet, r: number, last: string) {
  span(ws, r, "B", last, "Sin recursos de esta categoría en los APU.", { italic: true, color: COLOR.subtle, border: true });
}

function totalBar(ws: ExcelJS.Worksheet, r: number, from: string, to: string, label: string) {
  span(ws, r, from, to, label, { bold: true, color: COLOR.white, fill: COLOR.navy, align: "right" });
}

function totalCell(ws: ExcelJS.Worksheet, ref: string, value: Value, fmt: string) {
  put(ws, ref, value, { fmt, bold: true, color: COLOR.white, fill: COLOR.navy, border: true });
}

/**
 * Conciliación con el Desagregado: el requerimiento valoriza la cantidad
 * consolidada × P.U., mientras el Desagregado suma metrado × costo unitario
 * redondeado de cada APU; la diferencia son céntimos de redondeo.
 * Devuelve la siguiente fila libre.
 */
function reconcileRows(ws: ExcelJS.Worksheet, ctx: Ctx, r: number, cat: ResourceCategory, labelTo: string, valueCol: string, totalRef: string, total: number): number {
  const ref = ctx.bd?.cats[CATS.indexOf(cat)];
  if (!ref) return r + 1;
  r++;
  const label = { italic: true, color: COLOR.subtle, align: "right" as const };
  span(ws, r, "B", labelTo, `Costo de ${CAT_LABEL[cat].toLowerCase()} según hoja Desagregado (metrado × costo unitario de cada APU)`, label);
  put(ws, `${valueCol}${r}`, f(ref.cell, ref.value), { fmt: ctx.money, italic: true, color: COLOR.subtle, border: true });
  const desag = `${valueCol}${r}`;
  r++;
  span(ws, r, "B", labelTo, "Diferencia por redondeo (cantidad consolidada × P.U. vs. suma de partidas)", label);
  put(ws, `${valueCol}${r}`, f(`ROUND(${totalRef}-${desag},2)`, round2(total - ref.value)), { fmt: ctx.money, italic: true, color: COLOR.subtle, border: true });
  return r + 1;
}

function buildLaborSheet(ws: ExcelJS.Worksheet, ctx: Ctx) {
  const { d, money } = ctx;
  setWidths(ws, [1.5, 12, 36, 16, 7, 13, 14, 16, 28]);
  let r = docHeader(ws, ctx, "REQUERIMIENTO DE PERSONAL (HORAS HOMBRE)", { last: "I", center: ["C", "F"], info: ["G", "H", "I"] });
  r = clientBlock(ws, ctx, r, { l: ["B", "B", "C", "D"], r: ["E", "F", "G", "I"] }, false);
  bar(ws, r, "B", "I", "HORAS HOMBRE REQUERIDAS POR CARGO");
  r++;
  headCells(ws, r, [
    ["B", "Código"],
    ["C", "Cargo"],
    ["D", "Categoría laboral"],
    ["E", "Und."],
    ["F", "HH totales"],
    ["G", "Precio"],
    ["H", "Parcial"],
    ["I", "Partidas"],
  ]);
  const headAt = r;
  r++;
  const lines = d.requirements.MANO_DE_OBRA;
  const first = r;
  for (const l of lines) {
    put(ws, `B${r}`, l.code);
    put(ws, `C${r}`, l.name, { wrap: true });
    put(ws, `D${r}`, l.group ?? "Sin categoría");
    put(ws, `E${r}`, l.unit, { align: "center" });
    put(ws, `F${r}`, l.quantity, { fmt: NUM.qty });
    put(ws, `G${r}`, l.unitPrice, { fmt: money });
    put(ws, `H${r}`, f(`ROUND(F${r}*G${r},2)`, round2(l.quantity * l.unitPrice)), { fmt: money });
    put(ws, `I${r}`, l.sources, { wrap: true, size: 8 });
    gridRow(ws, r, "B", "I");
    fitRow(ws, r, [[l.name, "C", "C"], [l.sources, "I", "I", 8]]);
    r++;
  }
  if (!lines.length) emptyRow(ws, r++, "I");
  const last = r - 1;
  const hh = lines.filter((l) => l.unit.toLowerCase() === "hh").reduce((s, l) => s + l.quantity, 0);
  totalBar(ws, r, "B", "E", "TOTAL HORAS HOMBRE (hh) Y COSTO DE MANO DE OBRA");
  totalCell(ws, `F${r}`, f(lines.length ? `SUMIF(E${first}:E${last},"hh",F${first}:F${last})` : "0", hh), NUM.hours);
  put(ws, `G${r}`, null, { fill: COLOR.navy, border: true });
  const laborCost = round2(lines.reduce((s, l) => s + round2(l.quantity * l.unitPrice), 0));
  totalCell(ws, `H${r}`, f(lines.length ? `SUM(H${first}:H${last})` : "0", laborCost), money);
  const totalRow = r;
  r = reconcileRows(ws, ctx, r, "MANO_DE_OBRA", "G", "H", `H${totalRow}`, laborCost) + 1;

  // Resumen por categoría laboral
  const groups = [...new Set(lines.filter((l) => l.unit.toLowerCase() === "hh").map((l) => l.group ?? "Sin categoría"))];
  if (groups.length) {
    bar(ws, r, "B", "I", "HORAS HOMBRE POR CATEGORÍA LABORAL");
    r++;
    headCells(ws, r, [
      ["B:E", "Categoría laboral"],
      ["F", "HH"],
      ["G", "% de las HH"],
      ["H", "Costo"],
    ]);
    r++;
    for (const g of groups) {
      const sel = lines.filter((l) => (l.group ?? "Sin categoría") === g);
      const qty = sel.reduce((s, l) => s + l.quantity, 0);
      // El criterio de SUMIF va entre comillas: la etiqueta no puede llevarlas
      const crit = g.replace(/"/g, "");
      span(ws, r, "B", "E", g, { border: true, indent: 1 });
      put(ws, `F${r}`, f(`SUMIF($D$${first}:$D$${last},"${crit}",$F$${first}:$F$${last})`, qty), { fmt: NUM.hours, border: true });
      put(ws, `G${r}`, f(`IF($F$${totalRow}=0,0,F${r}/$F$${totalRow})`, hh ? qty / hh : 0), { fmt: NUM.pct, border: true });
      put(ws, `H${r}`, f(`SUMIF($D$${first}:$D$${last},"${crit}",$H$${first}:$H$${last})`, round2(sel.reduce((s, l) => s + round2(l.quantity * l.unitPrice), 0))), { fmt: money, border: true });
      r++;
    }
    r++;
  }
  if (d.quote.workingDays > 0 && hh > 0) {
    span(ws, r, "B", "E", `Personal promedio en obra = HH ÷ (${d.quote.workingDays} días hábiles × ${d.quote.dailyHours} h/día)`, { align: "right", bold: true });
    put(ws, `F${r}`, f(`ROUND(F${totalRow}/(${d.quote.workingDays}*${d.quote.dailyHours}),2)`, round2(hh / (d.quote.workingDays * d.quote.dailyHours))), { fmt: NUM.hours, bold: true, border: true });
    put(ws, `G${r}`, "personas");
    r++;
  }
  ws.views = [{ state: "frozen", ySplit: headAt, showGridLines: false }];
  pageSetup(ws, d, { last: "I", lastRow: r, titlesRow: headAt });
}

function buildMaterialSheet(ws: ExcelJS.Worksheet, ctx: Ctx) {
  const { d, money } = ctx;
  setWidths(ws, [1.5, 12, 34, 7, 12, 12, 12, 9, 13, 15, 14, 24]);
  let r = docHeader(ws, ctx, "REQUERIMIENTO DE MATERIALES", { last: "L", center: ["C", "H"], info: ["I", "J", "L"] });
  r = clientBlock(ws, ctx, r, { l: ["B", "B", "C", "E"], r: ["F", "G", "H", "L"] }, false);
  bar(ws, r, "B", "L", "MATERIALES CONSOLIDADOS: CANTIDAD NETA + DESPERDICIO = CANTIDAD TOTAL");
  r++;
  headCells(ws, r, [
    ["B", "Código"],
    ["C", "Material"],
    ["D", "Und."],
    ["E", "Cantidad neta"],
    ["F", "Desperdicio"],
    ["G", "Cantidad total"],
    ["H", "% Desp."],
    ["I", "P.U."],
    ["J", "Parcial"],
    ["K", "Valor del desperdicio"],
    ["L", "Partidas"],
  ]);
  const headAt = r;
  r++;
  const lines = d.requirements.MATERIAL;
  const first = r;
  for (const l of lines) {
    const net = round4(l.netQuantity ?? l.quantity);
    const waste = l.quantity - net;
    put(ws, `B${r}`, l.code);
    put(ws, `C${r}`, l.name, { wrap: true });
    put(ws, `D${r}`, l.unit, { align: "center" });
    put(ws, `E${r}`, net, { fmt: NUM.qty4 });
    put(ws, `F${r}`, f(`G${r}-E${r}`, waste), { fmt: NUM.qty4 });
    put(ws, `G${r}`, l.quantity, { fmt: NUM.qty4, bold: true });
    put(ws, `H${r}`, f(`IF(E${r}=0,0,F${r}/E${r})`, net ? waste / net : 0), { fmt: NUM.pct });
    put(ws, `I${r}`, l.unitPrice, { fmt: money });
    put(ws, `J${r}`, f(`ROUND(G${r}*I${r},2)`, round2(l.quantity * l.unitPrice)), { fmt: money });
    put(ws, `K${r}`, f(`ROUND(F${r}*I${r},2)`, round2(waste * l.unitPrice)), { fmt: money });
    put(ws, `L${r}`, l.sources, { wrap: true, size: 8 });
    gridRow(ws, r, "B", "L");
    fitRow(ws, r, [[l.name, "C", "C"], [l.sources, "L", "L", 8]]);
    r++;
  }
  if (!lines.length) emptyRow(ws, r++, "L");
  const last = r - 1;
  totalBar(ws, r, "B", "I", "TOTAL MATERIALES");
  const matCost = round2(lines.reduce((s, l) => s + round2(l.quantity * l.unitPrice), 0));
  totalCell(ws, `J${r}`, f(lines.length ? `SUM(J${first}:J${last})` : "0", matCost), money);
  totalCell(ws, `K${r}`, f(lines.length ? `SUM(K${first}:K${last})` : "0", round2(lines.reduce((s, l) => s + round2((l.quantity - round4(l.netQuantity ?? l.quantity)) * l.unitPrice), 0))), money);
  put(ws, `L${r}`, null, { fill: COLOR.navy, border: true });
  r = reconcileRows(ws, ctx, r, "MATERIAL", "I", "J", `J${r}`, matCost);
  ws.views = [{ state: "frozen", ySplit: headAt, showGridLines: false }];
  pageSetup(ws, d, { last: "L", lastRow: r, landscape: true, titlesRow: headAt });
}

function buildEquipmentSheet(ws: ExcelJS.Worksheet, ctx: Ctx) {
  const { d, money } = ctx;
  setWidths(ws, [1.5, 12, 36, 15, 7, 13, 14, 16, 28]);
  let r = docHeader(ws, ctx, "REQUERIMIENTO DE EQUIPOS (HORAS MÁQUINA)", { last: "I", center: ["C", "F"], info: ["G", "H", "I"] });
  r = clientBlock(ws, ctx, r, { l: ["B", "B", "C", "D"], r: ["E", "F", "G", "I"] }, false);
  bar(ws, r, "B", "I", "EQUIPOS Y HERRAMIENTAS CONSOLIDADOS");
  r++;
  headCells(ws, r, [
    ["B", "Código"],
    ["C", "Equipo / herramienta"],
    ["D", "Tenencia"],
    ["E", "Und."],
    ["F", "Cantidad"],
    ["G", "P.U."],
    ["H", "Parcial"],
    ["I", "Partidas"],
  ]);
  const headAt = r;
  r++;
  const lines = d.requirements.EQUIPO_HERRAMIENTA;
  const first = r;
  for (const l of lines) {
    put(ws, `B${r}`, l.code);
    put(ws, `C${r}`, l.name, { wrap: true });
    put(ws, `D${r}`, l.group ?? "—", { align: "center" });
    put(ws, `E${r}`, l.unit, { align: "center" });
    put(ws, `F${r}`, l.quantity, { fmt: NUM.qty4 });
    put(ws, `G${r}`, l.unitPrice, { fmt: money });
    put(ws, `H${r}`, f(`ROUND(F${r}*G${r},2)`, round2(l.quantity * l.unitPrice)), { fmt: money });
    put(ws, `I${r}`, l.sources, { wrap: true, size: 8 });
    gridRow(ws, r, "B", "I");
    fitRow(ws, r, [[l.name, "C", "C"], [l.sources, "I", "I", 8]]);
    r++;
  }
  if (!lines.length) emptyRow(ws, r++, "I");
  const last = r - 1;
  const hm = lines.filter((l) => l.unit.toLowerCase() === "hm").reduce((s, l) => s + l.quantity, 0);
  totalBar(ws, r, "B", "E", "TOTAL HORAS MÁQUINA (hm) Y COSTO DE EQUIPOS");
  totalCell(ws, `F${r}`, f(lines.length ? `SUMIF(E${first}:E${last},"hm",F${first}:F${last})` : "0", hm), NUM.hours);
  put(ws, `G${r}`, null, { fill: COLOR.navy, border: true });
  const eqCost = round2(lines.reduce((s, l) => s + round2(l.quantity * l.unitPrice), 0));
  totalCell(ws, `H${r}`, f(lines.length ? `SUM(H${first}:H${last})` : "0", eqCost), money);
  r = reconcileRows(ws, ctx, r, "EQUIPO_HERRAMIENTA", "G", "H", `H${r}`, eqCost);
  ws.views = [{ state: "frozen", ySplit: headAt, showGridLines: false }];
  pageSetup(ws, d, { last: "I", lastRow: r, titlesRow: headAt });
}

function buildSubcontractSheet(ws: ExcelJS.Worksheet, ctx: Ctx) {
  const { d, money } = ctx;
  setWidths(ws, [1.5, 12, 42, 7, 13, 14, 16, 28]);
  let r = docHeader(ws, ctx, "REQUERIMIENTO DE SUBCONTRATOS", { last: "H", center: ["C", "E"], info: ["F", "G", "H"] });
  r = clientBlock(ws, ctx, r, { l: ["B", "B", "C", "D"], r: ["E", "E", "F", "H"] }, false);
  bar(ws, r, "B", "H", "SUBCONTRATOS Y SERVICIOS DE TERCEROS");
  r++;
  headCells(ws, r, [
    ["B", "Código"],
    ["C", "Subcontrato / servicio"],
    ["D", "Und."],
    ["E", "Cantidad"],
    ["F", "P.U."],
    ["G", "Parcial"],
    ["H", "Partidas"],
  ]);
  const headAt = r;
  r++;
  const lines = d.requirements.SUBCONTRATO;
  const first = r;
  for (const l of lines) {
    put(ws, `B${r}`, l.code);
    put(ws, `C${r}`, l.name, { wrap: true });
    put(ws, `D${r}`, l.unit, { align: "center" });
    put(ws, `E${r}`, l.quantity, { fmt: NUM.qty4 });
    put(ws, `F${r}`, l.unitPrice, { fmt: money });
    put(ws, `G${r}`, f(`ROUND(E${r}*F${r},2)`, round2(l.quantity * l.unitPrice)), { fmt: money });
    put(ws, `H${r}`, l.sources, { wrap: true, size: 8 });
    gridRow(ws, r, "B", "H");
    fitRow(ws, r, [[l.name, "C", "C"], [l.sources, "H", "H", 8]]);
    r++;
  }
  if (!lines.length) emptyRow(ws, r++, "H");
  const last = r - 1;
  totalBar(ws, r, "B", "F", "TOTAL SUBCONTRATOS");
  const scCost = round2(lines.reduce((s, l) => s + round2(l.quantity * l.unitPrice), 0));
  totalCell(ws, `G${r}`, f(lines.length ? `SUM(G${first}:G${last})` : "0", scCost), money);
  put(ws, `H${r}`, null, { fill: COLOR.navy, border: true });
  r = reconcileRows(ws, ctx, r, "SUBCONTRATO", "F", "G", `G${r}`, scCost);
  ws.views = [{ state: "frozen", ySplit: headAt, showGridLines: false }];
  pageSetup(ws, d, { last: "H", lastRow: r, titlesRow: headAt });
}

// --- Libro ------------------------------------------------------------------------

export async function buildBudgetXlsx(d: BudgetXlsxData): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = d.company.legalName;
  wb.company = d.company.legalName;
  wb.title = `${d.quote.code} Rev ${d.quote.revision} — Presupuesto`;
  wb.subject = d.quote.title;
  wb.created = new Date();
  // Excel recalcula al abrir (los resultados en caché ya son los del ERP)
  wb.calcProperties.fullCalcOnLoad = true;

  const logoId = d.logo ? wb.addImage({ buffer: Buffer.from(d.logo.data) as unknown as ExcelJS.Buffer, extension: d.logo.extension }) : null;
  const ctx: Ctx = { d, logoId, money: MONEY_FORMAT[d.quote.currency] };

  // Orden de las pestañas; se llenan en orden de dependencia (APU → Desagregado → Resumen)
  const navy = { properties: { tabColor: { argb: COLOR.navy } } };
  const blue = { properties: { tabColor: { argb: COLOR.blue } } };
  const summary = wb.addWorksheet(XLSX_SHEETS.summary, navy);
  const breakdown = wb.addWorksheet(XLSX_SHEETS.breakdown, navy);
  const apu = wb.addWorksheet(XLSX_SHEETS.apu, navy);
  const labor = wb.addWorksheet(XLSX_SHEETS.labor, blue);
  const material = wb.addWorksheet(XLSX_SHEETS.material, blue);
  const equipment = wb.addWorksheet(XLSX_SHEETS.equipment, blue);
  const subcontract = wb.addWorksheet(XLSX_SHEETS.subcontract, blue);
  const overhead = d.markup.ggMode === "DESAGREGADO" && d.overhead.length > 0 ? wb.addWorksheet(XLSX_SHEETS.overhead, navy) : null;

  const apuRefs = buildApuSheet(apu, ctx);
  const bd = buildBreakdownSheet(breakdown, ctx, apuRefs);
  ctx.bd = bd;
  const gg = overhead ? buildOverheadSheet(overhead, ctx) : null;
  buildSummarySheet(summary, ctx, bd, gg);
  buildLaborSheet(labor, ctx);
  buildMaterialSheet(material, ctx);
  buildEquipmentSheet(equipment, ctx);
  buildSubcontractSheet(subcontract, ctx);

  return Buffer.from(await wb.xlsx.writeBuffer());
}
