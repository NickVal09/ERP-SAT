/**
 * Cronograma Gantt y Curva S de una OT en Excel (Cronograma_CurvaS_<OT>.xlsx),
 * con fórmulas nativas y un gráfico de líneas nativo:
 *
 *   1 Dashboard y Curva S   fecha de corte (editable), BAC, PV, EV, AC, CV = EV − AC,
 *                           SV = EV − PV, CPI = EV / AC, SPI = EV / PV, EAC, VAC;
 *                           tabla por periodo (día o semana) y gráfico PV / EV / AC
 *   2 Cronograma Gantt      partidas (WBS): metrado, rendimiento, duración teórica,
 *                           inicio / fin previstos, avance real y estado (fórmulas) y
 *                           una matriz de días/semanas con formato condicional:
 *                           programado · ejecutado en programa · ejecutado fuera de programa
 *   3 Datos de avance       registro cronológico de partes diarios, salidas de almacén y
 *                           servicios: metrado, HH, costo imputado y valor ganado (fuente)
 *   4 Calendario            días no laborables y feriados que usan WORKDAY.INTL / NETWORKDAYS.INTL
 *
 * Reglas iguales a las del ERP (lib/operations/earned-value.ts):
 *   PV  línea base vigente (fija: la base de datos no permite modificarla), por periodo
 *   EV  Σ min(metrado aprobado acumulado, metrado LB) × costo unitario LB
 *   AC  MO y equipos de partes aprobados + salidas de almacén − devoluciones + servicios
 * Solo los registros con «Cuenta = Sí» (partes APROBADOS, kardex y servicios) suman.
 *
 * Cada fórmula lleva su resultado calculado como caché: el libro muestra los
 * mismos valores al abrirse (y en visores que no recalculan) y Excel recalcula
 * al cambiar la fecha de corte o los datos. Función pura (sin base de datos).
 */
import ExcelJS from "exceljs";
import { BRAND_HEX } from "@/lib/brand";
import { addCalendarDays, dateKey, holidaySet, isWorkingDay, toUtcDate, workday } from "@/lib/engine/calendar";
import { addLineChart, type LineChartSpec } from "./xlsx-chart";

// --- Contrato -----------------------------------------------------------------

export interface ScheduleXlsxTask {
  code: string;
  description: string;
  unit: string;
  /** Metrado de la partida (programación vigente) */
  qty: number;
  /** Rendimiento diario del APU por cuadrilla; null = partida a precio directo */
  dailyOutput: number | null;
  crews: number;
  durationDays: number;
  start: string | null;
  end: string | null;
  baselineStart: string | null;
  baselineEnd: string | null;
  /** Costo presupuestado y metrado de la línea base (base del valor ganado) */
  budgetCost: number;
  budgetQty: number;
  critical: boolean;
}

export type LedgerSource = "PARTE" | "KARDEX" | "SERVICIO";

export interface ScheduleXlsxLedgerRow {
  date: string;
  document: string;
  source: LedgerSource;
  /** Estado del documento (Aprobado, Enviado, Borrador…) */
  status: string;
  /** Cuenta para la Curva S (parte aprobado, kardex o servicio recibido) */
  counted: boolean;
  /** Código de partida (null = costo sin partida) */
  code: string | null;
  description: string;
  unit: string;
  qty: number;
  hours: number;
  labor: number;
  equipment: number;
  materials: number;
  services: number;
}

export interface ScheduleXlsxData {
  company: { legalName: string; ruc: string };
  logo?: { data: Uint8Array; extension: "png" | "jpeg"; width: number; height: number } | null;
  workOrder: {
    number: string;
    title: string;
    project: string;
    client: string | null;
    location: string | null;
    quote: string | null;
    resident: string | null;
    supervisor: string | null;
    status: string;
  };
  calendar: { name: string | null; weekendMask: string; holidays: { date: string; name: string }[] };
  baseline: { version: number; start: string; end: string; workingDays: number } | null;
  /** Fecha de corte inicial (hoy) */
  cutoff: string;
  tasks: ScheduleXlsxTask[];
  /** PV acumulado por periodo (línea base), en orden de fecha */
  curve: { date: string; pv: number }[];
  step: "day" | "week";
  ledger: ScheduleXlsxLedgerRow[];
  generatedAt: string;
}

export const SCHEDULE_SHEETS = { dashboard: "Dashboard y Curva S", gantt: "Cronograma Gantt", data: "Datos de avance", calendar: "Calendario" } as const;

export function scheduleXlsxFileName(workOrderNumber: string) {
  return `Cronograma_CurvaS_${workOrderNumber.replace(/[^\w.-]+/g, "-")}.xlsx`;
}

// --- Utilidades -----------------------------------------------------------------

const S1 = SCHEDULE_SHEETS.dashboard;
const S2 = SCHEDULE_SHEETS.gantt;
const S3 = SCHEDULE_SHEETS.data;
const S4 = SCHEDULE_SHEETS.calendar;
const q = (sheet: string) => `'${sheet}'!`;

const FONT = "Arial";
const MONEY = '"S/" #,##0.00;[Red]-"S/" #,##0.00';
const QTY = "#,##0.00";
const PCT = "0.0%";
const RATIO = "0.00";
const DATE = "dd/mm/yyyy";
const HIDDEN = ";;;";
const argb = (hex: string) => `FF${hex}`;

const COLORS = {
  planned: "93C5FD",
  done: "16A34A",
  outside: "F59E0B",
  idle: "E2E8F0",
  cutoff: "DC2626",
  pv: BRAND_HEX.navy,
  ev: BRAND_HEX.cyan,
  ac: "EA580C",
  input: "FEF9C3",
};

const SOURCE_LABEL: Record<LedgerSource, string> = { PARTE: "Parte diario", KARDEX: "Almacén (kardex)", SERVICIO: "Servicio (OC)" };
const SOURCE_ORDER: Record<LedgerSource, number> = { PARTE: 0, KARDEX: 1, SERVICIO: 2 };
const YES = "Sí";
const NO = "No";

