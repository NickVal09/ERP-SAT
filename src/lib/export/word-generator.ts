/**
 * Cotización formal en Word (.docx) con la identidad de SAT INDUSTRIALES S.A.C.
 *
 *   Cabecera   logo (izquierda) · COTIZACIÓN, código y revisión (derecha)
 *   1. Datos generales     razón social y RUC, cliente, proyecto, moneda, plazo, validez
 *   2. Alcance             (si lo hay)
 *   3. Presupuesto         Ítem · Descripción · Unidad · Metrado · P.U. · Subtotal
 *                          + Subtotal, IGV y Total (y GG/Utilidad si la cotización los tiene)
 *   4. Condiciones comerciales · 5. Exclusiones · 6. Observaciones · firma
 *   Pie        SAT INDUSTRIALES S.A.C. · Soluciones en Automatización & Tecnología · Página X de Y
 *
 * Es una función pura (sin base de datos): recibe los datos ya calculados por el
 * motor (los mismos del FCC) y devuelve el archivo. Tablas y títulos en los
 * colores corporativos (#0A2540 con texto blanco en cabeceras).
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
import { amountInWords, countInWords } from "@/lib/fcc/amount-in-words";

// --- Contrato -----------------------------------------------------------------

export interface QuoteDocxRow {
  code: string;
  description: string;
  itemType: "TITULO" | "PARTIDA";
  level: number;
  unit: string | null;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface QuoteDocxData {
  company: {
    legalName: string;
    ruc: string;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    website?: string | null;
    signatoryName?: string | null;
    signatoryTitle?: string | null;
  };
  logo: { data: Uint8Array; type: "png" | "jpg"; width: number; height: number } | null;
  quote: {
    code: string;
    revision: string;
    title: string;
    discipline?: string | null;
    currency: "PEN" | "USD";
    exchangeRate?: number | null;
    /** AAAA-MM-DD */
    quoteDate: string;
    validityDays: number;
    executionDays: number | null;
    /** Días hábiles del cronograma (si no hay plazo declarado) */
    workingDays: number;
    startDate: string | null;
    endDate: string | null;
    location: string | null;
    client: { name: string; ruc: string; address: string | null };
    contact: { name: string; position: string | null } | null;
    owner: { name: string; title: string | null } | null;
    terms: {
      scope: string | null;
      paymentTerms: string | null;
      deliveryTerms: string | null;
      warrantyTerms: string | null;
      exclusions: string | null;
      notes: string | null;
    };
  };
  rows: QuoteDocxRow[];
  summary: {
    directCost: number;
    overhead: number;
    utility: number;
    utilityPct: number;
    discount: number;
    subtotal: number;
    tax: number;
    igvRate: number;
    total: number;
  };
  applyIgv: boolean;
  /** Leyenda para revisiones no aprobadas (p. ej. "BORRADOR"); null = oferta formal */
  draftLabel: string | null;
}

// --- Formato -------------------------------------------------------------------

const FONT = "Arial";
const PAGE = { width: 11906, height: 16838, margin: 1020 }; // A4, márgenes 1,8 cm (twips)
const CONTENT = PAGE.width - 2 * PAGE.margin; // 9866 twips
const SIZE = { base: 18, small: 15, table: 16, h1: 28, h2: 20 }; // medios puntos

