/**
 * PETS / instructivos / protocolos de la Biblioteca técnica en Word (.docx), con
 * la identidad de SAT INDUSTRIALES S.A.C.
 *
 *   buildProcedureDocx(p)   un procedimiento: control de documento, 1–10 y firmas
 *   buildLibraryDocx(list)  biblioteca compilada: portada, índice, instrucciones
 *                           estándar por actividad del APU y todos los procedimientos
 *
 * Funciones puras (el logo llega leído desde el servidor).
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  ImageRun,
  LevelFormat,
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
import { ACTIVITY_GUIDES, type ActivityGuide, type Procedure } from "@/lib/library/procedures";

export interface ProcedureDocxOptions {
  company: { legalName: string; ruc: string };
  logo: { data: Uint8Array; type: "png" | "jpg"; width: number; height: number } | null;
  /** Fecha de emisión (YYYY-MM-DD) */
  issued: string;
}

export const PROCEDURE_TYPE_TITLE: Record<Procedure["docType"], string> = {
  PETS: "Procedimiento escrito de trabajo seguro",
  INSTRUCTIVO: "Instructivo de trabajo",
  PROTOCOLO: "Protocolo de pruebas",
};

export const procedureFileName = (p: Pick<Procedure, "code" | "title">) => `${p.code} ${p.title.replace(/[\\/:*?"<>|]/g, "-").slice(0, 80)}.docx`;
export const LIBRARY_FILE_NAME = "Biblioteca Tecnica SAT - PETS e instructivos.docx";

// --- Formato -------------------------------------------------------------------

export const FONT = "Arial";
export const PAGE = { width: 11906, height: 16838, margin: 1000 }; // A4
export const CONTENT = PAGE.width - 2 * PAGE.margin; // 9906 twips
export const SIZE = { base: 19, small: 15, table: 16, h1: 28, h2: 20, h3: 18 };
const BULLETS = "bullets";
const STEPS = "steps";

const line = (color: string = BRAND_HEX.border, size = 4): IBorderOptions => ({ style: BorderStyle.SINGLE, size, color });
const NONE: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const fill = (hex: string) => ({ type: ShadingType.CLEAR, color: "auto", fill: hex });
const GRID = { top: line(), bottom: line(), left: line(), right: line(), insideHorizontal: line(), insideVertical: line() };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
const MARGINS = { top: 50, bottom: 50, left: 90, right: 90 };
export type Align = (typeof AlignmentType)[keyof typeof AlignmentType];

export interface RunStyle {
  bold?: boolean;
  italics?: boolean;
  color?: string;
  size?: number;
  allCaps?: boolean;
}
export const run = (text: string, s: RunStyle = {}) => new TextRun({ text, font: FONT, size: s.size ?? SIZE.base, bold: s.bold, italics: s.italics, color: s.color, allCaps: s.allCaps });

export function para(children: ParagraphChild[] | string, opts: { align?: Align; after?: number; before?: number; keepNext?: boolean; style?: RunStyle } = {}) {
  return new Paragraph({
    children: typeof children === "string" ? [run(children, opts.style)] : children,
    alignment: opts.align,
    spacing: { after: opts.after ?? 60, before: opts.before ?? 0 },
    keepNext: opts.keepNext,
  });
}

export const date = (iso: string) => new Intl.DateTimeFormat("es-PE", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

export function cell(children: Paragraph[] | string, opts: { width?: number; span?: number; shade?: string; align?: Align; style?: RunStyle } = {}) {
  return new TableCell({
    children: typeof children === "string" ? [para(children, { align: opts.align, after: 0, style: { size: SIZE.table, ...opts.style } })] : children,
    width: opts.width ? { size: opts.width, type: WidthType.DXA } : undefined,
    columnSpan: opts.span,
    shading: opts.shade ? fill(opts.shade) : undefined,
    verticalAlign: VerticalAlign.CENTER,
    margins: MARGINS,
  });
}

export function heading(text: string, level: 1 | 2 = 1) {
  return level === 1
    ? new Paragraph({
        children: [run(text, { bold: true, color: BRAND_HEX.navy, size: SIZE.h2, allCaps: true })],
        border: { bottom: line(BRAND_HEX.cyan, 8) },
        spacing: { before: 240, after: 100 },
        keepNext: true,
      })
    : new Paragraph({ children: [run(text, { bold: true, color: BRAND_HEX.blue, size: SIZE.h3 })], spacing: { before: 140, after: 60 }, keepNext: true });
}

export const bullet = (text: string) => new Paragraph({ children: [run(text)], numbering: { reference: BULLETS, level: 0 }, spacing: { after: 40 } });

/** Pasos numerados: cada bloque reinicia su numeración (instance). */
const step = (text: string, instance: number) => new Paragraph({ children: [run(text)], numbering: { reference: STEPS, level: 0, instance }, spacing: { after: 50 } });

export interface Col {
  head: string;
  width: number;
  align?: Align;
}

export function grid(cols: Col[], rows: string[][]) {
  const width = cols.reduce((s, c) => s + c.width, 0);
  return new Table({
    width: { size: width, type: WidthType.DXA },
    columnWidths: cols.map((c) => c.width),
    layout: TableLayoutType.FIXED,
    borders: GRID,
    rows: [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: cols.map((c) => cell(c.head, { width: c.width, shade: BRAND_HEX.navy, align: c.align, style: { bold: true, color: "FFFFFF" } })),
      }),
      ...rows.map(
        (r, i) =>
          new TableRow({
            cantSplit: true,
            children: r.map((v, k) => cell(v, { width: cols[k]!.width, align: cols[k]!.align, shade: i % 2 ? BRAND_HEX.zebra : undefined })),
          }),
      ),
    ],
  });
}

