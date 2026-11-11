/**
 * Manuales en Word (.docx) con la identidad de SAT INDUSTRIALES S.A.C.
 *
 * El contenido se describe con bloques simples (títulos, párrafos, pasos,
 * viñetas, notas, tablas y comandos) y aquí se convierte en un documento con
 * portada, contenido numerado, cabecera con logo y pie con paginación.
 * Función pura: no lee la base de datos ni el disco.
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
  PageBreak,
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
} from "docx";
import { BRAND_HEX, COMPANY_NAME, COMPANY_TAGLINE } from "@/lib/brand";

export type ManualBlock =
  | { t: "h1"; text: string }
  | { t: "h2"; text: string }
  | { t: "p"; text: string }
  | { t: "steps"; items: string[] }
  | { t: "bullets"; items: string[] }
  | { t: "note"; text: string; title?: string; tone?: "info" | "warn" }
  | { t: "table"; headers: string[]; rows: string[][]; widths?: number[] }
  | { t: "code"; lines: string[] }
  | ScreenBlock
  | FlowBlock
  | { t: "pagebreak" };

/** Opciones de la barra lateral del ERP, en el orden en que aparecen. */
export const NAV_ITEMS = ["Dashboard", "Cotizaciones", "Seguridad (SSOMA)", "Biblioteca y PETS", "Operaciones", "Logística", "Almacén", "RR. HH.", "Maestros", "Usuarios", "Ayuda"] as const;
export type NavItem = (typeof NAV_ITEMS)[number];

/**
 * Pantalla esquemática del ERP: barra lateral con la opción activa, ruta,
 * pestañas, botones disponibles y campos (con * los obligatorios).
 */
export interface ScreenBlock {
  t: "screen";
  /** Ruta que se muestra en la barra superior, p. ej. "Cotizaciones › Nueva cotización" */
  title: string;
  /** Opción activa de la barra lateral (null: pantalla de ingreso) */
  nav: NavItem | null;
  /** Menús que el rol ve (los demás se muestran tenues). Por defecto, todos. */
  visible?: readonly NavItem[];
  /** Usuario y rol al pie de la barra lateral */
  user?: string;
  tabs?: { items: string[]; active: string };
  /** Botones de la pantalla; el primero se destaca como acción principal */
  buttons?: string[];
  /** [campo (con * si es obligatorio), ejemplo de valor, nota] */
  fields?: [string, string, string?][];
  /** Líneas de contenido de la pantalla (tablas, mensajes, totales) */
  lines?: string[];
  caption: string;
}

/** Diagrama de flujo horizontal: cajas unidas por flechas. */
export interface FlowBlock {
  t: "flow";
  /** Texto de cada caja; "\n" separa título y detalle */
  steps: string[];
  caption: string;
}

export interface ManualDoc {
  /** "MANUAL DE USUARIO", "MANUAL TÉCNICO" */
  kind: string;
  title: string;
  subtitle: string;
  audience: string;
  version: string;
  /** AAAA-MM-DD */
  date: string;
  blocks: ManualBlock[];
}

export interface ManualContext {
  logo: { data: Uint8Array; type: "png" | "jpg"; width: number; height: number } | null;
  company: { legalName: string; ruc: string };
}

