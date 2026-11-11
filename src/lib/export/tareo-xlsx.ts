/**
 * Tareo semanal del personal de obra en Excel con el formato de SAT INDUSTRIALES S.A.C.
 *
 *   Cabecera   logo · razón social, RUC y título · semana N°, del, al
 *   Tabla      N° · DNI · Apellidos y nombres · Cargo · Régimen · Lun…Dom (horas o
 *              marca F / DM / V / P) · HN · 25 % · 35 % · Dom./fer. · Total HH ·
 *              Días · Tarifa h · Importe (fórmula) · OT
 *   Pie        totales con fórmulas, leyenda de factores y firmas
 *
 * Función pura: recibe el tareo ya consolidado (lib/hr/tareo) y devuelve el archivo.
 */
import ExcelJS from "exceljs";
import { BRAND_HEX } from "@/lib/brand";
import { OVERTIME_25, OVERTIME_35, REST_DAY_FACTOR, type TareoRow } from "@/lib/hr/tareo";
import { LABOR_REGIME_LABEL } from "@/lib/labels";

export interface TareoXlsxData {
  company: { legalName: string; ruc: string; area?: string | null };
  logo: { data: Uint8Array; extension: "png" | "jpeg"; width: number; height: number } | null;
  week: { start: string; end: string; days: string[] };
  holidays: { date: string; name: string }[];
  rows: TareoRow[];
  /** "Todas las OT" o "OT-26-0001 · Proyecto" */
  scope: string;
  generatedBy: string;
}

const FONT = "Arial";
const argb = (hex: string) => `FF${hex}`;
const C = {
  navy: argb(BRAND_HEX.navy),
  subtle: argb(BRAND_HEX.subtle),
  border: argb(BRAND_HEX.border),
  zebra: argb(BRAND_HEX.zebra),
  tint: "FFDCE8F4",
  rest: "FFFEF3C7",
  white: "FFFFFFFF",
};
const THIN = { style: "thin" as const, color: { argb: C.border } };
const GRID = { top: THIN, bottom: THIN, left: THIN, right: THIN };
const DAY_NAMES = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

export function isoWeek(iso: string) {
  // ISO 8601: la semana pertenece al año de su jueves
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  return { year: d.getUTCFullYear(), week: Math.ceil(((d.getTime() - yearStart) / 86_400_000 + 1) / 7) };
}

export function tareoFileName(weekStart: string) {
  const { year, week } = isoWeek(weekStart);
  return `Tareo semanal ${year}-S${String(week).padStart(2, "0")} (${weekStart}).xlsx`;
}

const col = (n: number) => {
  let s = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};