const money = new Intl.NumberFormat("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyFmt = new Intl.NumberFormat("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const pctFmt = new Intl.NumberFormat("es-PE", { style: "percent", maximumFractionDigits: 2 });
const dateFmt = new Intl.DateTimeFormat("es-PE", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" });

const SYMBOL = { PEN: "S/", USD: "US$" } as const;
const CURRENCY_NAME = { PEN: "Soles (S/)", USD: "Dólares americanos (US$)" } as const;

const date = (iso: string) => dateFmt.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
const addDaysIso = (iso: string, days: number) => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const line = (color: string = BRAND_HEX.border, size = 4): IBorderOptions => ({ style: BorderStyle.SINGLE, size, color });
const NONE: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const fill = (hex: string) => ({ type: ShadingType.CLEAR, color: "auto", fill: hex });
const GRID_BORDERS = { top: line(), bottom: line(), left: line(), right: line(), insideHorizontal: line(), insideVertical: line() };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
const CELL_MARGINS = { top: 50, bottom: 50, left: 90, right: 90 };

interface RunStyle {
  bold?: boolean;
  italics?: boolean;
  color?: string;
  size?: number;
  allCaps?: boolean;
}
const run = (text: string, s: RunStyle = {}) => new TextRun({ text, font: FONT, size: s.size ?? SIZE.base, bold: s.bold, italics: s.italics, color: s.color, allCaps: s.allCaps });

function para(
  children: ParagraphChild[] | string,
  opts: { align?: (typeof AlignmentType)[keyof typeof AlignmentType]; after?: number; before?: number; indent?: number; keepNext?: boolean; style?: RunStyle } = {},
) {
  return new Paragraph({
    children: typeof children === "string" ? [run(children, opts.style)] : children,
    alignment: opts.align,
    spacing: { after: opts.after ?? 0, before: opts.before ?? 0 },
    indent: opts.indent ? { left: opts.indent } : undefined,
    keepNext: opts.keepNext,
  });
}

function cell(
  children: Paragraph[] | string,
  opts: { width?: number; span?: number; shade?: string; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; style?: RunStyle; indent?: number } = {},
) {
  return new TableCell({
    children: typeof children === "string" ? [para(children, { align: opts.align, style: { size: SIZE.table, ...opts.style }, indent: opts.indent })] : children,
    width: opts.width ? { size: opts.width, type: WidthType.DXA } : undefined,
    columnSpan: opts.span,
    shading: opts.shade ? fill(opts.shade) : undefined,
    verticalAlign: VerticalAlign.CENTER,
    margins: CELL_MARGINS,
  });
}

/** Texto libre en párrafos; las líneas que empiezan con «-», «•» o «*» van como viñetas. */
function richText(text: string): Paragraph[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const bullet = /^[-•*]\s*/.test(l);
      const content = bullet ? l.replace(/^[-•*]\s*/, "") : l;
      return new Paragraph({
        children: [run(content)],
        numbering: bullet ? { reference: "vinetas", level: 0 } : undefined,
        spacing: { after: 60 },
        alignment: AlignmentType.JUSTIFIED,
      });
    });
}

// --- Bloques -------------------------------------------------------------------

function headerBlock(d: QuoteDocxData) {
  const { logo, quote } = d;
  const logoWidth = 150; // px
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

  const right = [
    para("COTIZACIÓN", { align: AlignmentType.RIGHT, style: { bold: true, size: SIZE.small, color: BRAND_HEX.subtle } }),
    para(quote.code, { align: AlignmentType.RIGHT, style: { bold: true, size: SIZE.h1, color: BRAND_HEX.navy } }),
    para(
      [run(`Rev ${quote.revision}`, { bold: true, color: BRAND_HEX.blue }), run(`  ·  ${date(quote.quoteDate)}`, { color: BRAND_HEX.subtle, size: SIZE.small })],
      { align: AlignmentType.RIGHT },
    ),
  ];

  return new Header({
    children: [
      new Table({
        width: { size: CONTENT, type: WidthType.DXA },
        columnWidths: [CONTENT / 2, CONTENT / 2],
        layout: TableLayoutType.FIXED,
        borders: { ...NO_BORDERS, bottom: line(BRAND_HEX.navy, 18) },
        rows: [
          new TableRow({
            children: [
              new TableCell({ children: left, verticalAlign: VerticalAlign.CENTER, margins: { bottom: 80 } }),
              new TableCell({ children: right, verticalAlign: VerticalAlign.CENTER, margins: { bottom: 80 } }),
            ],
          }),
        ],
      }),
      para("", { after: 120 }),
    ],
  });
}