const FONT = "Arial";
const MONO = "Consolas";
const PAGE = { width: 11906, height: 16838, margin: 1134 }; // A4, márgenes 2 cm
const CONTENT = PAGE.width - 2 * PAGE.margin;
const SIZE = { base: 20, small: 16, table: 17, h1: 30, h2: 24, cover: 52 };
const line = (color: string = BRAND_HEX.border, size = 4): IBorderOptions => ({ style: BorderStyle.SINGLE, size, color });
const NONE: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
const GRID = { top: line(), bottom: line(), left: line(), right: line(), insideHorizontal: line(), insideVertical: line() };
const fill = (hex: string) => ({ type: ShadingType.CLEAR, color: "auto", fill: hex });
const dateFmt = new Intl.DateTimeFormat("es-PE", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" });

/** Texto con **negritas** en línea. */
function runs(text: string, base: { size?: number; color?: string; bold?: boolean; font?: string } = {}) {
  return text.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((seg) => {
    const strong = /^\*\*[^*]+\*\*$/.test(seg);
    return new TextRun({ text: strong ? seg.slice(2, -2) : seg, font: base.font ?? FONT, size: base.size ?? SIZE.base, color: base.color ?? BRAND_HEX.text, bold: base.bold || strong });
  });
}

function logoRun(ctx: ManualContext, width: number) {
  if (!ctx.logo) return null;
  return new ImageRun({
    type: ctx.logo.type,
    data: ctx.logo.data,
    transformation: { width, height: Math.round((width * ctx.logo.height) / ctx.logo.width) },
    altText: { name: "Logo", title: COMPANY_NAME, description: `${COMPANY_NAME} — ${COMPANY_TAGLINE}` },
  });
}

function cover(doc: ManualDoc, ctx: ManualContext): Paragraph[] {
  const logo = logoRun(ctx, 260);
  return [
    new Paragraph({ children: logo ? [logo] : runs(COMPANY_NAME, { bold: true, size: SIZE.h1, color: BRAND_HEX.navy }), spacing: { before: 1200, after: 600 } }),
    new Paragraph({ children: runs(doc.kind, { bold: true, size: SIZE.h2, color: BRAND_HEX.blue }), spacing: { after: 120 } }),
    new Paragraph({ children: runs(doc.title, { bold: true, size: SIZE.cover, color: BRAND_HEX.navy }), spacing: { after: 160 } }),
    new Paragraph({ children: runs(doc.subtitle, { size: SIZE.h2, color: BRAND_HEX.subtle }), border: { bottom: line(BRAND_HEX.cyan, 18) }, spacing: { after: 600 } }),
    ...[
      ["Dirigido a", doc.audience],
      ["Versión", doc.version],
      ["Fecha", dateFmt.format(new Date(`${doc.date}T00:00:00Z`))],
      ["Empresa", `${ctx.company.legalName} · RUC ${ctx.company.ruc}`],
    ].map(
      ([k, v]) =>
        new Paragraph({
          children: [...runs(`${k}: `, { bold: true, color: BRAND_HEX.navy }), ...runs(v!)],
          spacing: { after: 80 },
        }),
    ),
    new Paragraph({ children: runs("Documento de uso interno. Generado por el ERP SAT.", { size: SIZE.small, color: BRAND_HEX.subtle }), spacing: { before: 1800 } }),
  ];
}

function header(doc: ManualDoc, ctx: ManualContext) {
  const logo = logoRun(ctx, 110);
  return new Header({
    children: [
      new Table({
        width: { size: CONTENT, type: WidthType.DXA },
        columnWidths: [CONTENT / 2, CONTENT / 2],
        layout: TableLayoutType.FIXED,
        borders: { ...NO_BORDERS, bottom: line(BRAND_HEX.navy, 12) },
        rows: [
          new TableRow({
            children: [
              new TableCell({ children: [new Paragraph({ children: logo ? [logo] : runs(COMPANY_NAME, { bold: true, color: BRAND_HEX.navy }) })], verticalAlign: VerticalAlign.CENTER, margins: { bottom: 60 } }),
              new TableCell({
                children: [
                  new Paragraph({ alignment: AlignmentType.RIGHT, children: runs(doc.kind, { bold: true, size: SIZE.small, color: BRAND_HEX.subtle }) }),
                  new Paragraph({ alignment: AlignmentType.RIGHT, children: runs(`${doc.title} · v${doc.version}`, { size: SIZE.small, color: BRAND_HEX.navy }) }),
                ],
                verticalAlign: VerticalAlign.CENTER,
                margins: { bottom: 60 },
              }),
            ],
          }),
        ],
      }),
      new Paragraph({ children: [], spacing: { after: 100 } }),
    ],
  });
}

function footer() {
  return new Footer({
    children: [
      new Paragraph({
        border: { top: line(BRAND_HEX.cyan, 8) },
        spacing: { before: 60 },
        tabStops: [{ type: TabStopType.RIGHT, position: CONTENT }],
        children: [
          ...runs(COMPANY_NAME, { bold: true, color: BRAND_HEX.navy, size: SIZE.small }),
          ...runs(` · ${COMPANY_TAGLINE}`, { color: BRAND_HEX.subtle, size: SIZE.small }),
          new TextRun({ children: ["\tPágina ", PageNumber.CURRENT, " de ", PageNumber.TOTAL_PAGES], font: FONT, size: SIZE.small, color: BRAND_HEX.subtle }),
        ],
      }),
    ],
  });
}

function table(b: Extract<ManualBlock, { t: "table" }>) {
  const n = b.headers.length;
  const widths = b.widths ? b.widths.map((w) => Math.round((w / b.widths!.reduce((a, x) => a + x, 0)) * CONTENT)) : Array(n).fill(Math.floor(CONTENT / n));
  const cell = (text: string, opts: { head?: boolean; zebra?: boolean; width: number }) =>
    new TableCell({
      width: { size: opts.width, type: WidthType.DXA },
      shading: opts.head ? fill(BRAND_HEX.navy) : opts.zebra ? fill(BRAND_HEX.zebra) : undefined,
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 50, bottom: 50, left: 90, right: 90 },
      children: text.split("\n").map((t) => new Paragraph({ children: runs(t, { size: SIZE.table, bold: opts.head, color: opts.head ? "FFFFFF" : BRAND_HEX.text }) })),
    });
  return new Table({
    width: { size: CONTENT, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: GRID,
    rows: [
      new TableRow({ tableHeader: true, children: b.headers.map((h, i) => cell(h, { head: true, width: widths[i]! })) }),
      ...b.rows.map((r, ri) => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, { zebra: ri % 2 === 1, width: widths[i]! })) })),
    ],
  });
}