export function logoParagraph(logo: ProcedureDocxOptions["logo"], width: number) {
  if (!logo) return [para(COMPANY_NAME, { after: 0, style: { bold: true, color: BRAND_HEX.navy, size: SIZE.h2 } }), para(COMPANY_TAGLINE, { after: 0, style: { size: SIZE.small, color: BRAND_HEX.subtle } })];
  return [
    new Paragraph({
      children: [
        new ImageRun({
          type: logo.type,
          data: logo.data,
          transformation: { width, height: Math.round((width * logo.height) / logo.width) },
          altText: { name: "Logo", title: COMPANY_NAME, description: `${COMPANY_NAME} — ${COMPANY_TAGLINE}` },
        }),
      ],
    }),
  ];
}

export function header(o: ProcedureDocxOptions, kicker: string, title: string, sub: string) {
  const half = CONTENT / 2;
  return new Header({
    children: [
      new Table({
        width: { size: CONTENT, type: WidthType.DXA },
        columnWidths: [half, half],
        layout: TableLayoutType.FIXED,
        borders: { ...NO_BORDERS, bottom: line(BRAND_HEX.navy, 18) },
        rows: [
          new TableRow({
            children: [
              new TableCell({ children: logoParagraph(o.logo, 120), width: { size: half, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, margins: { bottom: 80 } }),
              new TableCell({
                width: { size: half, type: WidthType.DXA },
                verticalAlign: VerticalAlign.CENTER,
                margins: { bottom: 80 },
                children: [
                  para(kicker, { align: AlignmentType.RIGHT, after: 0, style: { bold: true, size: SIZE.small, color: BRAND_HEX.subtle, allCaps: true } }),
                  para(title, { align: AlignmentType.RIGHT, after: 0, style: { bold: true, size: SIZE.h1, color: BRAND_HEX.navy } }),
                  para(sub, { align: AlignmentType.RIGHT, after: 0, style: { size: SIZE.small, color: BRAND_HEX.subtle } }),
                ],
              }),
            ],
          }),
        ],
      }),
      para("", { after: 80 }),
    ],
  });
}

export function footer(o: ProcedureDocxOptions, label: string) {
  return new Footer({
    children: [
      new Paragraph({
        border: { top: line(BRAND_HEX.cyan, 8) },
        spacing: { before: 60 },
        tabStops: [{ type: TabStopType.RIGHT, position: CONTENT }],
        children: [
          run(o.company.legalName || COMPANY_NAME, { bold: true, color: BRAND_HEX.navy, size: SIZE.small }),
          run(`  ·  ${label}  ·  Copia controlada solo en el ERP; impresa es copia no controlada`, { color: BRAND_HEX.subtle, size: SIZE.small }),
          new TextRun({ children: ["\tPágina ", PageNumber.CURRENT, " de ", PageNumber.TOTAL_PAGES], font: FONT, size: SIZE.small, color: BRAND_HEX.subtle }),
        ],
      }),
    ],
  });
}

export const NUMBERING = {
  config: [
    { reference: BULLETS, levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 400, hanging: 260 } } } }] },
    { reference: STEPS, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 440, hanging: 300 } } } }] },
  ],
};

export const SECTION_PAGE = { page: { size: { width: PAGE.width, height: PAGE.height }, margin: { top: 1500, bottom: 1100, left: PAGE.margin, right: PAGE.margin, header: 500, footer: 500 } } };

// --- Bloques ---------------------------------------------------------------------

