/**
 * Informe diario de campo en Word (.docx), formato SAT-CPP-IF (estilo Pacasmayo)
 * con la identidad de SAT INDUSTRIALES S.A.C. (Informe_Diario_<OT>_<FECHA>.docx).
 *
 *   Cabecera   logo · INFORME DIARIO DE CAMPO, n° de parte, OT, fecha y estado (en cada página)
 *   Banda      razón social y RUC
 *   1. Datos generales                proyecto, OT, cliente, lugar, TAG / equipo intervenido, tipo de
 *                                     mantenimiento, taller, fecha, turno, horario, clima, responsables
 *   2. Checklist y SSOMA              equipo trabajando, LOTO, herramientas, repuestos (Sí / No);
 *                                     charla de 5 minutos, ATS, PETAR, condiciones e incidentes
 *   3. Resumen de actividades         lista numerada
 *   4. Observaciones y hallazgos      hallazgos, interferencias, observación del revisor
 *   5. Mediciones y pruebas           parámetro, unidad, medido, referencia, error %
 *   6. Recursos y avance              avance por partida, personal (HN, 25 %, 35 %), equipos e
 *                                     instrumentos, materiales y repuestos (vale de salida)
 *   7. Panel de evidencias            2 columnas, marco corporativo, fecha/hora y pie de foto
 *   Firmas     Supervisor de Campo · Residente de Obra · Supervisión del Cliente
 *   Pie        razón social · RUC · Página X de Y
 *
 * Los partes antiguos (sin los campos del formato) salen con «—» y sus actividades
 * tomadas del resumen.
 *
 * Función pura: recibe el parte ya cargado (el mismo detalle de la pantalla) y
 * las fotos leídas de storage/evidencias.
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeightRule,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TabStopType,
  TextRun,
  VerticalAlign,
  WidthType,
  type IBorderOptions,
  type ParagraphChild,
} from "docx";
import { BRAND_HEX, COMPANY_NAME, COMPANY_TAGLINE } from "@/lib/brand";
import { DAILY_LOG_CHECK_LABEL, MAINTENANCE_TYPE_LABEL, WORKSHOP_LABEL } from "@/lib/labels";
import { DAILY_LOG_CHECKS } from "@/lib/operations/daily-log-fields";
import type { DailyLogDetail } from "@/server/operations/daily-log.queries";

export interface DailyReportPhoto {
  caption: string;
  data: Uint8Array;
  type: "jpg" | "png";
  width: number;
  height: number;
  /** Fecha y hora de registro de la foto (ISO) */
  takenAt?: string | null;
}

export interface DailyReportData {
  company: { legalName: string; ruc: string; address?: string | null; phone?: string | null; email?: string | null; website?: string | null };
  logo: { data: Uint8Array; type: "png" | "jpg"; width: number; height: number } | null;
  log: Omit<DailyLogDetail, "can">;
  photos: DailyReportPhoto[];
  /** Fotos registradas cuyo archivo ya no está en el servidor */
  missingPhotos: number;
}

export const DAILY_REPORT_STATUS: Record<string, string> = {
  BORRADOR: "BORRADOR",
  ENVIADO: "ENVIADO · PENDIENTE DE APROBACIÓN",
  OBSERVADO: "OBSERVADO",
  APROBADO: "APROBADO",
};

/** Informe_Diario_OT-26-0001_2026-11-06.docx (turno noche: …_Noche.docx) */
export function dailyReportFileName(log: { date: string; shift?: string; workOrder: { number: string } }, ext: "docx" | "pdf") {
  const safe = (s: string) => s.replace(/[^\w.-]+/g, "-");
  return `Informe_Diario_${safe(log.workOrder.number)}_${log.date}${log.shift === "NOCHE" ? "_Noche" : ""}.${ext}`;
}

// --- Formato -------------------------------------------------------------------

const FONT = "Arial";
const SYMBOL_FONT = "Segoe UI Symbol";
const PAGE = { width: 11906, height: 16838, margin: 900 }; // A4, márgenes ~1,6 cm
const CONTENT = PAGE.width - 2 * PAGE.margin; // 10106 twips
const SIZE = { base: 18, small: 15, table: 15, h1: 26, h2: 19, title: 30 };
const GREEN = "047857";
const AMBER = "B45309";
const RED = "B91C1C";