function note(b: Extract<ManualBlock, { t: "note" }>) {
  const color = b.tone === "warn" ? "B45309" : BRAND_HEX.blue;
  const bg = b.tone === "warn" ? "FEF3C7" : "E0F2FE";
  return new Table({
    width: { size: CONTENT, type: WidthType.DXA },
    columnWidths: [CONTENT],
    layout: TableLayoutType.FIXED,
    borders: { ...NO_BORDERS, left: line(color, 24) },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: CONTENT, type: WidthType.DXA },
            shading: fill(bg),
            margins: { top: 80, bottom: 80, left: 160, right: 120 },
            children: [new Paragraph({ children: [...runs(`${b.title ?? (b.tone === "warn" ? "Importante" : "Nota")}: `, { bold: true, color }), ...runs(b.text)] })],
          }),
        ],
      }),
    ],
  });
}

const spacer = () => new Paragraph({ children: [], spacing: { after: 80 } });

/** Una celda de tabla debe terminar en un párrafo (requisito de OOXML), aun si contiene una tabla. */
const tail = () => new Paragraph({ children: [], spacing: { after: 0 } });

function caption(n: number, text: string) {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 60, after: 200 },
    children: [
      new TextRun({ text: `Figura ${n}. `, font: FONT, size: SIZE.small, bold: true, color: BRAND_HEX.navy }),
      new TextRun({ text, font: FONT, size: SIZE.small, italics: true, color: BRAND_HEX.subtle }),
    ],
  });
}

const SIDEBAR = 2000;
const MAIN = CONTENT - SIDEBAR;
const MAIN_INNER = MAIN - 2 * 120;

/** Botón de la interfaz como texto sombreado: [ Guardar ]. */
function buttonRuns(label: string, primary: boolean) {
  return [
    new TextRun({
      text: ` ${label} `,
      font: FONT,
      size: SIZE.small,
      bold: true,
      color: primary ? "FFFFFF" : BRAND_HEX.navy,
      shading: { type: ShadingType.CLEAR, color: "auto", fill: primary ? BRAND_HEX.blue : "E2E8F0" },
    }),
    new TextRun({ text: "  ", font: FONT, size: SIZE.small }),
  ];
}