function footerBlock(d: QuoteDocxData) {
  const contact = [d.company.address, d.company.phone, d.company.email, d.company.website].filter((x): x is string => !!x?.trim()).join("  ·  ");
  return new Footer({
    children: [
      new Paragraph({
        border: { top: line(BRAND_HEX.cyan, 8) },
        spacing: { before: 60 },
        tabStops: [{ type: TabStopType.RIGHT, position: CONTENT }],
        children: [
          run(COMPANY_NAME, { bold: true, color: BRAND_HEX.navy, size: SIZE.small }),
          run(` · ${COMPANY_TAGLINE}`, { color: BRAND_HEX.subtle, size: SIZE.small }),
          new TextRun({ children: ["\tPágina ", PageNumber.CURRENT, " de ", PageNumber.TOTAL_PAGES], font: FONT, size: SIZE.small, color: BRAND_HEX.subtle }),
        ],
      }),
      ...(contact ? [para(contact, { style: { size: 13, color: BRAND_HEX.subtle } })] : []),
    ],
  });
}

/** Título de sección: número + texto en azul industrial, con línea cian. */
function heading(n: number, text: string) {
  return new Paragraph({
    children: [run(`${n}. ${text}`, { bold: true, color: BRAND_HEX.navy, size: SIZE.h2, allCaps: true })],
    border: { bottom: line(BRAND_HEX.cyan, 8) },
    spacing: { before: 240, after: 120 },
    keepNext: true,
  });
}

/** Tabla etiqueta/valor de 4 columnas (las filas con un solo par ocupan todo el ancho). */
function keyValueTable(pairs: ([string, string] | [string, string, string, string])[]) {
  const w = [1900, CONTENT / 2 - 1900, 1700, CONTENT / 2 - 1700];
  const label = (t: string, width: number) => cell(t, { width, shade: BRAND_HEX.zebra, style: { bold: true, color: BRAND_HEX.navy } });
  return new Table({
    width: { size: CONTENT, type: WidthType.DXA },
    columnWidths: w,
    layout: TableLayoutType.FIXED,
    borders: GRID_BORDERS,
    rows: pairs.map(
      (p) =>
        new TableRow({
          cantSplit: true,
          children:
            p.length === 2
              ? [label(p[0], w[0]!), cell(p[1] || "—", { span: 3 })]
              : [label(p[0], w[0]!), cell(p[1] || "—", { width: w[1] }), label(p[2], w[2]!), cell(p[3] || "—", { width: w[3] })],
        }),
    ),
  });
}