export async function buildTareoXlsx(d: TareoXlsxData): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = d.company.legalName;
  wb.created = new Date();
  const ws = wb.addWorksheet("Tareo", { views: [{ state: "frozen", xSplit: 4, ySplit: 8, showGridLines: false }] });

  // Columnas: A margen · B N° · C DNI · D nombre · E cargo · F régimen · G..M días · N HN · O 25 · P 35 · Q dom · R total · S días · T tarifa · U importe · V OT
  const widths = [1.5, 5, 11, 32, 22, 16, 7, 7, 7, 7, 7, 7, 7, 9, 9, 9, 10, 10, 7, 10, 13, 22];
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const LAST = "V";
  const put = (ref: string, v: ExcelJS.CellValue, s: { bold?: boolean; size?: number; color?: string; fill?: string; align?: "left" | "center" | "right"; fmt?: string; border?: boolean; wrap?: boolean } = {}) => {
    const c = ws.getCell(ref);
    c.value = v;
    c.font = { name: FONT, size: s.size ?? 9, bold: s.bold, color: { argb: s.color ?? argb(BRAND_HEX.text) } };
    c.alignment = { vertical: "middle", horizontal: s.align, wrapText: s.wrap };
    if (s.fill) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: s.fill } };
    if (s.fmt) c.numFmt = s.fmt;
    if (s.border) c.border = GRID;
    return c;
  };
  const span = (row: number, from: string, to: string, v: ExcelJS.CellValue, s: Parameters<typeof put>[2] = {}) => {
    ws.mergeCells(`${from}${row}:${to}${row}`);
    return put(`${from}${row}`, v, s);
  };

  // Cabecera
  ws.getRow(1).height = 6;
  for (const r of [2, 3, 4]) ws.getRow(r).height = 21;
  if (d.logo) {
    const id = wb.addImage({ buffer: Buffer.from(d.logo.data) as unknown as ExcelJS.Buffer, extension: d.logo.extension });
    const k = Math.min(150 / d.logo.width, 60 / d.logo.height);
    ws.addImage(id, { tl: { col: 1.05, row: 1.1 }, ext: { width: Math.round(d.logo.width * k), height: Math.round(d.logo.height * k) }, editAs: "oneCell" });
  } else {
    span(2, "B", "D", d.company.legalName, { bold: true, size: 14, color: C.navy });
  }
  span(2, "E", "Q", d.company.legalName, { bold: true, size: 14, color: C.navy, align: "center" });
  span(3, "E", "Q", [`RUC ${d.company.ruc}`, d.company.area?.trim()].filter(Boolean).join(" · "), { color: C.subtle, align: "center" });
  span(4, "E", "Q", "TAREO SEMANAL DEL PERSONAL DE OBRA", { bold: true, size: 12, color: C.navy, align: "center" });
  const { year, week } = isoWeek(d.week.start);
  const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
  (
    [
      ["Semana N°:", `${year}-S${String(week).padStart(2, "0")}`, undefined],
      ["Del:", asDate(d.week.start), "dd/mm/yyyy"],
      ["Al:", asDate(d.week.end), "dd/mm/yyyy"],
    ] as const
  ).forEach(([k, v, fmt], i) => {
    span(2 + i, "R", "S", k, { bold: true, color: C.subtle, align: "right" });
    span(2 + i, "T", "U", v, { bold: true, color: C.navy, fmt, align: "left" });
  });
  ws.getRow(5).height = 5;
  for (let i = 2; i <= 22; i++) ws.getRow(5).getCell(i).border = { bottom: { style: "medium", color: { argb: C.navy } } };

  const holidayMap = new Map(d.holidays.map((h) => [h.date, h.name]));
  span(6, "B", "M", `Alcance: ${d.scope}`, { color: C.subtle });
  span(6, "N", LAST, d.holidays.length ? `Feriados: ${d.holidays.map((h) => `${h.date.slice(8, 10)}/${h.date.slice(5, 7)} ${h.name}`).join(" · ")}` : "Sin feriados en la semana", { color: C.subtle, align: "right" });

  // Encabezado de la tabla
  const HEAD = 8;
  ws.getRow(HEAD).height = 30;
  const heads = ["N°", "DNI", "Apellidos y nombres", "Cargo", "Régimen", ...d.week.days.map((x, i) => `${DAY_NAMES[i]} ${x.slice(8, 10)}`), "HN", "H 25 %", "H 35 %", "Dom./ fer.", "Total HH", "Días", "Tarifa h (S/)", "Importe (S/)", "OT"];
  heads.forEach((h, i) => {
    const ref = `${col(i + 2)}${HEAD}`;
    const dayIdx = i - 5;
    const rest = dayIdx >= 0 && dayIdx < 7 && (dayIdx === 6 || holidayMap.has(d.week.days[dayIdx]!));
    put(ref, h, { bold: true, color: C.white, fill: rest ? "FFB45309" : C.navy, align: "center", border: true, wrap: true });
  });

  // Filas
  const first = HEAD + 1;
  d.rows.forEach((r, k) => {
    const row = first + k;
    const zebra = k % 2 ? C.zebra : undefined;
    const base = { border: true, fill: zebra } as const;
    put(`B${row}`, k + 1, { ...base, align: "center" });
    put(`C${row}`, r.dni, { ...base, align: "center" });
    put(`D${row}`, r.name, base);
    put(`E${row}`, r.jobTitle, base);
    put(`F${row}`, LABOR_REGIME_LABEL[r.regime] ?? r.regime, { ...base, size: 8 });
    r.days.forEach((day, i) => {
      const rest = i === 6 || holidayMap.has(day.date);
      put(`${col(7 + i)}${row}`, day.hours > 0 ? day.hours : day.mark || null, { border: true, fill: rest ? C.rest : zebra, align: "center", fmt: "0.0#" });
    });
    put(`N${row}`, r.normal, { ...base, align: "right", fmt: "#,##0.00" });
    put(`O${row}`, r.ot25, { ...base, align: "right", fmt: "#,##0.00" });
    put(`P${row}`, r.ot35, { ...base, align: "right", fmt: "#,##0.00" });
    put(`Q${row}`, r.holiday, { ...base, align: "right", fmt: "#,##0.00" });
    put(`R${row}`, { formula: `N${row}+O${row}+P${row}+Q${row}`, result: r.total }, { ...base, align: "right", fmt: "#,##0.00", bold: true });
    put(`S${row}`, r.daysWorked, { ...base, align: "center" });
    put(`T${row}`, r.hourlyRate, { ...base, align: "right", fmt: "#,##0.00" });
    put(`U${row}`, { formula: `ROUND(T${row}*(N${row}+${OVERTIME_25}*O${row}+${OVERTIME_35}*P${row}+${REST_DAY_FACTOR}*Q${row}),2)`, result: r.amount }, { ...base, align: "right", fmt: "#,##0.00", bold: true });
    put(`V${row}`, r.workOrders.join(", "), { ...base, size: 8 });
  });
  if (d.rows.length === 0) {
    span(first, "B", LAST, "Sin asistencia registrada en la semana.", { color: C.subtle, align: "center", border: true });
  }

  // Totales
  const last = first + Math.max(d.rows.length, 1) - 1;
  const tot = last + 1;
  span(tot, "B", "M", "TOTALES", { bold: true, color: C.navy, fill: C.tint, align: "right", border: true });
  for (const c of ["N", "O", "P", "Q", "R", "U"]) {
    const sum = d.rows.reduce((s, r) => s + (c === "N" ? r.normal : c === "O" ? r.ot25 : c === "P" ? r.ot35 : c === "Q" ? r.holiday : c === "R" ? r.total : r.amount), 0);
    put(`${c}${tot}`, { formula: `SUM(${c}${first}:${c}${last})`, result: Math.round(sum * 100) / 100 }, { bold: true, color: C.navy, fill: C.tint, align: "right", fmt: "#,##0.00", border: true });
  }
  for (const c of ["S", "T", "V"]) put(`${c}${tot}`, null, { fill: C.tint, border: true });

  // Leyenda y firmas
  const note = tot + 2;
  span(note, "B", LAST, `HN: horas normales · H 25 % y H 35 %: horas extras (primeras 2 h al 25 %, siguientes al 35 %) · Dom./fer.: domingo o feriado (factor ${REST_DAY_FACTOR}). Importe = tarifa h × (HN + ${OVERTIME_25} × H25 + ${OVERTIME_35} × H35 + ${REST_DAY_FACTOR} × Dom./fer.). Marcas: F falta · DM descanso médico · V vacaciones · P permiso.`, { size: 8, color: C.subtle, wrap: true });
  ws.getRow(note).height = 26;
  span(note + 1, "B", LAST, `Fuente: partes diarios aprobados y registros manuales del ERP. Generado por ${d.generatedBy}.`, { size: 8, color: C.subtle });
  const sig = note + 5;
  for (const [from, to, label] of [
    ["C", "E", "Elaborado por (RR. HH.)"],
    ["H", "N", "Revisado por (Residente)"],
    ["Q", "U", "Aprobado por (Gerencia)"],
  ] as const) {
    ws.mergeCells(`${from}${sig}:${to}${sig}`);
    const c = ws.getCell(`${from}${sig}`);
    c.value = label;
    c.font = { name: FONT, size: 8, color: { argb: C.subtle } };
    c.alignment = { horizontal: "center" };
    c.border = { top: { style: "thin", color: { argb: argb(BRAND_HEX.text) } } };
  }

  const esc = (s: string) => s.replace(/&/g, "&&");
  ws.headerFooter.oddFooter = `&L&"Arial"&8${esc(d.company.legalName)} · Tareo ${year}-S${String(week).padStart(2, "0")}&R&"Arial"&8Página &P de &N`;
  ws.pageSetup = {
    paperSize: 9,
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printArea: `A1:${LAST}${sig}`,
    printTitlesRow: `${HEAD}:${HEAD}`,
    margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.5, header: 0.2, footer: 0.25 },
  };

  return Buffer.from(await wb.xlsx.writeBuffer());
}