/** Pantalla esquemática: barra superior, barra lateral y área de trabajo. */
function screen(b: ScreenBlock) {
  const visible = new Set<string>(b.visible ?? NAV_ITEMS);
  const side: Paragraph[] = [
    new Paragraph({ children: runs("ERP SAT", { bold: true, color: "FFFFFF", size: SIZE.table }), spacing: { after: 120 } }),
    ...(b.nav === null
      ? [new Paragraph({ children: runs("(sin sesión)", { color: "94A3B8", size: SIZE.small }) })]
      : NAV_ITEMS.map((item) => {
          const active = item === b.nav;
          const shown = visible.has(item);
          return new Paragraph({
            spacing: { after: 50 },
            shading: active ? fill(BRAND_HEX.cyan) : undefined,
            children: [
              new TextRun({
                text: `${active ? "► " : "   "}${item}`,
                font: FONT,
                size: SIZE.small,
                bold: active,
                color: active ? BRAND_HEX.navy : shown ? "E2E8F0" : "64748B",
                strike: !shown,
              }),
            ],
          });
        })),
  ];
  if (b.user) {
    side.push(
      new Paragraph({ children: [], spacing: { before: 200 } }),
      new Paragraph({ children: runs(b.user, { color: "CBD5E1", size: 14 }), spacing: { after: 40 } }),
      new Paragraph({ children: runs("Cerrar sesión", { color: "94A3B8", size: 14 }) }),
    );
  }

  const main: (Paragraph | Table)[] = [];
  if (b.tabs) {
    main.push(
      new Paragraph({
        spacing: { after: 100 },
        border: { bottom: line(BRAND_HEX.border, 6) },
        children: b.tabs.items.flatMap((tab) => {
          const active = tab === b.tabs!.active;
          return [
            new TextRun({
              text: ` ${tab} `,
              font: FONT,
              size: SIZE.small,
              bold: active,
              underline: active ? { color: BRAND_HEX.blue } : undefined,
              color: active ? BRAND_HEX.blue : BRAND_HEX.subtle,
              shading: active ? { type: ShadingType.CLEAR, color: "auto", fill: "E0F2FE" } : undefined,
            }),
            new TextRun({ text: "   ", font: FONT, size: SIZE.small }),
          ];
        }),
      }),
    );
  }
  if (b.buttons?.length) {
    main.push(new Paragraph({ spacing: { after: 100 }, children: b.buttons.flatMap((label, i) => buttonRuns(label, i === 0)) }));
  }
  if (b.fields?.length) {
    const w = [Math.round(MAIN_INNER * 0.34), Math.round(MAIN_INNER * 0.36)];
    w.push(MAIN_INNER - w[0]! - w[1]!);
    const cell = (text: string, width: number, opts: { head?: boolean; label?: boolean } = {}) =>
      new TableCell({
        width: { size: width, type: WidthType.DXA },
        shading: opts.head ? fill("E2E8F0") : opts.label ? fill(BRAND_HEX.zebra) : undefined,
        margins: { top: 30, bottom: 30, left: 70, right: 70 },
        children: [
          new Paragraph({
            children: text.split(/(\*)$/).filter(Boolean).map(
              (seg) =>
                new TextRun({
                  text: seg,
                  font: FONT,
                  size: 15,
                  bold: opts.head || opts.label || seg === "*",
                  color: seg === "*" ? "DC2626" : opts.head ? BRAND_HEX.navy : BRAND_HEX.text,
                }),
            ),
          }),
        ],
      });
    main.push(
      new Table({
        width: { size: MAIN_INNER, type: WidthType.DXA },
        columnWidths: w,
        layout: TableLayoutType.FIXED,
        borders: GRID,
        rows: [
          new TableRow({ tableHeader: true, children: [cell("Campo", w[0]!, { head: true }), cell("Ejemplo / valor", w[1]!, { head: true }), cell("Regla", w[2]!, { head: true })] }),
          ...b.fields.map(([label, value, note]) => new TableRow({ cantSplit: true, children: [cell(label, w[0]!, { label: true }), cell(value, w[1]!), cell(note ?? "", w[2]!)] })),
        ],
      }),
      tail(),
    );
  }
  for (const l of b.lines ?? []) {
    main.push(new Paragraph({ spacing: { before: 40, after: 20 }, children: [new TextRun({ text: l, font: MONO, size: 15, color: BRAND_HEX.navy })] }));
  }
  if (!main.length) main.push(tail());

  return new Table({
    width: { size: CONTENT, type: WidthType.DXA },
    columnWidths: [SIDEBAR, MAIN],
    layout: TableLayoutType.FIXED,
    borders: { top: line(BRAND_HEX.navy, 8), bottom: line(BRAND_HEX.navy, 8), left: line(BRAND_HEX.navy, 8), right: line(BRAND_HEX.navy, 8), insideHorizontal: NONE, insideVertical: NONE },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            columnSpan: 2,
            width: { size: CONTENT, type: WidthType.DXA },
            shading: fill(BRAND_HEX.navy),
            margins: { top: 50, bottom: 50, left: 120, right: 120 },
            children: [
              new Paragraph({
                tabStops: [{ type: TabStopType.RIGHT, position: CONTENT - 240 }],
                children: [
                  new TextRun({ text: "● ● ●   ", font: FONT, size: 14, color: BRAND_HEX.cyan }),
                  new TextRun({ text: b.title, font: FONT, size: SIZE.small, bold: true, color: "FFFFFF" }),
                  new TextRun({ text: "\thttp://localhost:3000", font: FONT, size: 14, color: "94A3B8" }),
                ],
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({ width: { size: SIDEBAR, type: WidthType.DXA }, shading: fill("1E293B"), margins: { top: 100, bottom: 100, left: 100, right: 80 }, children: side }),
          new TableCell({ width: { size: MAIN, type: WidthType.DXA }, margins: { top: 100, bottom: 100, left: 120, right: 120 }, children: main }),
        ],
      }),
    ],
  });
}