function controlTable(p: Procedure, o: ProcedureDocxOptions) {
  const w = [1900, CONTENT / 2 - 1900, 1900, CONTENT / 2 - 1900];
  const label = (t: string, width: number) => cell(t, { width, shade: BRAND_HEX.zebra, style: { bold: true, color: BRAND_HEX.navy } });
  const rows: [string, string, string, string][] = [
    ["Código", p.code, "Versión", p.version],
    ["Tipo", PROCEDURE_TYPE_TITLE[p.docType], "Especialidad", p.specialty],
    ["Emisión", date(o.issued), "Área usuaria", "Operaciones de campo"],
  ];
  return new Table({
    width: { size: CONTENT, type: WidthType.DXA },
    columnWidths: w,
    layout: TableLayoutType.FIXED,
    borders: GRID,
    rows: rows.map((r) => new TableRow({ cantSplit: true, children: [label(r[0], w[0]!), cell(r[1], { width: w[1] }), label(r[2], w[2]!), cell(r[3], { width: w[3] })] })),
  });
}

export function signatures() {
  const w = CONTENT / 3;
  const block = (role: string, who: string) =>
    new TableCell({
      width: { size: w, type: WidthType.DXA },
      margins: { top: 60, bottom: 60, left: 160, right: 160 },
      children: [
        para("", { after: 700 }),
        new Paragraph({ border: { top: line(BRAND_HEX.text, 6) }, alignment: AlignmentType.CENTER, children: [run(role, { bold: true, size: SIZE.table })] }),
        para(who, { align: AlignmentType.CENTER, after: 0, style: { size: SIZE.small, color: BRAND_HEX.subtle } }),
      ],
    });
  return new Table({
    width: { size: CONTENT, type: WidthType.DXA },
    columnWidths: [w, w, w],
    layout: TableLayoutType.FIXED,
    borders: NO_BORDERS,
    rows: [new TableRow({ cantSplit: true, children: [block("Elaboró", "Supervisor SSOMA"), block("Revisó", "Ingeniero residente"), block("Aprobó", "Gerencia técnica")] })],
  });
}

/** Cuerpo de un procedimiento; `stepBase` evita repetir instancias de numeración en la biblioteca. */
export function procedureBody(p: Procedure, o: ProcedureDocxOptions, stepBase: number, opts: { titleBlock: boolean }) {
  const body: (Paragraph | Table)[] = [];
  if (opts.titleBlock) {
    body.push(para(PROCEDURE_TYPE_TITLE[p.docType], { after: 0, style: { size: SIZE.small, color: BRAND_HEX.subtle, allCaps: true, bold: true } }));
    body.push(para(`${p.code} · ${p.title}`, { after: 120, keepNext: true, style: { bold: true, size: SIZE.h1, color: BRAND_HEX.navy } }));
  }
  body.push(controlTable(p, o));
  let n = 0;
  body.push(heading(`${++n}. Objetivo`), para(p.objective));
  body.push(heading(`${++n}. Alcance`), para(p.scope));
  body.push(heading(`${++n}. Referencias normativas`), ...p.references.map(bullet));
  body.push(heading(`${++n}. Responsabilidades`));
  body.push(grid([{ head: "Puesto", width: 2800 }, { head: "Responsabilidad", width: CONTENT - 2800 }], p.responsibilities.map(([r, d]) => [r, d])));
  body.push(heading(`${++n}. Equipo de protección personal (EPP)`), ...p.ppe.map(bullet));
  body.push(heading(`${++n}. Equipos, herramientas y materiales`), ...p.tools.map(bullet));
  body.push(heading(`${++n}. Peligros, riesgos y medidas de control`));
  body.push(grid([{ head: "Peligro / riesgo", width: 3300 }, { head: "Medida de control", width: CONTENT - 3300 }], p.hazards.map(([h, c]) => [h, c])));
  body.push(heading(`${++n}. Procedimiento`));
  p.steps.forEach((s, i) => {
    body.push(heading(s.title, 2));
    s.items.forEach((t) => body.push(step(t, stepBase + i)));
  });
  body.push(heading(`${++n}. Criterios de aceptación`));
  body.push(grid([{ head: "Control", width: 3300 }, { head: "Criterio", width: CONTENT - 3300 }], p.acceptance.map(([a, b]) => [a, b])));
  body.push(heading(`${++n}. Registros`), ...p.records.map(bullet));
  body.push(
    para("Antes de iniciar la tarea, el supervisor difunde este documento en la charla de 5 minutos y lo registra en la bitácora del parte diario. Ante cualquier condición no prevista, se detiene el trabajo y se actualiza el ATS.", {
      before: 160,
      style: { size: SIZE.small, italics: true, color: BRAND_HEX.subtle },
    }),
  );
  body.push(para("", { after: 120 }), signatures());
  return body;
}