const n2 = new Intl.NumberFormat("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = new Intl.NumberFormat("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const dateLong = new Intl.DateTimeFormat("es-PE", { weekday: "long", day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" });
const dateTime = new Intl.DateTimeFormat("es-PE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Lima" });
export const reportDate = (iso: string) => dateLong.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
export const reportDateTime = (iso: string | null | undefined) => (iso ? dateTime.format(new Date(iso)) : "—");

/** Jornada del turno: "Diurna · 10:00 h" (cruza la medianoche en el turno noche). */
export function workdayLabel(shift: string, start: string | null, end: string | null) {
  const kind = shift === "NOCHE" ? "Nocturna" : "Diurna";
  if (!start || !end) return kind;
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  let span = mins(end) - mins(start);
  if (span <= 0) span += 24 * 60;
  return `${kind} · ${String(Math.floor(span / 60)).padStart(2, "0")}:${String(span % 60).padStart(2, "0")} h`;
}

const line = (color: string = BRAND_HEX.border, size = 4): IBorderOptions => ({ style: BorderStyle.SINGLE, size, color });
const NONE: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const fill = (hex: string) => ({ type: ShadingType.CLEAR, color: "auto", fill: hex });
const GRID = { top: line(), bottom: line(), left: line(), right: line(), insideHorizontal: line(), insideVertical: line() };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
const MARGINS = { top: 40, bottom: 40, left: 80, right: 80 };
type Align = (typeof AlignmentType)[keyof typeof AlignmentType];

interface RunStyle {
  bold?: boolean;
  italics?: boolean;
  color?: string;
  size?: number;
  allCaps?: boolean;
  font?: string;
}
const run = (text: string, s: RunStyle = {}) =>
  new TextRun({ text, font: s.font ?? FONT, size: s.size ?? SIZE.base, bold: s.bold, italics: s.italics, color: s.color, allCaps: s.allCaps });

function para(children: ParagraphChild[] | string, opts: { align?: Align; after?: number; before?: number; keepNext?: boolean; style?: RunStyle } = {}) {
  return new Paragraph({
    children: typeof children === "string" ? [run(children, opts.style)] : children,
    alignment: opts.align,
    spacing: { after: opts.after ?? 0, before: opts.before ?? 0 },
    keepNext: opts.keepNext,
  });
}

/** Texto libre: una línea por párrafo (sin "\n" dentro de un run). */
function lines(text: string | null | undefined, style: RunStyle = {}, empty = "—"): Paragraph[] {
  const rows = (text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return rows.length ? rows.map((l) => para(l, { style: { size: SIZE.table, ...style }, after: 20 })) : [para(empty, { style: { size: SIZE.table, color: BRAND_HEX.subtle, italics: true } })];
}

function cell(children: Paragraph[] | string, opts: { width?: number; span?: number; shade?: string; align?: Align; style?: RunStyle } = {}) {
  return new TableCell({
    children: typeof children === "string" ? [para(children, { align: opts.align, style: { size: SIZE.table, ...opts.style } })] : children,
    width: opts.width ? { size: opts.width, type: WidthType.DXA } : undefined,
    columnSpan: opts.span,
    shading: opts.shade ? fill(opts.shade) : undefined,
    verticalAlign: VerticalAlign.CENTER,
    margins: MARGINS,
  });
}

function heading(n: number, text: string) {
  return new Paragraph({
    children: [run(`${n}. ${text}`, { bold: true, color: BRAND_HEX.navy, size: SIZE.h2, allCaps: true })],
    border: { bottom: line(BRAND_HEX.cyan, 8) },
    spacing: { before: 240, after: 100 },
    keepNext: true,
  });
}

function subheading(text: string) {
  return new Paragraph({ children: [run(text, { bold: true, color: BRAND_HEX.navyDeep, size: SIZE.base })], spacing: { before: 140, after: 60 }, keepNext: true });
}

function note(text: string, color: string = BRAND_HEX.subtle) {
  return para(text, { before: 40, style: { size: SIZE.small, italics: true, color } });
}

const labelCell = (t: string, width: number) => cell(t, { width, shade: BRAND_HEX.zebra, style: { bold: true, color: BRAND_HEX.navy } });

/** Pares etiqueta / valor en 4 columnas; una fila de 2 elementos ocupa todo el ancho. */
function keyValue(rows: ([string, string] | [string, string, string, string])[], labelWidth = 1700) {
  const half = CONTENT / 2;
  const w = [labelWidth, half - labelWidth, labelWidth, half - labelWidth];
  return new Table({
    width: { size: CONTENT, type: WidthType.DXA },
    columnWidths: w,
    layout: TableLayoutType.FIXED,
    borders: GRID,
    rows: rows.map(
      (p) =>
        new TableRow({
          cantSplit: true,
          children:
            p.length === 2
              ? [labelCell(p[0], w[0]!), cell(p[1] || "—", { width: CONTENT - w[0]!, span: 3 })]
              : [labelCell(p[0], w[0]!), cell(p[1] || "—", { width: w[1] }), labelCell(p[2], w[2]!), cell(p[3] || "—", { width: w[3] })],
        }),
    ),
  });
}

/** Tabla de dos columnas: etiqueta y texto libre (o párrafos). */
function labelled(rows: [string, Paragraph[]][], labelWidth = 2600) {
  return new Table({
    width: { size: CONTENT, type: WidthType.DXA },
    columnWidths: [labelWidth, CONTENT - labelWidth],
    layout: TableLayoutType.FIXED,
    borders: GRID,
    rows: rows.map(([k, v]) => new TableRow({ cantSplit: true, children: [labelCell(k, labelWidth), cell(v, { width: CONTENT - labelWidth })] })),
  });
}

interface Col {
  head: string;
  width: number;
  align?: Align;
}

/** Tabla con cabecera azul marino; `total` agrega una fila resaltada al final. */
function grid(cols: Col[], rows: string[][], opts: { total?: string[]; empty?: string } = {}) {
  const width = cols.reduce((s, c) => s + c.width, 0);
  const body: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: cols.map((c) => cell(c.head, { width: c.width, shade: BRAND_HEX.navy, align: c.align, style: { bold: true, color: "FFFFFF" } })),
    }),
  ];
  if (rows.length === 0) {
    body.push(new TableRow({ children: [cell(opts.empty ?? "Sin registros.", { span: cols.length, style: { italics: true, color: BRAND_HEX.subtle } })] }));
  }
  rows.forEach((r, i) =>
    body.push(
      new TableRow({
        cantSplit: true,
        children: r.map((v, k) => cell(v, { width: cols[k]!.width, align: cols[k]!.align, shade: i % 2 ? BRAND_HEX.zebra : undefined })),
      }),
    ),
  );
  if (opts.total && rows.length) {
    body.push(
      new TableRow({
        cantSplit: true,
        children: opts.total.map((v, k) => cell(v, { width: cols[k]!.width, align: cols[k]!.align, shade: BRAND_HEX.zebra, style: { bold: true, color: BRAND_HEX.navy } })),
      }),
    );
  }
  return new Table({ width: { size: width, type: WidthType.DXA }, columnWidths: cols.map((c) => c.width), layout: TableLayoutType.FIXED, borders: GRID, rows: body });
}