/** Flujo horizontal; más de 5 pasos continúan en una nueva fila. */
function flow(b: FlowBlock): Table[] {
  const ARROW = 420;
  const PER_ROW = 5;
  const chunks: string[][] = [];
  for (let i = 0; i < b.steps.length; i += PER_ROW) chunks.push(b.steps.slice(i, i + PER_ROW));
  return chunks.map((chunk, ci) => {
    const lead = ci > 0; // flecha de continuación al inicio de la fila
    const arrows = chunk.length - 1 + (lead ? 1 : 0);
    const box = Math.floor((CONTENT - arrows * ARROW) / chunk.length);
    const widths: number[] = [];
    const cells: TableCell[] = [];
    const arrow = () => {
      widths.push(ARROW);
      cells.push(
        new TableCell({
          width: { size: ARROW, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          borders: { top: NONE, bottom: NONE, left: NONE, right: NONE },
          children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "→", font: FONT, size: 28, bold: true, color: BRAND_HEX.cyan })] })],
        }),
      );
    };
    if (lead) arrow();
    chunk.forEach((step, i) => {
      if (i > 0) arrow();
      const [head, ...rest] = step.split("\n");
      widths.push(box);
      cells.push(
        new TableCell({
          width: { size: box, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: fill("E0F2FE"),
          borders: { top: line(BRAND_HEX.blue, 8), bottom: line(BRAND_HEX.blue, 8), left: line(BRAND_HEX.blue, 8), right: line(BRAND_HEX.blue, 8) },
          margins: { top: 60, bottom: 60, left: 60, right: 60 },
          children: [
            new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: head ?? "", font: FONT, size: 15, bold: true, color: BRAND_HEX.navy })] }),
            ...rest.map((r) => new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: r, font: FONT, size: 13, color: BRAND_HEX.subtle })] })),
          ],
        }),
      );
    });
    return new Table({
      width: { size: widths.reduce((a, x) => a + x, 0), type: WidthType.DXA },
      columnWidths: widths,
      layout: TableLayoutType.FIXED,
      borders: NO_BORDERS,
      rows: [new TableRow({ cantSplit: true, children: cells })],
    });
  });
}

/** Numera los títulos (1., 1.1.) y arma el índice estático. */
function numbered(blocks: ManualBlock[]) {
  let h1 = 0;
  let h2 = 0;
  const toc: { level: 1 | 2; label: string }[] = [];
  const out = blocks.map((b) => {
    if (b.t === "h1") {
      h1++;
      h2 = 0;
      const label = `${h1}. ${b.text}`;
      toc.push({ level: 1, label });
      return { ...b, text: label };
    }
    if (b.t === "h2") {
      h2++;
      const label = `${h1}.${h2}. ${b.text}`;
      toc.push({ level: 2, label });
      return { ...b, text: label };
    }
    return b;
  });
  return { blocks: out, toc };
}