function budgetTable(d: QuoteDocxData) {
  const sym = SYMBOL[d.quote.currency];
  const w = [1000, 4066, 700, 1100, 1400, 1600]; // = CONTENT
  const head = ["Ítem", "Descripción de actividad", "Und.", "Metrado / Cant.", `P.U. (${sym})`, `Subtotal (${sym})`];
  const right = AlignmentType.RIGHT;

  const rows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: head.map((h, i) =>
        cell(h, { width: w[i], shade: BRAND_HEX.navy, align: i >= 3 ? right : i === 2 ? AlignmentType.CENTER : AlignmentType.LEFT, style: { bold: true, color: "FFFFFF" } }),
      ),
    }),
  ];

  for (const r of d.rows) {
    const title = r.itemType === "TITULO";
    const style: RunStyle = title ? { bold: true, color: BRAND_HEX.navy } : {};
    rows.push(
      new TableRow({
        cantSplit: true,
        children: title
          ? [
              cell(r.code, { width: w[0], shade: BRAND_HEX.zebra, style }),
              cell(r.description, { span: 4, shade: BRAND_HEX.zebra, style: { ...style, allCaps: true }, indent: r.level * 160 }),
              cell(money.format(r.total), { width: w[5], shade: BRAND_HEX.zebra, align: right, style }),
            ]
          : [
              cell(r.code, { width: w[0] }),
              cell(r.description, { width: w[1], indent: r.level * 160 }),
              cell(r.unit ?? "", { width: w[2], align: AlignmentType.CENTER }),
              cell(qtyFmt.format(r.quantity), { width: w[3], align: right }),
              cell(money.format(r.unitPrice), { width: w[4], align: right }),
              cell(money.format(r.total), { width: w[5], align: right }),
            ],
      }),
    );
  }

  // Resumen: CD, GG y utilidad solo si la cotización los tiene (las rápidas van a precio de venta)
  const s = d.summary;
  const lines: [string, number, "normal" | "strong" | "total"][] = [];
  if (s.overhead > 0 || s.utility > 0 || s.discount > 0) {
    lines.push(["Costo directo", s.directCost, "normal"]);
    if (s.overhead > 0) lines.push(["Gastos generales", s.overhead, "normal"]);
    if (s.utility > 0) lines.push([`Utilidad (${pctFmt.format(s.utilityPct)})`, s.utility, "normal"]);
    if (s.discount > 0) lines.push(["Descuento", -s.discount, "normal"]);
  }
  lines.push(["Subtotal", s.subtotal, "strong"]);
  if (d.applyIgv) lines.push([`IGV (${pctFmt.format(s.igvRate)})`, s.tax, "normal"]);
  lines.push([d.applyIgv ? "TOTAL" : "TOTAL (no incluye IGV)", s.total, "total"]);

  for (const [label, value, kind] of lines) {
    const total = kind === "total";
    const style: RunStyle = { bold: kind !== "normal", color: total ? "FFFFFF" : BRAND_HEX.text };
    rows.push(
      new TableRow({
        cantSplit: true,
        children: [
          cell(label, { span: 5, align: right, shade: total ? BRAND_HEX.navy : undefined, style }),
          cell(`${sym} ${money.format(value)}`, { width: w[5], align: right, shade: total ? BRAND_HEX.navy : undefined, style }),
        ],
      }),
    );
  }

  return new Table({ width: { size: CONTENT, type: WidthType.DXA }, columnWidths: w, layout: TableLayoutType.FIXED, borders: GRID_BORDERS, rows });
}

function plazoText(q: QuoteDocxData["quote"]): string | null {
  const range = q.startDate && q.endDate ? `, del ${date(q.startDate)} al ${date(q.endDate)}` : "";
  if (q.executionDays) return `${countInWords(q.executionDays)} días calendario${range}.`;
  if (q.workingDays > 0) return `${countInWords(q.workingDays)} días hábiles${range}.`;
  return null;
}

// --- Documento -----------------------------------------------------------------