/** Tabla de instrucciones estándar por actividad de los APU (también va al manual de usuario). */
export function activityTableRows(guides: ActivityGuide[] = ACTIVITY_GUIDES) {
  return guides.map((g) => [g.activity, g.documents.join(", "), g.keyPoints.join("; "), g.records]);
}

function activityTable() {
  return grid(
    [
      { head: "Actividad del APU", width: 2300 },
      { head: "Documentos", width: 1700 },
      { head: "Puntos de control", width: 3206 },
      { head: "Registro en el parte diario", width: 2700 },
    ],
    activityTableRows(),
  );
}

// --- Documentos ------------------------------------------------------------------

export async function buildProcedureDocx(p: Procedure, o: ProcedureDocxOptions): Promise<Buffer> {
  const doc = new Document({
    creator: o.company.legalName || COMPANY_NAME,
    title: `${p.code} ${p.title}`,
    description: PROCEDURE_TYPE_TITLE[p.docType],
    styles: { default: { document: { run: { font: FONT, size: SIZE.base } } } },
    numbering: NUMBERING,
    sections: [
      {
        properties: SECTION_PAGE,
        headers: { default: header(o, PROCEDURE_TYPE_TITLE[p.docType], p.code, `Versión ${p.version} · ${p.specialty}`) },
        footers: { default: footer(o, `${p.code} v${p.version}`) },
        children: [para(p.title, { after: 160, style: { bold: true, size: SIZE.h1, color: BRAND_HEX.navy } }), ...procedureBody(p, o, 0, { titleBlock: false })],
      },
    ],
  });
  return Packer.toBuffer(doc);
}

export async function buildLibraryDocx(list: Procedure[], o: ProcedureDocxOptions): Promise<Buffer> {
  const cover: (Paragraph | Table)[] = [
    ...logoParagraph(o.logo, 260),
    para("", { after: 1400 }),
    para("BIBLIOTECA TÉCNICA", { style: { bold: true, size: 44, color: BRAND_HEX.navy } }),
    para("Procedimientos escritos de trabajo seguro (PETS), instructivos y protocolos de prueba", { after: 300, style: { size: 26, color: BRAND_HEX.blue } }),
    para(`${o.company.legalName || COMPANY_NAME} · RUC ${o.company.ruc}`, { style: { size: SIZE.base, color: BRAND_HEX.subtle } }),
    para(`Edición: ${date(o.issued)}`, { after: 600, style: { size: SIZE.base, color: BRAND_HEX.subtle } }),
    heading("Contenido"),
    grid(
      [
        { head: "Código", width: 1700 },
        { head: "Título", width: 5106 },
        { head: "Especialidad", width: 1800 },
        { head: "Versión", width: 1300, align: AlignmentType.CENTER },
      ],
      list.map((p) => [p.code, p.title, p.specialty, p.version]),
    ),
    para("", { after: 120 }),
    heading("Instrucciones estándar por actividad del APU"),
    para("Qué documentos aplican a cada tipo de partida cotizada, qué controla el supervisor y qué debe quedar registrado en el parte diario. La pantalla del parte muestra estos documentos al lado de cada partida."),
    activityTable(),
    para("Los valores numéricos son referencias de buena práctica y de las normas citadas; prevalece la especificación técnica del proyecto, la hoja técnica del fabricante y los estándares del cliente.", {
      before: 120,
      style: { size: SIZE.small, italics: true, color: BRAND_HEX.subtle },
    }),
  ];

  let base = 0;
  const sections = list.map((p) => {
    const children = procedureBody(p, o, base, { titleBlock: true });
    base += p.steps.length;
    return {
      properties: SECTION_PAGE,
      headers: { default: header(o, PROCEDURE_TYPE_TITLE[p.docType], p.code, `Versión ${p.version} · ${p.specialty}`) },
      footers: { default: footer(o, `${p.code} v${p.version}`) },
      children,
    };
  });

  const doc = new Document({
    creator: o.company.legalName || COMPANY_NAME,
    title: "Biblioteca técnica — PETS e instructivos",
    styles: { default: { document: { run: { font: FONT, size: SIZE.base } } } },
    numbering: NUMBERING,
    sections: [
      { properties: SECTION_PAGE, headers: { default: header(o, "Biblioteca técnica", "PETS e instructivos", `${list.length} documentos`) }, footers: { default: footer(o, "Biblioteca técnica") }, children: cover },
      ...sections,
    ],
  });
  return Packer.toBuffer(doc);
}