export async function buildManualDocx(doc: ManualDoc, ctx: ManualContext): Promise<Buffer> {
  const { blocks, toc } = numbered(doc.blocks);
  let stepsInstance = 0;
  let figure = 0;
  const body: (Paragraph | Table)[] = [
    new Paragraph({ children: runs("CONTENIDO", { bold: true, size: SIZE.h1, color: BRAND_HEX.navy }), border: { bottom: line(BRAND_HEX.cyan, 8) }, spacing: { after: 160 } }),
    ...toc.map(
      (t) =>
        new Paragraph({
          children: runs(t.label, { bold: t.level === 1, color: t.level === 1 ? BRAND_HEX.navy : BRAND_HEX.text }),
          indent: { left: t.level === 1 ? 0 : 400 },
          spacing: { before: t.level === 1 ? 100 : 0, after: 40 },
        }),
    ),
    new Paragraph({ children: [new PageBreak()] }),
  ];

  for (const b of blocks) {
    switch (b.t) {
      case "h1":
        body.push(
          new Paragraph({
            children: runs(b.text.toUpperCase(), { bold: true, size: SIZE.h1, color: BRAND_HEX.navy }),
            border: { bottom: line(BRAND_HEX.cyan, 10) },
            spacing: { before: 360, after: 160 },
            keepNext: true,
          }),
        );
        break;
      case "h2":
        body.push(new Paragraph({ children: runs(b.text, { bold: true, size: SIZE.h2, color: BRAND_HEX.blue }), spacing: { before: 240, after: 100 }, keepNext: true }));
        break;
      case "p":
        body.push(new Paragraph({ children: runs(b.text), alignment: AlignmentType.JUSTIFIED, spacing: { after: 120, line: 276 } }));
        break;
      case "steps":
        stepsInstance++;
        for (const item of b.items) body.push(new Paragraph({ children: runs(item), numbering: { reference: "pasos", level: 0, instance: stepsInstance }, spacing: { after: 60 } }));
        body.push(spacer());
        break;
      case "bullets":
        for (const item of b.items) body.push(new Paragraph({ children: runs(item), numbering: { reference: "vinetas", level: 0 }, spacing: { after: 60 } }));
        body.push(spacer());
        break;
      case "note":
        body.push(note(b), spacer());
        break;
      case "table":
        body.push(table(b), spacer());
        break;
      case "code":
        for (const [i, l] of b.lines.entries()) {
          body.push(
            new Paragraph({
              children: [new TextRun({ text: l || " ", font: MONO, size: SIZE.small, color: BRAND_HEX.navy })],
              shading: fill(BRAND_HEX.zebra),
              spacing: { after: i === b.lines.length - 1 ? 140 : 0 },
              indent: { left: 200 },
            }),
          );
        }
        break;
      case "screen":
        figure++;
        body.push(new Paragraph({ children: [], spacing: { after: 60 }, keepNext: true }), screen(b), caption(figure, b.caption));
        break;
      case "flow": {
        figure++;
        // Un párrafo entre tablas consecutivas evita que Word las fusione
        flow(b).forEach((tbl, i) => body.push(new Paragraph({ children: [], spacing: { before: i ? 40 : 60, after: 0 }, keepNext: true }), tbl));
        body.push(caption(figure, b.caption));
        break;
      }
      case "pagebreak":
        body.push(new Paragraph({ children: [new PageBreak()] }));
        break;
    }
  }

  const pageProps = { page: { size: { width: PAGE.width, height: PAGE.height }, margin: { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin, header: 500, footer: 500 } } };
  const document = new Document({
    creator: ctx.company.legalName,
    title: `${doc.kind} — ${doc.title}`,
    description: doc.subtitle,
    styles: { default: { document: { run: { font: FONT, size: SIZE.base, color: BRAND_HEX.text } } } },
    numbering: {
      config: [
        {
          reference: "pasos",
          levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.START, style: { paragraph: { indent: { left: 400, hanging: 300 } }, run: { bold: true, color: BRAND_HEX.blue } } }],
        },
        {
          reference: "vinetas",
          levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.START, style: { paragraph: { indent: { left: 400, hanging: 260 } }, run: { color: BRAND_HEX.cyan } } }],
        },
      ],
    },
    sections: [
      { properties: pageProps, children: cover(doc, ctx) },
      { properties: pageProps, headers: { default: header(doc, ctx) }, footers: { default: footer() }, children: body },
    ],
  });
  return Buffer.from(await Packer.toBuffer(document));
}

export function manualFileName(slug: "usuario" | "tecnico") {
  return slug === "usuario" ? "Manual_Usuario_ERP_SAT.docx" : "Manual_Tecnico_Administracion.docx";
}