/** Genera la cotización en Word y devuelve los bytes del .docx. */
export async function buildQuoteDocx(d: QuoteDocxData): Promise<Buffer> {
  const q = d.quote;
  const plazo = plazoText(q);
  const until = addDaysIso(q.quoteDate, q.validityDays);
  let n = 0;
  const body: (Paragraph | Table)[] = [];

  // Título
  body.push(para("PROPUESTA TÉCNICO-ECONÓMICA", { style: { bold: true, size: SIZE.h1, color: BRAND_HEX.navy }, after: 40 }));
  body.push(para(q.title, { style: { size: 22, color: BRAND_HEX.text }, after: d.draftLabel ? 60 : 160 }));
  if (d.draftLabel) {
    body.push(
      para([run(`${d.draftLabel}: `, { bold: true, color: "B45309" }), run("documento de trabajo; la revisión aún no está aprobada.", { italics: true, color: BRAND_HEX.subtle })], {
        after: 160,
      }),
    );
  }

  // 1. Datos generales
  body.push(heading(++n, "Datos generales"));
  const general: ([string, string] | [string, string, string, string])[] = [
    ["Razón social", d.company.legalName || COMPANY_NAME, "RUC", d.company.ruc],
    ["Cliente", q.client.name, "RUC", q.client.ruc],
    ["Proyecto", q.title],
  ];
  if (q.contact) general.push(["Atención", [q.contact.name, q.contact.position].filter(Boolean).join(" — ")]);
  if (q.location || q.discipline) general.push(["Lugar de ejecución", q.location ?? "—", "Disciplina", q.discipline ?? "—"]);
  general.push(["Moneda", CURRENCY_NAME[q.currency], "Plazo de ejecución", plazo ? plazo.replace(/\.$/, "") : "Por definir"]);
  general.push(["Fecha de emisión", date(q.quoteDate), "Validez", `${q.validityDays} días (hasta el ${date(until)})`]);
  body.push(keyValueTable(general));

  // 2. Alcance
  if (q.terms.scope?.trim()) {
    body.push(heading(++n, "Alcance"));
    body.push(...richText(q.terms.scope));
  }

  // 3. Presupuesto
  body.push(heading(++n, "Presupuesto"));
  body.push(budgetTable(d));
  body.push(para([run("SON: ", { bold: true }), run(amountInWords(d.summary.total, q.currency), { bold: true })], { before: 100, after: 60 }));
  if (q.currency === "USD" && q.exchangeRate) {
    body.push(para(`Tipo de cambio referencial: S/ ${q.exchangeRate.toFixed(4)} por US$ 1.00.`, { style: { size: SIZE.small, color: BRAND_HEX.subtle } }));
  }

  // 4. Condiciones comerciales
  const conditions: [string, string][] = (
    [
      ["Forma de pago", q.terms.paymentTerms],
      ["Plazo de ejecución", plazo],
      ["Plazo de entrega", q.terms.deliveryTerms],
      ["Lugar de ejecución", q.location],
      ["Validez de la oferta", `${countInWords(q.validityDays)} días calendario, hasta el ${date(until)}.`],
      ["Garantía", q.terms.warrantyTerms],
      [
        "Moneda e impuestos",
        `Precios en ${CURRENCY_NAME[q.currency].toLowerCase()}; ${d.applyIgv ? `incluyen IGV (${pctFmt.format(d.summary.igvRate)})` : "no incluyen IGV"}.`,
      ],
    ] as [string, string | null][]
  ).filter((c): c is [string, string] => !!c[1]?.trim());
  body.push(heading(++n, "Condiciones comerciales"));
  body.push(keyValueTable(conditions));

  // 5. Exclusiones · 6. Observaciones
  if (q.terms.exclusions?.trim()) {
    body.push(heading(++n, "Exclusiones"));
    body.push(...richText(q.terms.exclusions));
  }
  if (q.terms.notes?.trim()) {
    body.push(heading(++n, "Observaciones"));
    body.push(...richText(q.terms.notes));
  }

  // Firma
  const signer = d.company.signatoryName?.trim() || q.owner?.name || "";
  const signerTitle = d.company.signatoryTitle?.trim() || q.owner?.title || "";
  body.push(para("Atentamente,", { before: 360, after: 720, keepNext: true }));
  body.push(
    new Paragraph({
      border: { top: line(BRAND_HEX.navy, 6) },
      indent: { right: CONTENT - 3600 },
      keepNext: true,
      children: [run(signer || " ", { bold: true })],
    }),
  );
  if (signerTitle) body.push(para(signerTitle, { style: { color: BRAND_HEX.subtle }, keepNext: true }));
  body.push(para(d.company.legalName || COMPANY_NAME, { style: { bold: true, color: BRAND_HEX.navy } }));

  const doc = new Document({
    creator: COMPANY_NAME,
    title: `${q.code} Rev ${q.revision} — ${q.title}`,
    description: `Cotización ${q.code} Rev ${q.revision} para ${q.client.name}`,
    styles: { default: { document: { run: { font: FONT, size: SIZE.base, color: BRAND_HEX.text } } } },
    numbering: {
      config: [
        {
          reference: "vinetas",
          levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 240 } } } }],
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE.width, height: PAGE.height },
            margin: { top: 1500, bottom: 1100, left: PAGE.margin, right: PAGE.margin, header: 500, footer: 450 },
          },
        },
        headers: { default: headerBlock(d) },
        footers: { default: footerBlock(d) },
        children: body,
      },
    ],
  });
  return Packer.toBuffer(doc);
}

/** Nombre del archivo: "SAT-26-PE-0001 Rev A - Cotización.docx" */
export function quoteDocxFileName(code: string, revision: string) {
  return `${code} Rev ${revision} - Cotización.docx`;
}