/** Número de serie de Excel de una fecha "AAAA-MM-DD". */
export const excelSerial = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000 + 25_569;
const asDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`);

function colName(n: number) {
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

type Cached = number | string | boolean | Date | { error: "#N/A" | "#DIV/0!" | "#VALUE!" };
const NA = { error: "#N/A" as const };
const f = (formula: string, result: Cached): ExcelJS.CellValue => ({ formula, result }) as ExcelJS.CellValue;

const thin = (hex: string = BRAND_HEX.border): Partial<ExcelJS.Border> => ({ style: "thin", color: { argb: argb(hex) } });
const BOX: Partial<ExcelJS.Borders> = { top: thin(), bottom: thin(), left: thin(), right: thin() };
const solid = (hex: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb: argb(hex) } });

function headerCell(c: ExcelJS.Cell, text: string) {
  c.value = text;
  c.font = { name: FONT, size: 8.5, bold: true, color: { argb: "FFFFFFFF" } };
  c.fill = solid(BRAND_HEX.navy);
  c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  c.border = BOX;
}

function bodyCell(c: ExcelJS.Cell, opts: { numFmt?: string; align?: "left" | "center" | "right"; bold?: boolean; zebra?: boolean; color?: string; wrap?: boolean } = {}) {
  c.font = { name: FONT, size: 8.5, bold: opts.bold, color: opts.color ? { argb: argb(opts.color) } : undefined };
  if (opts.numFmt) c.numFmt = opts.numFmt;
  c.alignment = { vertical: "middle", horizontal: opts.align, wrapText: opts.wrap };
  c.border = BOX;
  if (opts.zebra) c.fill = solid(BRAND_HEX.zebra);
}

function title(ws: ExcelJS.Worksheet, cell: string, text: string, size = 14) {
  const c = ws.getCell(cell);
  c.value = text;
  c.font = { name: FONT, size, bold: true, color: { argb: argb(BRAND_HEX.navy) } };
  c.alignment = { vertical: "middle" };
}

function note(ws: ExcelJS.Worksheet, cell: string, text: string) {
  const c = ws.getCell(cell);
  c.value = text;
  c.font = { name: FONT, size: 8, italic: true, color: { argb: argb(BRAND_HEX.subtle) } };
}

function section(ws: ExcelJS.Worksheet, row: number, from: number, to: number, text: string) {
  ws.mergeCells(row, from, row, to);
  const c = ws.getCell(row, from);
  c.value = text.toUpperCase();
  c.font = { name: FONT, size: 9.5, bold: true, color: { argb: argb(BRAND_HEX.navy) } };
  c.border = { bottom: { style: "medium", color: { argb: argb(BRAND_HEX.cyan) } } };
  for (let col = from; col <= to; col++) ws.getCell(row, col).border = { bottom: { style: "medium", color: { argb: argb(BRAND_HEX.cyan) } } };
}

// --- Cálculos (caché de las fórmulas) -------------------------------------------------

interface LedgerCalc extends ScheduleXlsxLedgerRow {
  row: number;
  cost: number;
  cumQty: number;
  ev: number;
}

function computeLedger(data: ScheduleXlsxData, firstRow: number) {
  const rows = [...data.ledger].sort((a, b) => a.date.localeCompare(b.date) || SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source] || a.document.localeCompare(b.document, "es", { numeric: true }) || (a.code ?? "").localeCompare(b.code ?? "", "es", { numeric: true }));
  const tasks = new Map(data.tasks.map((t) => [t.code, t]));
  const cum = new Map<string, number>();
  return rows.map((r, i): LedgerCalc => {
    const cost = r.labor + r.equipment + r.materials + r.services;
    let cumQty = 0;
    let ev = 0;
    if (r.counted && r.code) {
      cumQty = (cum.get(r.code) ?? 0) + r.qty;
      cum.set(r.code, cumQty);
      const t = tasks.get(r.code);
      if (t && r.qty !== 0) {
        const cu = t.budgetQty !== 0 ? t.budgetCost / t.budgetQty : 0;
        ev = cu * (Math.min(cumQty, t.budgetQty) - Math.min(cumQty - r.qty, t.budgetQty));
      }
    }
    return { ...r, row: firstRow + i, cost, cumQty, ev };
  });
}

/** Columnas de la matriz temporal: días (proyectos cortos) o semanas que empiezan en lunes. */
function timeline(data: ScheduleXlsxData, ledger: LedgerCalc[]) {
  const dates = [
    ...data.tasks.flatMap((t) => [t.start, t.end, t.baselineStart, t.baselineEnd]),
    ...ledger.filter((r) => r.counted && r.qty > 0).map((r) => r.date),
  ].filter((x): x is string => !!x);
  if (dates.length === 0) dates.push(data.cutoff);
  let first = dates.reduce((a, b) => (a < b ? a : b));
  let last = dates.reduce((a, b) => (a > b ? a : b));
  // La fecha de corte entra en la matriz si está cerca del plazo (hasta 60 días)
  const near = (a: string, b: string) => Math.abs(toUtcDate(a).getTime() - toUtcDate(b).getTime()) <= 60 * 86_400_000;
  if (data.cutoff < first && near(data.cutoff, first)) first = data.cutoff;
  if (data.cutoff > last && near(data.cutoff, last)) last = data.cutoff;
  const span = Math.round((toUtcDate(last).getTime() - toUtcDate(first).getTime()) / 86_400_000) + 1;
  const weekly = span > 150;
  const cols: string[] = [];
  if (weekly) {
    const d0 = toUtcDate(first);
    let monday = addCalendarDays(d0, -((d0.getUTCDay() + 6) % 7));
    while (dateKey(monday) <= last && cols.length < 260) {
      cols.push(dateKey(monday));
      monday = addCalendarDays(monday, 7);
    }
  } else {
    for (let i = 0; i < span; i++) cols.push(dateKey(addCalendarDays(first, i)));
  }
  return { cols, weekly };
}

// --- Libro -------------------------------------------------------------------------

/** Libro de exceljs y la definición del gráfico (se agrega al escribir el archivo). */
export function buildScheduleWorkbook(data: ScheduleXlsxData): { workbook: ExcelJS.Workbook; chart: LineChartSpec } {
  if (data.tasks.length === 0) throw new Error("La OT no tiene partidas programadas");
  const wb = new ExcelJS.Workbook();
  wb.creator = data.company.legalName;
  wb.title = `Cronograma y Curva S ${data.workOrder.number}`;
  wb.subject = data.workOrder.project;
  wb.created = new Date(data.generatedAt);
  wb.calcProperties.fullCalcOnLoad = true;

  const dash = wb.addWorksheet(S1, { properties: { tabColor: { argb: argb(BRAND_HEX.navy) } }, views: [{ showGridLines: false }] });
  const gantt = wb.addWorksheet(S2, { properties: { tabColor: { argb: argb(BRAND_HEX.cyan) } } });
  const sheetData = wb.addWorksheet(S3, { properties: { tabColor: { argb: argb(COLORS.done) } } });
  const cal = wb.addWorksheet(S4, { properties: { tabColor: { argb: argb(BRAND_HEX.subtle) } } });

  const cutoffSerial = excelSerial(data.cutoff);

  // Rangos compartidos
  const D = { first: 7, last: 7 + Math.max(1, data.ledger.length) - 1 };
  const dr = (col: string) => `${q(S3)}$${col}$${D.first}:$${col}$${D.last}`;
  const G = { first: 8, last: 8 + data.tasks.length - 1 };
  const gr = (col: string) => `${q(S2)}$${col}$${G.first}:$${col}$${G.last}`;
  const H = { first: 8, last: 8 + Math.max(1, data.calendar.holidays.length) - 1 };
  const HOL = `${q(S4)}$B$${H.first}:$B$${H.last}`;
  const MASK = `${q(S4)}$C$4`;
  const CORTE = `${q(S1)}$C$15`;
  const holidays = data.calendar.holidays.map((h) => h.date);
  const holSet = holidaySet(holidays);
  const mask = data.calendar.weekendMask;

  const ledger = computeLedger(data, D.first);
  const taskCalc = data.tasks.map((t) => {
    const executed = ledger.filter((r) => r.counted && r.code === t.code).reduce((s, r) => s + r.qty, 0);
    const progress = t.qty > 0 ? Math.min(1, executed / t.qty) : 0;
    const cu = t.budgetQty !== 0 ? t.budgetCost / t.budgetQty : 0;
    let status: string;
    if (progress >= 1) status = "Terminada";
    else if (!t.start) status = "Sin programar";
    else if (progress > 0) status = data.cutoff > (t.end ?? t.start) ? "Atrasada" : "En ejecución";
    else status = data.cutoff > t.start ? "Atrasada" : "Por iniciar";
    const executedDays = new Set(ledger.filter((r) => r.counted && r.code === t.code && r.qty > 0).map((r) => r.date));
    return { ...t, executed, progress, cu, status, executedDays };
  });

  // =========================== Hoja 4: Calendario ===========================
  cal.columns = [{ width: 2 }, { width: 16 }, { width: 46 }];
  title(cal, "B2", "Calendario laboral del cronograma", 13);
  cal.getCell("B4").value = "Días no laborables (L M M J V S D)";
  cal.getCell("B4").font = { name: FONT, size: 9, bold: true };
  const maskCell = cal.getCell("C4");
  maskCell.value = mask;
  maskCell.numFmt = "@";
  maskCell.font = { name: "Consolas", size: 10, bold: true, color: { argb: argb(BRAND_HEX.navy) } };
  maskCell.fill = solid(COLORS.input);
  maskCell.border = BOX;
  cal.getCell("B5").value = "Calendario";
  cal.getCell("B5").font = { name: FONT, size: 9, bold: true };
  cal.getCell("C5").value = data.calendar.name ?? "Calendario predeterminado";
  cal.getCell("C5").font = { name: FONT, size: 9 };
  note(cal, "B6", "1 = día no laborable (lunes a domingo). Lo usan WORKDAY.INTL y NETWORKDAYS.INTL del cronograma.");
  headerCell(cal.getCell("B7"), "Feriado");
  headerCell(cal.getCell("C7"), "Descripción");
  data.calendar.holidays.forEach((h, i) => {
    const r = H.first + i;
    const a = cal.getCell(`B${r}`);
    a.value = asDate(h.date);
    bodyCell(a, { numFmt: DATE, align: "center", zebra: i % 2 === 1 });
    const b = cal.getCell(`C${r}`);
    b.value = h.name;
    bodyCell(b, { zebra: i % 2 === 1 });
  });
  if (data.calendar.holidays.length === 0) note(cal, "C8", "Sin feriados registrados en el calendario.");

  // =========================== Hoja 3: Datos de avance ===========================
  const dataCols: [string, number][] = [
    ["N°", 5], ["Fecha", 11], ["Documento", 13], ["Fuente", 15], ["Estado", 11], ["Partida", 10], ["Descripción", 40], ["Und", 6],
    ["Metrado diario", 11], ["HH consumidas", 10], ["Costo MO (S/)", 12], ["Costo equipos (S/)", 12], ["Costo materiales (S/)", 12],
    ["Costo servicios (S/)", 12], ["Costo imputado (S/)", 13], ["Cuenta Curva S", 9], ["Metrado acumulado", 11], ["Valor ganado EV (S/)", 13],
  ];
  sheetData.columns = dataCols.map(([, w]) => ({ width: w }));
  title(sheetData, "A1", `Datos de avance diario y cuadrillas · ${data.workOrder.number}`, 13);
  note(sheetData, "A2", "Registro cronológico: partes diarios (MO y equipos), salidas y devoluciones de almacén (materiales) y servicios recibidos. Fuente del Dashboard y del Gantt.");
  note(sheetData, "A3", "Solo cuentan para la Curva S los registros con «Cuenta = Sí»: partes APROBADOS, kardex y servicios. El EV no supera el metrado de la línea base.");
  dataCols.forEach(([h], i) => headerCell(sheetData.getCell(6, i + 1), h));
  sheetData.getRow(6).height = 30;
  // Totales (registros que cuentan)
  sheetData.getCell("H5").value = "Totales (cuentan)";
  sheetData.getCell("H5").font = { name: FONT, size: 8.5, bold: true, color: { argb: argb(BRAND_HEX.navy) } };
  sheetData.getCell("H5").alignment = { horizontal: "right" };
  const pick: Record<string, (r: LedgerCalc) => number> = {
    I: (r) => r.qty, J: (r) => r.hours, K: (r) => r.labor, L: (r) => r.equipment, M: (r) => r.materials, N: (r) => r.services, O: (r) => r.cost, R: (r) => r.ev,
  };
  for (const [col, get] of Object.entries(pick)) {
    const total = ledger.filter((r) => r.counted).reduce((s, r) => s + get(r), 0);
    const c = sheetData.getCell(`${col}5`);
    c.value = f(`SUMIFS($${col}$${D.first}:$${col}$${D.last},$P$${D.first}:$P$${D.last},"${YES}")`, total);
    bodyCell(c, { numFmt: col === "I" || col === "J" ? QTY : MONEY, align: "right", bold: true });
    c.fill = solid(BRAND_HEX.zebra);
  }
  if (ledger.length === 0) {
    const c = sheetData.getCell(`G${D.first}`);
    c.value = "Sin partes diarios ni consumos registrados.";
    c.font = { name: FONT, size: 8.5, italic: true, color: { argb: argb(BRAND_HEX.subtle) } };
    sheetData.getCell(`P${D.first}`).value = NO;
    for (const col of ["I", "J", "K", "L", "M", "N"]) sheetData.getCell(`${col}${D.first}`).value = 0;
    sheetData.getCell(`O${D.first}`).value = f(`SUM(K${D.first}:N${D.first})`, 0);
    sheetData.getCell(`Q${D.first}`).value = 0;
    sheetData.getCell(`R${D.first}`).value = 0;
  }
  ledger.forEach((r, i) => {
    const row = r.row;
    const z = i % 2 === 1;
    const set = (col: string, value: ExcelJS.CellValue, opts: Parameters<typeof bodyCell>[1] = {}) => {
      const c = sheetData.getCell(`${col}${row}`);
      c.value = value;
      bodyCell(c, { zebra: z, ...opts });
    };
    set("A", i + 1, { align: "center" });
    set("B", asDate(r.date), { numFmt: DATE, align: "center" });
    set("C", r.document, { align: "center" });
    set("D", SOURCE_LABEL[r.source]);
    set("E", r.status, { align: "center", color: r.counted ? undefined : BRAND_HEX.subtle });
    set("F", r.code ?? null, { align: "center" });
    set("G", r.description);
    set("H", r.unit, { align: "center" });
    set("I", r.qty, { numFmt: QTY, align: "right" });
    set("J", r.hours, { numFmt: QTY, align: "right" });
    set("K", r.labor, { numFmt: MONEY, align: "right" });
    set("L", r.equipment, { numFmt: MONEY, align: "right" });
    set("M", r.materials, { numFmt: MONEY, align: "right" });
    set("N", r.services, { numFmt: MONEY, align: "right" });
    set("O", f(`SUM(K${row}:N${row})`, r.cost), { numFmt: MONEY, align: "right", bold: true });
    set("P", r.counted ? YES : NO, { align: "center", bold: r.counted, color: r.counted ? COLORS.done : BRAND_HEX.subtle });
    set("Q", f(`IF(AND(P${row}="${YES}",F${row}<>""),SUMIFS($I$${D.first}:I${row},$F$${D.first}:F${row},F${row},$P$${D.first}:P${row},"${YES}"),0)`, r.cumQty), { numFmt: QTY, align: "right" });
    const match = `MATCH(F${row},${gr("A")},0)`;
    set(
      "R",
      f(`IF(AND(P${row}="${YES}",F${row}<>"",I${row}<>0),IFERROR(INDEX(${gr("O")},${match})*(MIN(Q${row},INDEX(${gr("N")},${match}))-MIN(Q${row}-I${row},INDEX(${gr("N")},${match}))),0),0)`, r.ev),
      { numFmt: MONEY, align: "right" },
    );
  });
  sheetData.views = [{ state: "frozen", xSplit: 0, ySplit: 6 }];
  sheetData.autoFilter = `A6:R${D.last}`;
  sheetData.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 } };

  // =========================== Hoja 2: Cronograma Gantt ===========================
  const { cols: periods, weekly } = timeline(data, ledger);
  const M0 = 19; // columna S: inicio de la matriz
  const ganttCols: [string, number][] = [
    ["Código", 10], ["Descripción de la partida", 40], ["Und", 6], ["Metrado total", 11], ["Rendimiento diario (und/día)", 11], ["Cuadrillas", 8],
    ["Duración teórica (días)", 9], ["Inicio previsto", 11], ["Fin previsto", 11], ["Avance físico real", 9], ["Estado", 12],
    ["Metrado ejecutado (aprobado)", 11], ["Presupuesto LB (S/)", 13], ["Metrado LB", 11], ["C.U. LB (S/)", 11], ["Inicio LB", 11], ["Fin LB", 11],
  ];
  gantt.columns = [...ganttCols.map(([, w]) => ({ width: w })), { width: 1.5 }, ...periods.map(() => ({ width: weekly ? 6 : 3.4 }))];
  title(gantt, "A1", `Cronograma Gantt y programación ${weekly ? "semanal" : "diaria"} · ${data.workOrder.number}`, 13);
  gantt.getCell("A2").value = `${data.workOrder.project}${data.workOrder.client ? ` · ${data.workOrder.client}` : ""}`;
  gantt.getCell("A2").font = { name: FONT, size: 9, color: { argb: argb(BRAND_HEX.subtle) } };
  gantt.getCell("J3").value = "Corte:";
  gantt.getCell("J3").font = { name: FONT, size: 8.5, bold: true };
  gantt.getCell("J3").alignment = { horizontal: "right" };
  const cutCell = gantt.getCell("K3");
  cutCell.value = f(CORTE, cutoffSerial);
  cutCell.numFmt = DATE;
  cutCell.font = { name: FONT, size: 8.5, bold: true, color: { argb: argb(COLORS.cutoff) } };
  gantt.getCell("A3").value = "Duración teórica = metrado / (rendimiento × cuadrillas), redondeada al día; fin previsto = WORKDAY.INTL con el calendario.";
  gantt.getCell("A3").font = { name: FONT, size: 8, italic: true, color: { argb: argb(BRAND_HEX.subtle) } };
  const legend = gantt.getCell("A4");
  const sq = (hex: string, text: string) => [
    { text: "■ ", font: { name: FONT, size: 11, color: { argb: argb(hex) } } },
    { text: `${text}     `, font: { name: FONT, size: 8.5, color: { argb: argb(BRAND_HEX.text) } } },
  ];
  legend.value = {
    richText: [
      { text: "Leyenda:  ", font: { name: FONT, size: 8.5, bold: true } },
      ...sq(COLORS.planned, "Programado (día hábil)"),
      ...sq(COLORS.done, "Ejecutado en programa (parte aprobado)"),
      ...sq(COLORS.outside, "Ejecutado fuera de programa"),
      ...(weekly ? [] : sq(COLORS.idle, "No laborable")),
      ...sq(COLORS.cutoff, "Fecha de corte"),
    ],
  };
  section(gantt, 6, 1, 17, "Programación por partida (WBS)");
  ganttCols.forEach(([h], i) => headerCell(gantt.getCell(7, i + 1), h));
  gantt.getRow(7).height = 40;

  // Encabezado de la matriz: meses (fila 6) y días / semanas (fila 7)
  let monthStart = 0;
  periods.forEach((p, i) => {
    const c = gantt.getCell(7, M0 + i);
    c.value = asDate(p);
    c.numFmt = weekly ? "dd/mm" : "dd";
    c.font = { name: FONT, size: 7, bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = solid(BRAND_HEX.navyDeep);
    c.alignment = { horizontal: "center", vertical: "middle", textRotation: weekly ? 90 : 0 };
    c.border = BOX;
    const month = p.slice(0, 7);
    const nextMonth = periods[i + 1]?.slice(0, 7);
    if (nextMonth !== month) {
      if (i > monthStart) gantt.mergeCells(6, M0 + monthStart, 6, M0 + i);
      const m = gantt.getCell(6, M0 + monthStart);
      m.value = new Intl.DateTimeFormat("es-PE", { month: weekly ? "short" : "long", year: "numeric", timeZone: "UTC" }).format(asDate(p));
      m.font = { name: FONT, size: 7.5, bold: true, color: { argb: argb(BRAND_HEX.navy) } };
      m.alignment = { horizontal: "center" };
      m.fill = solid(BRAND_HEX.zebra);
      monthStart = i + 1;
    }
  });

  taskCalc.forEach((t, i) => {
    const r = G.first + i;
    const z = i % 2 === 1;
    const set = (col: string, value: ExcelJS.CellValue, opts: Parameters<typeof bodyCell>[1] = {}) => {
      const c = gantt.getCell(`${col}${r}`);
      c.value = value;
      bodyCell(c, { zebra: z, ...opts });
      return c;
    };
    set("A", t.code, { align: "center", bold: t.critical, color: t.critical ? COLORS.cutoff : undefined });
    set("B", t.description, { wrap: true });
    set("C", t.unit, { align: "center" });
    set("D", t.qty, { numFmt: QTY, align: "right" });
    set("E", t.dailyOutput ?? null, { numFmt: QTY, align: "right" });
    set("F", t.crews, { align: "center" });
    // Duración: fórmula si coincide con la regla del ERP; si se fijó a mano, el valor
    const apuDuration = t.dailyOutput && t.dailyOutput > 0 && t.crews > 0 ? Math.max(1, Math.ceil(Number((t.qty / (t.dailyOutput * t.crews)).toPrecision(12)))) : null;
    set("G", apuDuration === t.durationDays ? f(`MAX(1,ROUNDUP(D${r}/(E${r}*F${r}),0))`, t.durationDays) : t.durationDays, { align: "center" });
    set("H", t.start ? asDate(t.start) : null, { numFmt: DATE, align: "center" });
    const computedEnd = t.start ? dateKey(t.durationDays <= 1 ? toUtcDate(t.start) : workday(t.start, t.durationDays - 1, mask, holidays)) : null;
    set(
      "I",
      t.start && t.end && computedEnd === t.end ? f(`IF(G${r}<=1,H${r},WORKDAY.INTL(H${r},G${r}-1,${MASK},${HOL}))`, excelSerial(t.end)) : t.end ? asDate(t.end) : null,
      { numFmt: DATE, align: "center" },
    );
    set("J", f(`IF(D${r}>0,MIN(1,L${r}/D${r}),0)`, t.progress), { numFmt: PCT, align: "right", bold: true });
    set("K", f(`IF(J${r}>=1,"Terminada",IF(H${r}="","Sin programar",IF(J${r}>0,IF($K$3>I${r},"Atrasada","En ejecución"),IF($K$3>H${r},"Atrasada","Por iniciar"))))`, t.status), { align: "center" });
    set("L", f(`SUMIFS(${dr("I")},${dr("F")},$A${r},${dr("P")},"${YES}")`, t.executed), { numFmt: QTY, align: "right" });
    set("M", t.budgetCost, { numFmt: MONEY, align: "right" });
    set("N", t.budgetQty, { numFmt: QTY, align: "right" });
    set("O", f(`IFERROR(M${r}/N${r},0)`, t.cu), { numFmt: MONEY, align: "right" });
    set("P", t.baselineStart ? asDate(t.baselineStart) : null, { numFmt: DATE, align: "center" });
    set("Q", t.baselineEnd ? asDate(t.baselineEnd) : null, { numFmt: DATE, align: "center" });

    // Matriz: 3 ejecutado en programa · 2 ejecutado fuera de programa · 1 programado · 0 nada · −1 no laborable
    periods.forEach((p, k) => {
      const col = colName(M0 + k);
      const c = gantt.getCell(`${col}${r}`);
      let code: number;
      let formula: string;
      if (weekly) {
        const endP = dateKey(addCalendarDays(p, 6));
        const done = [...t.executedDays].some((d) => d >= p && d <= endP);
        const inPlan = !!t.start && !!t.end && p <= t.end && endP >= t.start;
        code = done ? (inPlan ? 3 : 2) : inPlan ? 1 : 0;
        formula = `IF(COUNTIFS(${dr("F")},$A${r},${dr("B")},">="&${col}$7,${dr("B")},"<="&${col}$7+6,${dr("P")},"${YES}",${dr("I")},">0")>0,IF(AND(${col}$7<=$I${r},${col}$7+6>=$H${r}),3,2),IF(AND(${col}$7<=$I${r},${col}$7+6>=$H${r}),1,0))`;
      } else {
        const done = t.executedDays.has(p);
        const inPlan = !!t.start && !!t.end && p >= t.start && p <= t.end;
        code = done ? (inPlan ? 3 : 2) : !isWorkingDay(p, mask, holSet) ? -1 : inPlan ? 1 : 0;
        formula = `IF(COUNTIFS(${dr("F")},$A${r},${dr("B")},${col}$7,${dr("P")},"${YES}",${dr("I")},">0")>0,IF(AND(${col}$7>=$H${r},${col}$7<=$I${r}),3,2),IF(NETWORKDAYS.INTL(${col}$7,${col}$7,${MASK},${HOL})=0,-1,IF(AND(${col}$7>=$H${r},${col}$7<=$I${r}),1,0)))`;
      }
      c.value = f(formula, code);
      c.numFmt = HIDDEN;
      c.border = { top: thin("E2E8F0"), bottom: thin("E2E8F0"), left: thin("F1F5F9"), right: thin("F1F5F9") };
    });
    gantt.getRow(r).height = 24;
  });

  if (periods.length) {
    const first = colName(M0);
    const lastCol = colName(M0 + periods.length - 1);
    const matrix = `${first}${G.first}:${lastCol}${G.last}`;
    const fillRule = (value: number, hex: string, priority: number): ExcelJS.ConditionalFormattingRule => ({
      type: "cellIs",
      operator: "equal",
      formulae: [String(value)],
      priority,
      style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: argb(hex) } }, font: { color: { argb: argb(hex) } } },
    });
    const cutoffExpr = weekly ? `AND($K$3>=${first}$7,$K$3<=${first}$7+6)` : `${first}$7=$K$3`;
    const red = { style: "medium" as const, color: { argb: argb(COLORS.cutoff) } };
    gantt.addConditionalFormatting({
      ref: matrix,
      rules: [
        { type: "expression", formulae: [cutoffExpr], priority: 1, style: { border: { left: red, right: red } } },
        fillRule(3, COLORS.done, 2),
        fillRule(2, COLORS.outside, 3),
        fillRule(1, COLORS.planned, 4),
        fillRule(-1, COLORS.idle, 5),
      ],
    });
    gantt.addConditionalFormatting({
      ref: `${first}7:${lastCol}7`,
      rules: [{ type: "expression", formulae: [cutoffExpr], priority: 6, style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: argb(COLORS.cutoff) } } } }],
    });
  }
  // Estado: atrasada en rojo, terminada en verde
  gantt.addConditionalFormatting({
    ref: `K${G.first}:K${G.last}`,
    rules: [
      { type: "expression", formulae: [`$K${G.first}="Atrasada"`], priority: 7, style: { font: { color: { argb: argb(COLORS.cutoff) }, bold: true } } },
      { type: "expression", formulae: [`$K${G.first}="Terminada"`], priority: 8, style: { font: { color: { argb: argb(COLORS.done) }, bold: true } } },
    ],
  });
  note(gantt, `A${G.last + 2}`, "Partidas en rojo: ruta crítica. Matriz: cada celda calcula su estado con COUNTIFS sobre «Datos de avance» y las fechas previstas (formato condicional por valor).");
  gantt.views = [{ state: "frozen", xSplit: 2, ySplit: 7 }];
  gantt.pageSetup = { orientation: "landscape", paperSize: 8 as ExcelJS.PaperSize, fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } };

  // =========================== Hoja 1: Dashboard y Curva S ===========================
  dash.columns = [{ width: 2 }, { width: 34 }, { width: 17 }, { width: 22 }, { width: 14 }, { width: 12 }, ...Array.from({ length: 12 }, () => ({ width: 12 }))];
  if (data.logo) {
    const id = wb.addImage({ buffer: Buffer.from(data.logo.data) as unknown as ExcelJS.Buffer, extension: data.logo.extension });
    const k = Math.min(200 / data.logo.width, 56 / data.logo.height);
    dash.addImage(id, { tl: { col: 1.05, row: 0.15 }, ext: { width: Math.round(data.logo.width * k), height: Math.round(data.logo.height * k) }, editAs: "oneCell" });
  }
  dash.getRow(1).height = 24;
  dash.getRow(2).height = 16;
  dash.getRow(3).height = 16;
  dash.mergeCells("C1:K1");
  title(dash, "C1", "CRONOGRAMA Y CURVA S · CONTROL DEL PROYECTO", 15);
  dash.mergeCells("C2:K2");
  dash.getCell("C2").value = `${data.company.legalName}  ·  RUC ${data.company.ruc}`;
  dash.getCell("C2").font = { name: FONT, size: 9, bold: true, color: { argb: argb(BRAND_HEX.navyDeep) } };
  dash.mergeCells("C3:K3");
  dash.getCell("C3").value = `${data.workOrder.number} · ${data.workOrder.title} · generado ${new Intl.DateTimeFormat("es-PE", { dateStyle: "short", timeStyle: "short", timeZone: "America/Lima" }).format(new Date(data.generatedAt))}`;
  dash.getCell("C3").font = { name: FONT, size: 8.5, color: { argb: argb(BRAND_HEX.subtle) } };
  for (let col = 2; col <= 11; col++) dash.getCell(3, col).border = { bottom: { style: "medium", color: { argb: argb(BRAND_HEX.navy) } } };

  section(dash, 5, 2, 5, "Datos del proyecto");
  const info: [string, string][] = [
    ["Orden de trabajo", `${data.workOrder.number} · ${data.workOrder.status}`],
    ["Proyecto", data.workOrder.project],
    ["Cliente", data.workOrder.client ?? "—"],
    ["Lugar / planta", data.workOrder.location ?? "—"],
    ["Residente / supervisor", [data.workOrder.resident, data.workOrder.supervisor].map((x) => x ?? "—").join(" / ")],
    ["Línea base (PV)", data.baseline ? `v${data.baseline.version} · ${data.baseline.start.split("-").reverse().join("/")} → ${data.baseline.end.split("-").reverse().join("/")} · ${data.baseline.workingDays} días hábiles` : "Sin línea base: programación vigente"],
    ["Calendario · periodo de la curva", `${data.calendar.name ?? "Predeterminado"} · ${data.step === "week" ? "semanal" : "diario"}`],
  ];
  info.forEach(([k, v], i) => {
    const r = 6 + i;
    const a = dash.getCell(`B${r}`);
    a.value = k;
    bodyCell(a, { bold: true, color: BRAND_HEX.navy });
    a.fill = solid(BRAND_HEX.zebra);
    dash.mergeCells(`C${r}:E${r}`);
    const b = dash.getCell(`C${r}`);
    b.value = v;
    bodyCell(b);
    for (const col of ["D", "E"]) dash.getCell(`${col}${r}`).border = BOX;
  });

  // Indicadores al corte
  const T = { first: 31, last: 31 + data.curve.length - 1 };
  const evAt = (iso: string) => ledger.filter((r) => r.date <= iso).reduce((s, r) => s + r.ev, 0);
  const acAt = (iso: string) => ledger.filter((r) => r.counted && r.date <= iso).reduce((s, r) => s + r.cost, 0);
  const bac = data.tasks.reduce((s, t) => s + t.budgetCost, 0);
  const pvAtCut = [...data.curve].reverse().find((p) => p.date <= data.cutoff)?.pv ?? 0;
  const ev = evAt(data.cutoff);
  const ac = acAt(data.cutoff);
  const cpi: number | string = ac !== 0 ? ev / ac : "—";
  const spi: number | string = pvAtCut !== 0 ? ev / pvAtCut : "—";
  const eac: number | string = typeof cpi === "number" && cpi !== 0 ? bac / cpi : "—";
  const vac: number | string = typeof eac === "number" ? bac - eac : "—";
  const grade = (v: number | string, none: string) => (typeof v === "number" ? (v >= 1 ? "Favorable" : v >= 0.9 ? "En alerta" : "Crítico") : none);

  section(dash, 14, 2, 5, "Indicadores de control al corte");
  const kpis: [string, ExcelJS.CellValue, string, string | ExcelJS.CellValue | null][] = [
    ["Fecha de corte (editable)", asDate(data.cutoff), DATE, "Cambie la fecha y Excel recalcula"],
    ["BAC · presupuesto a la conclusión", f(`SUM(${gr("M")})`, bac), MONEY, "Σ presupuesto LB"],
    ["PV · valor planificado", f(`IFERROR(INDEX($C$${T.first}:$C$${T.last},MATCH($C$15,$B$${T.first}:$B$${T.last},1)),0)`, pvAtCut), MONEY, "Curva S de la línea base"],
    ["EV · valor ganado", f(`SUMIFS(${dr("R")},${dr("B")},"<="&$C$15)`, ev), MONEY, "Metrado aprobado × C.U. LB"],
    ["AC · costo real", f(`SUMIFS(${dr("O")},${dr("B")},"<="&$C$15,${dr("P")},"${YES}")`, ac), MONEY, "MO + equipos + materiales + servicios"],
    ["% avance planificado", f("IFERROR(C17/C16,0)", bac ? pvAtCut / bac : 0), PCT, "PV / BAC"],
    ["% avance real", f("IFERROR(C18/C16,0)", bac ? ev / bac : 0), PCT, "EV / BAC"],
    ["CV · variación de costo", f("C18-C19", ev - ac), MONEY, f(`IF(C22>=0,"Bajo presupuesto","Sobrecosto")`, ev - ac >= 0 ? "Bajo presupuesto" : "Sobrecosto")],
    ["SV · variación de plazo", f("C18-C17", ev - pvAtCut), MONEY, f(`IF(C23>=0,"Adelantado / en plazo","Atrasado")`, ev - pvAtCut >= 0 ? "Adelantado / en plazo" : "Atrasado")],
    ["CPI · índice de desempeño del costo", f(`IFERROR(C18/C19,"—")`, cpi), RATIO, f(`IF(ISNUMBER(C24),IF(C24>=1,"Favorable",IF(C24>=0.9,"En alerta","Crítico")),"Sin costo real")`, grade(cpi, "Sin costo real"))],
    ["SPI · índice de desempeño del plazo", f(`IFERROR(C18/C17,"—")`, spi), RATIO, f(`IF(ISNUMBER(C25),IF(C25>=1,"Favorable",IF(C25>=0.9,"En alerta","Crítico")),"Sin valor planificado")`, grade(spi, "Sin valor planificado"))],
    ["EAC · estimado a la conclusión", f(`IFERROR(C16/C24,"—")`, eac), MONEY, "BAC / CPI"],
    ["VAC · variación a la conclusión", f(`IFERROR(C16-C26,"—")`, vac), MONEY, "BAC − EAC"],
  ];
  const formulaText = ["", "", "", "", "", "", "", "CV = EV − AC", "SV = EV − PV", "CPI = EV / AC", "SPI = EV / PV", "", ""];
  kpis.forEach(([label, value, fmt, extra], i) => {
    const r = 15 + i;
    const a = dash.getCell(`B${r}`);
    a.value = label;
    bodyCell(a, { bold: true, color: BRAND_HEX.navy });
    a.fill = solid(BRAND_HEX.zebra);
    const b = dash.getCell(`C${r}`);
    b.value = value;
    bodyCell(b, { numFmt: fmt, align: "right", bold: true });
    if (i === 0) b.fill = solid(COLORS.input);
    const c = dash.getCell(`D${r}`);
    c.value = extra;
    bodyCell(c, { align: "center", color: typeof extra === "string" ? BRAND_HEX.subtle : undefined, bold: typeof extra !== "string" });
    const e = dash.getCell(`E${r}`);
    e.value = formulaText[i] || null;
    bodyCell(e, { align: "center", color: BRAND_HEX.subtle });
  });
  dash.getCell("C15").dataValidation = {
    type: "date",
    operator: "greaterThan",
    allowBlank: false,
    showErrorMessage: true,
    errorTitle: "Fecha de corte",
    error: "Ingrese una fecha válida (dd/mm/aaaa).",
    formulae: [new Date(Date.UTC(2020, 0, 1))],
  };
  const redFont = { font: { color: { argb: argb(COLORS.cutoff) }, bold: true } };
  const greenFont = { font: { color: { argb: argb(COLORS.done) }, bold: true } };
  dash.addConditionalFormatting({
    ref: "C22:D23",
    rules: [
      { type: "expression", formulae: ["$C22<0"], priority: 1, style: redFont },
      { type: "expression", formulae: ["$C22>=0"], priority: 2, style: greenFont },
    ],
  });
  dash.addConditionalFormatting({
    ref: "C24:D25",
    rules: [
      { type: "expression", formulae: ["AND(ISNUMBER($C24),$C24<1)"], priority: 3, style: redFont },
      { type: "expression", formulae: ["AND(ISNUMBER($C24),$C24>=1)"], priority: 4, style: greenFont },
    ],
  });
  note(dash, "B28", "Solo cuentan los partes diarios APROBADOS (residente o gerencia técnica), las salidas de almacén y los servicios recibidos. Fuente: hoja «Datos de avance».");

  // Tabla de la Curva S (fuente del gráfico)
  section(dash, 29, 2, 11, `Curva S por periodo (${data.step === "week" ? "semanal" : "diario"}) · fuente del gráfico`);
  const tableHead = ["Periodo", "PV · Planificado (S/)", "EV · Valor ganado (S/)", "AC · Costo real (S/)", "% PV", "% EV", "SV (S/)", "CV (S/)", "SPI", "CPI"];
  tableHead.forEach((h, i) => headerCell(dash.getCell(30, 2 + i), h));
  dash.getRow(30).height = 30;
  const evSeries: (number | null)[] = [];
  const acSeries: (number | null)[] = [];
  data.curve.forEach((p, i) => {
    const r = T.first + i;
    const future = p.date > data.cutoff;
    const e = future ? null : evAt(p.date);
    const a = future ? null : acAt(p.date);
    evSeries.push(e);
    acSeries.push(a);
    const z = i % 2 === 1;
    const set = (col: string, value: ExcelJS.CellValue, numFmt?: string) => {
      const c = dash.getCell(`${col}${r}`);
      c.value = value;
      bodyCell(c, { numFmt, align: col === "B" ? "center" : "right", zebra: z });
    };
    set("B", asDate(p.date), DATE);
    set("C", p.pv, MONEY);
    set("D", f(`IF($B${r}>$C$15,NA(),SUMIFS(${dr("R")},${dr("B")},"<="&$B${r}))`, e ?? NA), MONEY);
    set("E", f(`IF($B${r}>$C$15,NA(),SUMIFS(${dr("O")},${dr("B")},"<="&$B${r},${dr("P")},"${YES}"))`, a ?? NA), MONEY);
    set("F", f(`IFERROR(C${r}/$C$16,0)`, bac ? p.pv / bac : 0), PCT);
    set("G", f(`IF(ISNUMBER(D${r}),IFERROR(D${r}/$C$16,0),NA())`, e == null ? NA : bac ? e / bac : 0), PCT);
    set("H", f(`IF(ISNUMBER(D${r}),D${r}-C${r},NA())`, e == null ? NA : e - p.pv), MONEY);
    set("I", f(`IF(ISNUMBER(E${r}),D${r}-E${r},NA())`, e == null || a == null ? NA : e - a), MONEY);
    set("J", f(`IF(ISNUMBER(D${r}),IF(C${r}>0,D${r}/C${r},NA()),NA())`, e == null || !(p.pv > 0) ? NA : e / p.pv), RATIO);
    set("K", f(`IF(ISNUMBER(E${r}),IF(E${r}>0,D${r}/E${r},NA()),NA())`, e == null || a == null || !(a > 0) ? NA : e / a), RATIO);
  });
  dash.addConditionalFormatting({
    ref: `D${T.first}:K${T.last}`,
    rules: [{ type: "expression", formulae: [`ISERROR(D${T.first})`], priority: 5, style: { font: { color: { argb: argb(BRAND_HEX.border) } } } }],
  });
  note(dash, `B${T.last + 2}`, "#N/A = periodo posterior a la fecha de corte (el gráfico corta la línea ahí).");
  dash.views = [{ showGridLines: false, state: "frozen", ySplit: 3 }];
  dash.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 } };

  const ref = (col: string) => `${q(S1)}$${col}$${T.first}:$${col}$${T.last}`;
  const chart: LineChartSpec = {
    sheet: S1,
    title: `Curva S · ${data.workOrder.number}`,
    from: { col: 6, row: 4 },
    to: { col: 17, row: 27 },
    categoriesRef: ref("B"),
    categories: data.curve.map((p) => excelSerial(p.date)),
    categoryFormat: "dd/mm",
    yAxisTitle: "Soles (S/) acumulados",
    yFormat: "#,##0",
    series: [
      { name: tableHead[1]!, nameRef: `${q(S1)}$C$30`, valuesRef: ref("C"), values: data.curve.map((p) => p.pv), color: COLORS.pv, dash: "dash", width: 2.25 },
      { name: tableHead[2]!, nameRef: `${q(S1)}$D$30`, valuesRef: ref("D"), values: evSeries, color: COLORS.ev, width: 2.25 },
      { name: tableHead[3]!, nameRef: `${q(S1)}$E$30`, valuesRef: ref("E"), values: acSeries, color: COLORS.ac, width: 2.25 },
    ],
  };
  return { workbook: wb, chart };
}

/** Archivo .xlsx: libro de exceljs + gráfico de líneas nativo de la Curva S. */
export async function buildScheduleXlsx(data: ScheduleXlsxData): Promise<Buffer> {
  const { workbook, chart } = buildScheduleWorkbook(data);
  const raw = await workbook.xlsx.writeBuffer();
  return addLineChart(Buffer.from(raw as ArrayBuffer), chart);
}