const R = AlignmentType.RIGHT;
const C = AlignmentType.CENTER;

// --- Bloques ---------------------------------------------------------------------

function header(d: DailyReportData) {
  const { logo, log } = d;
  const logoWidth = 140;
  const left = logo
    ? [
        new Paragraph({
          children: [
            new ImageRun({
              type: logo.type,
              data: logo.data,
              transformation: { width: logoWidth, height: Math.round((logoWidth * logo.height) / logo.width) },
              altText: { name: "Logo", title: COMPANY_NAME, description: `${COMPANY_NAME} — ${COMPANY_TAGLINE}` },
            }),
          ],
        }),
      ]
    : [para(COMPANY_NAME, { style: { bold: true, color: BRAND_HEX.navy, size: SIZE.h2 } }), para(COMPANY_TAGLINE, { style: { size: SIZE.small, color: BRAND_HEX.subtle } })];
  const approved = log.status === "APROBADO";
  const right = [
    para("INFORME DIARIO DE CAMPO", { align: R, style: { bold: true, size: SIZE.h1, color: BRAND_HEX.navy } }),
    para([run(`Parte ${log.number ?? "sin número"}`, { bold: true, color: BRAND_HEX.navyDeep, size: SIZE.small }), run(`  ·  ${log.workOrder.number}`, { bold: true, color: BRAND_HEX.blue, size: SIZE.small })], { align: R }),
    para(`${reportDate(log.date)} · Turno ${log.shift === "DIA" ? "día" : "noche"}`, { align: R, style: { size: SIZE.small, color: BRAND_HEX.subtle } }),
    para(DAILY_REPORT_STATUS[log.status] ?? log.status, { align: R, style: { bold: true, size: SIZE.small, color: approved ? GREEN : AMBER } }),
  ];
  return new Header({
    children: [
      new Table({
        width: { size: CONTENT, type: WidthType.DXA },
        columnWidths: [4042, CONTENT - 4042],
        layout: TableLayoutType.FIXED,
        borders: { ...NO_BORDERS, bottom: line(BRAND_HEX.navy, 18) },
        rows: [
          new TableRow({
            children: [
              new TableCell({ children: left, width: { size: 4042, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, margins: { bottom: 80 } }),
              new TableCell({ children: right, width: { size: CONTENT - 4042, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, margins: { bottom: 80 } }),
            ],
          }),
        ],
      }),
      para("", { after: 100 }),
    ],
  });
}

function footer(d: DailyReportData) {
  return new Footer({
    children: [
      new Paragraph({
        border: { top: line(BRAND_HEX.cyan, 8) },
        spacing: { before: 60 },
        tabStops: [{ type: TabStopType.RIGHT, position: CONTENT }],
        children: [
          run(d.company.legalName || COMPANY_NAME, { bold: true, color: BRAND_HEX.navy, size: SIZE.small }),
          run(`  ·  RUC ${d.company.ruc}  ·  ${d.log.workOrder.number}  ·  ${d.log.number ?? ""}`, { color: BRAND_HEX.subtle, size: SIZE.small }),
          new TextRun({ children: ["\tPágina ", PageNumber.CURRENT, " de ", PageNumber.TOTAL_PAGES], font: FONT, size: SIZE.small, color: BRAND_HEX.subtle }),
        ],
      }),
    ],
  });
}

/** Banda institucional: razón social y RUC sobre fondo azul marino. */
function institutionalBand(d: DailyReportData) {
  const { company } = d;
  return new Table({
    width: { size: CONTENT, type: WidthType.DXA },
    columnWidths: [CONTENT],
    layout: TableLayoutType.FIXED,
    borders: NO_BORDERS,
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: CONTENT, type: WidthType.DXA },
            shading: fill(BRAND_HEX.navy),
            margins: { top: 60, bottom: 60, left: 120, right: 120 },
            children: [
              new Paragraph({
                tabStops: [{ type: TabStopType.RIGHT, position: CONTENT - 240 }],
                children: [
                  run(company.legalName || COMPANY_NAME, { bold: true, color: "FFFFFF", size: SIZE.base }),
                  run(`   RUC ${company.ruc}`, { color: "FFFFFF", size: SIZE.small }),
                  run(`\t${[company.address, company.phone].filter(Boolean).join(" · ")}`, { color: "D9E8F5", size: SIZE.small }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

/** 1. Datos generales del informe de campo (OT, TAG, tipo de mantenimiento, taller, fecha, turno…). */
function generalData(d: DailyReportData) {
  const { log } = d;
  const wo = log.workOrder;
  const responsible = [wo.supervisor ? `Supervisor: ${wo.supervisor}` : `Registró: ${log.reportedBy.name}`, wo.resident ? `Residente: ${wo.resident}` : null].filter(Boolean).join(" · ");
  return keyValue([
    ["Proyecto", wo.project],
    ["Orden de trabajo", `${wo.number}${wo.quote ? ` (cotización ${wo.quote})` : ""}`, "N° de parte", `${log.number ?? "Sin número"} · ${DAILY_REPORT_STATUS[log.status] ?? log.status}`],
    ["Cliente", `${wo.client ?? "—"}${wo.clientRuc ? ` · RUC ${wo.clientRuc}` : ""}`, "Lugar / planta", wo.location ?? "—"],
    ["TAG / equipo", log.equipmentTag ?? "—", "Tipo de mantenimiento", log.maintenanceType ? (MAINTENANCE_TYPE_LABEL[log.maintenanceType] ?? log.maintenanceType) : "—"],
    ["Taller", log.workshop ? (WORKSHOP_LABEL[log.workshop] ?? log.workshop) : "—", "Fecha del parte", reportDate(log.date)],
    ["Turno / horario", `${log.shift === "DIA" ? "Día" : "Noche"}${log.shiftStart && log.shiftEnd ? ` · ${log.shiftStart} a ${log.shiftEnd}` : ""}`, "Jornada laboral", workdayLabel(log.shift, log.shiftStart, log.shiftEnd)],
    ["Clima", log.weather ?? "No registrado", "Personal en obra", `${log.totals.workers} ${log.totals.workers === 1 ? "persona" : "personas"} · ${n2.format(log.totals.manHours)} HH`],
    ["Responsable", responsible],
  ]);
}

/** Casillas ☒ Sí / ☐ No de una pregunta del checklist (null = sin responder). */
function yesNoBoxes(value: boolean | null) {
  const children: ParagraphChild[] = [];
  ([true, false] as const).forEach((v, i) => {
    const on = value === v;
    if (i) children.push(run("     ", { size: SIZE.table }));
    children.push(run(on ? "☒ " : "☐ ", { font: SYMBOL_FONT, size: SIZE.base, color: on ? (v ? GREEN : RED) : BRAND_HEX.subtle }));
    children.push(run(v ? "Sí" : "No", { size: SIZE.table, bold: on, color: on ? (v ? GREEN : RED) : BRAND_HEX.subtle }));
  });
  if (value == null) children.push(run("     (sin responder)", { size: SIZE.small, italics: true, color: AMBER }));
  return [new Paragraph({ children })];
}

/** Casillas ☒ / ☐ de una verificación SSOMA. */
function checkBoxes(value: string | null) {
  const opts: [string, string][] = [
    ["CUMPLE", "Cumple"],
    ["NO_CUMPLE", "No cumple"],
    ["NO_APLICA", "No aplica"],
  ];
  const children: ParagraphChild[] = [];
  opts.forEach(([key, label], i) => {
    const on = value === key;
    if (i) children.push(run("     ", { size: SIZE.table }));
    children.push(run(on ? "☒ " : "☐ ", { font: SYMBOL_FONT, size: SIZE.base, color: on ? (key === "NO_CUMPLE" ? RED : BRAND_HEX.navy) : BRAND_HEX.subtle }));
    children.push(run(label, { size: SIZE.table, bold: on, color: on ? (key === "NO_CUMPLE" ? RED : BRAND_HEX.text) : BRAND_HEX.subtle }));
  });
  if (!value) children.push(run("     (sin verificar en el parte)", { size: SIZE.small, italics: true, color: AMBER }));
  return [new Paragraph({ children })];
}

/** Panel fotográfico: 2 columnas; cada foto en un marco azul con banda de número y fecha/hora y su pie. */
function photoPanel(photos: DailyReportPhoto[], log: DailyReportData["log"]) {
  const gap = 200;
  const colW = (CONTENT - gap) / 2; // 4953 twips
  const maxW = 310; // px (≈ 8,2 cm)
  const maxH = 232;
  const frame = line(BRAND_HEX.navy, 12);
  const blank = (width: number) => new TableCell({ children: [para("")], width: { size: width, type: WidthType.DXA }, borders: { top: NONE, bottom: NONE, left: NONE, right: NONE } });
  const frameCell = (p: DailyReportPhoto | undefined, index: number) => {
    if (!p) return blank(colW);
    const scale = Math.min(maxW / p.width, maxH / p.height, 1.5);
    return new TableCell({
      width: { size: colW, type: WidthType.DXA },
      borders: { top: frame, bottom: frame, left: frame, right: frame },
      margins: { top: 0, bottom: 80, left: 0, right: 0 },
      children: [
        new Paragraph({
          // Banda del marco: la sombra cubre todo el ancho (sin sangría); el texto se separa con espacios
          shading: fill(BRAND_HEX.navy),
          tabStops: [{ type: TabStopType.RIGHT, position: colW - 120 }],
          spacing: { before: 0, after: 80 },
          children: [
            run(`  FOTO N° ${String(index + 1).padStart(2, "0")}`, { bold: true, color: "FFFFFF", size: SIZE.small }),
            run(`\t${p.takenAt ? `Registrada ${reportDateTime(p.takenAt)}` : log.date}`, { color: "FFFFFF", size: SIZE.small }),
          ],
        }),
        new Paragraph({
          alignment: C,
          children: [
            new ImageRun({
              type: p.type,
              data: p.data,
              transformation: { width: Math.round(p.width * scale), height: Math.round(p.height * scale) },
              altText: { name: `Foto ${index + 1}`, title: `Foto ${index + 1}`, description: p.caption },
            }),
          ],
        }),
        new Paragraph({
          border: { top: line(BRAND_HEX.cyan, 8) },
          spacing: { before: 80, after: 20 },
          indent: { left: 100, right: 100 },
          children: [run(`Foto ${index + 1}. `, { bold: true, size: SIZE.table, color: BRAND_HEX.navy }), run(p.caption, { size: SIZE.table })],
        }),
        new Paragraph({
          indent: { left: 100, right: 100 },
          children: [run(`${log.workOrder.number} · Parte ${log.number ?? "s/n"} · ${log.date}`, { size: SIZE.small, color: BRAND_HEX.subtle })],
        }),
      ],
    });
  };
  const rows: TableRow[] = [];
  for (let i = 0; i < photos.length; i += 2) {
    // Separación vertical entre filas de marcos
    if (i) rows.push(new TableRow({ height: { value: 160, rule: HeightRule.EXACT }, children: [blank(colW), blank(gap), blank(colW)] }));
    rows.push(new TableRow({ cantSplit: true, children: [frameCell(photos[i], i), blank(gap), frameCell(photos[i + 1], i + 1)] }));
  }
  return new Table({ width: { size: CONTENT, type: WidthType.DXA }, columnWidths: [colW, gap, colW], layout: TableLayoutType.FIXED, borders: NO_BORDERS, rows });
}

function signatures(d: DailyReportData) {
  const { log } = d;
  const wo = log.workOrder;
  const w = [3369, 3368, 3369];
  const block = (width: number, role: string, name: string | null, org: string, detail: string | null) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      margins: { top: 60, bottom: 60, left: 160, right: 160 },
      children: [
        para("", { after: 900 }),
        new Paragraph({ border: { top: line(BRAND_HEX.text, 6) }, alignment: C, spacing: { before: 40 }, children: [run(role, { bold: true, size: SIZE.table, color: BRAND_HEX.navy, allCaps: true })] }),
        para(name ? name : "Nombre: ______________________", { align: C, style: { size: SIZE.table, bold: !!name } }),
        para(org, { align: C, style: { size: SIZE.small, color: BRAND_HEX.subtle } }),
        para(detail ?? "Firma y sello · Fecha: ____/____/______", { align: C, style: { size: SIZE.small, color: BRAND_HEX.subtle } }),
      ],
    });
  const company = d.company.legalName || COMPANY_NAME;
  return new Table({
    width: { size: CONTENT, type: WidthType.DXA },
    columnWidths: w,
    layout: TableLayoutType.FIXED,
    borders: NO_BORDERS,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          block(w[0]!, "Supervisor de Campo", wo.supervisor ?? log.reportedBy.name, company, log.submittedAt ? `Firma y sello · Enviado ${reportDateTime(log.submittedAt)}` : null),
          block(w[1]!, "Residente de Obra", log.approvedBy?.name ?? wo.resident, company, log.approvedAt ? `Firma y sello · Aprobado ${reportDateTime(log.approvedAt)}` : null),
          block(w[2]!, "Supervisión del Cliente", wo.clientContact, wo.client ?? "Cliente", null),
        ],
      }),
    ],
  });
}

// --- Documento ------------------------------------------------------------------

export async function buildDailyReportDocx(d: DailyReportData): Promise<Buffer> {
  const { log } = d;
  const wo = log.workOrder;
  let n = 0;
  const body: (Paragraph | Table)[] = [];

  body.push(institutionalBand(d));

  // 1. Datos generales
  body.push(heading(++n, "Datos generales"));
  body.push(generalData(d));

  // 2. Checklist y SSOMA
  body.push(heading(++n, "Checklist y control SSOMA"));
  body.push(
    labelled([
      ...DAILY_LOG_CHECKS.map((k) => [DAILY_LOG_CHECK_LABEL[k], yesNoBoxes(log.checks[k])] as [string, Paragraph[]]),
      [
        "Charla de 5 minutos",
        log.talkTopic
          ? [para([run(log.talkTopic, { size: SIZE.table, bold: true }), run(log.talkAttendees != null ? `  ·  ${log.talkAttendees} asistentes` : "", { size: SIZE.table, color: BRAND_HEX.subtle })])]
          : lines(null, {}, "No registrada."),
      ],
      ["ATS · Análisis de Trabajo Seguro", checkBoxes(log.atsCheck)],
      ["PETAR · Permiso de Trabajo de Alto Riesgo", checkBoxes(log.petarCheck)],
      ["Condiciones de seguridad", lines(log.safetyNotes, {}, "Sin observaciones.")],
      ["Ocurrencias e incidentes", lines(log.incidents, {}, "Sin incidentes ni accidentes reportados.")],
    ]),
  );

  // 3. Resumen de actividades (lista numerada)
  body.push(heading(++n, "Resumen de actividades"));
  const auto = log.progress.map((p) => `${p.code} ${p.description}: ${qty.format(p.executedQty)} ${p.unit} en el día (acumulado ${qty.format(p.cumulativeQty)} de ${qty.format(p.plannedQty)} ${p.unit}).`);
  const activities = log.activities.length ? log.activities : auto;
  if (activities.length) {
    activities.forEach((a, i) =>
      body.push(
        new Paragraph({
          indent: { left: 360, hanging: 360 },
          spacing: { after: 40 },
          children: [run(`${i + 1}.\u00A0`, { bold: true, color: BRAND_HEX.navy, size: SIZE.table }), run(a.replace(/\s*\r?\n\s*/g, " "), { size: SIZE.table })],
        }),
      ),
    );
    if (!log.activities.length) body.push(note("Actividades tomadas del avance registrado por partida."));
  } else {
    body.push(para("Sin actividades registradas.", { style: { size: SIZE.table, italics: true, color: BRAND_HEX.subtle } }));
  }

  // 4. Observaciones y hallazgos
  body.push(heading(++n, "Observaciones y hallazgos"));
  const findings = log.findings ?? log.notes;
  body.push(
    labelled([
      ["Hallazgos y observaciones", lines(findings, {}, "Sin observaciones.")],
      ["Interferencias y restricciones", lines(log.interferences, {}, "Sin interferencias reportadas.")],
      ...(log.findings && log.notes ? ([["Notas del turno", lines(log.notes)]] as [string, Paragraph[]][]) : []),
      ...(log.reviewNote ? ([["Observación del revisor", lines(`${log.reviewNote}${log.reviewedBy ? `\n${log.reviewedBy} · ${reportDateTime(log.reviewedAt)}` : ""}`)]] as [string, Paragraph[]][]) : []),
    ]),
  );

  // 5. Mediciones y pruebas
  body.push(heading(++n, "Mediciones y pruebas"));
  body.push(
    grid(
      [
        { head: "N°", width: 500, align: C },
        { head: "Ítem / parámetro", width: 3906 },
        { head: "Unidad", width: 900, align: C },
        { head: "Medido", width: 1500, align: R },
        { head: "Referencia", width: 1500, align: R },
        { head: "Error %", width: 1800, align: R },
      ],
      log.measurements.map((m, i) => [String(i + 1), m.item, m.unit || "—", m.value, m.reference ?? "—", m.error == null ? "—" : `${m.error > 0 ? "+" : ""}${n2.format(m.error)} %`]),
      { empty: "No se registraron mediciones." },
    ),
  );
  if (log.measurements.some((m) => m.error != null)) body.push(note("Error % = (medido − referencia) / referencia × 100."));

  // 6. Recursos y avance
  body.push(heading(++n, "Recursos y avance"));
  body.push(subheading(`${n}.1 Avance físico por partida`));
  body.push(
    grid(
      [
        { head: "Código", width: 950 },
        { head: "Descripción de la partida", width: 3456 },
        { head: "Und", width: 600, align: C },
        { head: "Metrado del día", width: 1050, align: R },
        { head: "Acumulado anterior", width: 1050, align: R },
        { head: "Acumulado actual", width: 1050, align: R },
        { head: "Metrado contratado", width: 1100, align: R },
        { head: "% avance", width: 850, align: R },
      ],
      log.progress.map((p) => [
        p.code,
        p.description + (p.notes ? ` — ${p.notes}` : ""),
        p.unit,
        qty.format(p.executedQty),
        qty.format(p.previousQty),
        qty.format(p.cumulativeQty),
        qty.format(p.plannedQty),
        p.plannedQty > 0 ? `${n2.format((p.cumulativeQty / p.plannedQty) * 100)} %` : "—",
      ]),
      { empty: "Sin avance físico registrado en el turno." },
    ),
  );
  body.push(
    note(
      log.status === "APROBADO"
        ? "Acumulado anterior: partes aprobados de fechas previas. Acumulado actual = anterior + metrado del día."
        : "Acumulado anterior: partes aprobados de fechas previas. El metrado del día se suma al acumulado oficial y a la Curva S cuando el parte es aprobado.",
    ),
  );

  body.push(subheading(`${n}.2 Personal`));
  const sum = (f: (l: (typeof log.labor)[number]) => number) => log.labor.reduce((s, l) => s + f(l), 0);
  body.push(
    grid(
      [
        { head: "Colaborador", width: 2556 },
        { head: "DNI", width: 950, align: C },
        { head: "Cargo / especialidad", width: 2100 },
        { head: "Partida", width: 900, align: C },
        { head: "HN", width: 800, align: R },
        { head: "H 25 %", width: 800, align: R },
        { head: "H 35 %", width: 800, align: R },
        { head: "Total HH", width: 1200, align: R },
      ],
      log.labor.map((l) => [
        l.worker || (l.headcount > 1 ? `Cuadrilla de ${l.headcount}` : "—"),
        l.dni ?? "—",
        l.position,
        l.wbs ?? "—",
        n2.format(l.normalHours * l.headcount),
        n2.format(l.overtime25Hours * l.headcount),
        n2.format(l.overtime35Hours * l.headcount),
        n2.format(l.manHours),
      ]),
      {
        empty: "Sin personal registrado.",
        total: [
          `TOTAL · ${log.totals.workers} ${log.totals.workers === 1 ? "persona" : "personas"}`,
          "",
          "",
          "",
          n2.format(sum((l) => l.normalHours * l.headcount)),
          n2.format(sum((l) => l.overtime25Hours * l.headcount)),
          n2.format(sum((l) => l.overtime35Hours * l.headcount)),
          n2.format(log.totals.manHours),
        ],
      },
    ),
  );

  body.push(subheading(`${n}.3 Equipos e instrumentos`));
  body.push(
    grid(
      [
        { head: "Equipo / instrumento", width: 4906 },
        { head: "Partida", width: 1200, align: C },
        { head: "Operación efectiva (h)", width: 1400, align: R },
        { head: "Espera / standby (h)", width: 1300, align: R },
        { head: "Total (h)", width: 1300, align: R },
      ],
      log.equipment.map((e) => [`${e.name}${e.detail ? ` (${e.detail})` : ""}`, e.wbs ?? "—", n2.format(e.operatingHours), n2.format(e.standbyHours), n2.format(e.operatingHours + e.standbyHours)]),
      {
        empty: "Sin equipos ni instrumentos en el turno.",
        total: [
          "TOTAL",
          "",
          n2.format(log.equipment.reduce((s, e) => s + e.operatingHours, 0)),
          n2.format(log.equipment.reduce((s, e) => s + e.standbyHours, 0)),
          n2.format(log.equipment.reduce((s, e) => s + e.operatingHours + e.standbyHours, 0)),
        ],
      },
    ),
  );

  body.push(subheading(`${n}.4 Materiales y repuestos`));
  body.push(
    grid(
      [
        { head: "Material / repuesto", width: 4806 },
        { head: "Partida", width: 1100, align: C },
        { head: "Cantidad", width: 1300, align: R },
        { head: "Und", width: 800, align: C },
        { head: "Vale de salida", width: 2100, align: C },
      ],
      log.materials.map((m) => [m.name, m.wbs ?? "—", qty.format(m.quantity), m.unit, m.documentRef ?? "—"]),
      { empty: "Sin consumo de materiales." },
    ),
  );
  if (log.materials.length) body.push(note("Consumo declarado sobre el material despachado a la OT con vale de salida. La salida de almacén (kardex) se registró en el vale; el parte no genera una segunda salida."));

  // 7. Evidencias
  body.push(heading(++n, "Panel de evidencias fotográficas"));
  if (d.photos.length) body.push(photoPanel(d.photos, log));
  else body.push(para("El parte no tiene fotos registradas.", { style: { italics: true, color: BRAND_HEX.subtle } }));
  if (d.missingPhotos > 0) body.push(note(`${d.missingPhotos} foto(s) registrada(s) no se encontraron o no se pudieron incluir en el documento.`, AMBER));

  // Firmas
  body.push(new Paragraph({ children: [run("CONFORMIDAD", { bold: true, color: BRAND_HEX.navy, size: SIZE.h2, allCaps: true })], border: { bottom: line(BRAND_HEX.cyan, 8) }, spacing: { before: 360, after: 100 }, keepNext: true }));
  body.push(signatures(d));

  const doc = new Document({
    creator: d.company.legalName || COMPANY_NAME,
    title: `Informe Diario de Campo ${log.number ?? ""} ${wo.number}`,
    subject: wo.project,
    description: `Parte diario del ${log.date} (${log.shift === "DIA" ? "turno día" : "turno noche"})`,
    styles: { default: { document: { run: { font: FONT, size: SIZE.base, color: BRAND_HEX.text } } } },
    sections: [
      {
        properties: { page: { size: { width: PAGE.width, height: PAGE.height }, margin: { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin, header: 400, footer: 400 } } },
        headers: { default: header(d) },
        footers: { default: footer(d) },
        children: body,
      },
    ],
  });
  return Packer.toBuffer(doc);
}
