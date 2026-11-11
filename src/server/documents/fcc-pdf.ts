/**
 * FCC — Formato de Cantidades y Costos (propuesta económica para el cliente),
 * con el formato de SAT: resumen + condiciones, detalle de partidas y, en la
 * versión desagregada, suministro / servicio por partida, detalle de gastos
 * generales y análisis de precios unitarios.
 *
 * Función pura: recibe los datos ya calculados y devuelve los bytes del PDF.
 * Sin "server-only" para poder probarla con Vitest; solo corre en Node.
 */
import type { BudgetSummary, ResourceCategory } from "@/lib/engine/types";
import { amountInWords, countInWords } from "@/lib/fcc/amount-in-words";
import { CURRENCY_LABEL, OVERHEAD_GROUP_LABEL } from "@/lib/labels";
import type { CompanyProfile } from "@/lib/validation/documents";
import type { PdfImage } from "./pdf/image";
import { Composer, INK, MUTED, RULE, ellipsize, measure, wrapText, type Column, type PageEntry, type TableRow } from "./pdf/layout";
import { A4_LANDSCAPE, A4_PORTRAIT, PdfWriter, type ImageHandle, type Rgb } from "./pdf/writer";

// --- Datos de entrada ----------------------------------------------------------

export interface FccRow {
  id: string;
  code: string;
  description: string;
  itemType: "TITULO" | "PARTIDA";
  level: number;
  unit: string | null;
  quantity: number;
  /** Precio unitario ofertado (incluye supervisión prorrateada, si la hay) */
  unitPrice: number;
  total: number;
  /** Materiales (suministro) por unidad y parcial */
  supplyUnit: number;
  supply: number;
  /** Resto del costo directo: mano de obra, equipos, subcontratos, supervisión prorrateada */
  serviceUnit: number;
  service: number;
}

export interface FccApuLine {
  category: ResourceCategory;
  code: string;
  name: string;
  unit: string;
  mode: "CUADRILLA" | "CANTIDAD_FIJA" | "PORCENTAJE";
  crew: number | null;
  quantity: number;
  unitPrice: number;
  partial: number;
}

export interface FccApu {
  code: string;
  description: string;
  unit: string | null;
  quantity: number;
  dailyOutput: number;
  dailyHours: number;
  unitCost: number;
  offeredUnitCost: number;
  byCategory: Record<ResourceCategory, number>;
  lines: FccApuLine[];
}

export interface FccOverheadLine {
  group: string;
  description: string;
  basis: "DIAS_HABILES" | "MESES" | "GLOBAL" | "DIAS_PLAZO";
  quantity: number;
  participation: number;
  duration: number;
  unitCost: number;
  partial: number;
  isSupervision: boolean;
}

export interface FccData {
  company: CompanyProfile;
  /** Logo de la empresa ya preparado para el PDF (null o ausente: sin logo) */
  logo?: PdfImage | null;
  quote: {
    code: string;
    revision: string;
    title: string;
    discipline: string;
    currency: "PEN" | "USD";
    quoteDate: Date;
    validityDays: number;
    location: string | null;
    startDate: Date | null;
    endDate: Date | null;
    workingDays: number;
    /** Plazo declarado en días calendario; si falta se usa el del cronograma (días hábiles) */
    executionDays: number | null;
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
  rows: FccRow[];
  summary: BudgetSummary;
  applyIgv: boolean;
  overhead: {
    mode: "PORCENTAJE" | "DESAGREGADO";
    /** Supervisión llevada al costo directo (prorrateo) */
    prorated: boolean;
    supervision: number;
    fixed: number;
    variable: number;
    lines: FccOverheadLine[];
  };
  apus: FccApu[];
}

export type FccStamp =
  | { kind: "official"; number: string; contentHash: string; issuedAt: Date; issuedBy: string }
  | { kind: "preview"; watermark: string; issuedAt: Date };

export interface FccRenderOptions {
  /** Muestra suministro/servicio, detalle de GG y APU */
  breakdown: boolean;
  stamp: FccStamp;
}

// --- Formato -------------------------------------------------------------------

const money = new Intl.NumberFormat("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fixed = (dp: number) => new Intl.NumberFormat("es-PE", { minimumFractionDigits: dp, maximumFractionDigits: dp });
const q2 = fixed(2);
const q4 = fixed(4);
// Fechas @db.Date: medianoche UTC → se formatean en UTC para no restar un día
const dateFmt = new Intl.DateTimeFormat("es-PE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
const stampFmt = new Intl.DateTimeFormat("es-PE", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Lima",
});

const m = (v: number) => money.format(v);
const pct = (v: number) => `${q2.format(v * 100)} %`;
const date = (d: Date) => dateFmt.format(d);
const addDays = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000);

const BRAND: Rgb = [0.06, 0.24, 0.43];
const BRAND_SOFT: Rgb = [0.91, 0.94, 0.975];
const GROUP_FILL: Rgb = [0.945, 0.952, 0.965];
const WATERMARK: Rgb = [0.7, 0.08, 0.08];

const MARGIN = 36;
const HEADER = 80;
const FOOTER = 26;

const CATEGORY_LABEL: Record<ResourceCategory, string> = {
  MANO_DE_OBRA: "MANO DE OBRA",
  MATERIAL: "MATERIALES",
  EQUIPO_HERRAMIENTA: "EQUIPOS Y HERRAMIENTAS",
  SUBCONTRATO: "SUBCONTRATOS",
};
const CATEGORY_ORDER: ResourceCategory[] = ["MANO_DE_OBRA", "MATERIAL", "EQUIPO_HERRAMIENTA", "SUBCONTRATO"];
const BASIS_UNIT = { DIAS_HABILES: "Día", MESES: "Mes", GLOBAL: "Glb", DIAS_PLAZO: "Día" } as const;
const CURRENCY_PHRASE = { PEN: "soles (S/)", USD: "dólares americanos (US$)" } as const;
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

export const FCC_SECTIONS = {
  summary: "RESUMEN DE CANTIDADES Y COSTOS",
  detail: "FORMATO DE CANTIDADES Y COSTOS (FCC)",
  overhead: "DETALLE DE GASTOS GENERALES",
  apu: "ANÁLISIS DE PRECIOS UNITARIOS",
} as const;

/** Nombre de archivo legible: "FCC-26-0001 SAT-26-PE-0001 Rev C.pdf" */
export function fccFileName(code: string, revision: string, opts: { number?: string; breakdown: boolean }): string {
  return `${opts.number ? `${opts.number} ` : "FCC "}${code} Rev ${revision}${opts.breakdown ? " (desagregado)" : ""}.pdf`;
}

// --- Render --------------------------------------------------------------------

export function renderFccPdf(data: FccData, opts: FccRenderOptions): Buffer {
  const { quote, company, summary } = data;
  const sym = quote.currency === "PEN" ? "S/" : "US$";
  const pdf = new PdfWriter({
    title: `FCC ${quote.code} Rev ${quote.revision} - ${quote.title}`,
    author: company.legalName,
    subject: "Formato de Cantidades y Costos",
    keywords: opts.stamp.kind === "official" ? opts.stamp.number : "vista previa",
    creationDate: opts.stamp.issuedAt,
  });
  const c = new Composer(pdf, { margin: MARGIN, header: HEADER, footer: FOOTER });

  let sectionNo = 0;
  const heading = (text: string) => {
    sectionNo++;
    c.ensure(46);
    c.paragraph(`${sectionNo}. ${text}`, { font: "bold", size: 9.5, color: BRAND, leading: 1.25 });
    c.page.line(c.left, c.y, c.left + c.width, c.y, { color: RULE, width: 0.6 });
    c.space(5);
  };

  // 1. Resumen ------------------------------------------------------------------
  c.startSection(FCC_SECTIONS.summary, A4_PORTRAIT);
  projectBlock(c, data, true);

  heading("RESUMEN DE ACTIVIDADES");
  const top = data.rows.filter((r) => r.level === 0);
  const supplyTotal = top.reduce((s, r) => s + r.supply, 0);
  const cols: Column[] = opts.breakdown
    ? [
        { header: "Ítem", width: 50 },
        { header: "Actividad", width: 0 },
        { header: `Suministro (${sym})`, width: 84, align: "right" },
        { header: `Servicio (${sym})`, width: 84, align: "right" },
        { header: `Subtotal (${sym})`, width: 88, align: "right" },
      ]
    : [
        { header: "Ítem", width: 50 },
        { header: "Actividad", width: 0 },
        { header: `Subtotal (${sym})`, width: 100, align: "right" },
      ];
  c.table(
    cols,
    [
      ...top.map((r) => ({ cells: opts.breakdown ? [r.code, r.description, m(r.supply), m(r.service), m(r.total)] : [r.code, r.description, m(r.total)] })),
      {
        kind: "total" as const,
        cells: opts.breakdown
          ? ["", "COSTO DIRECTO", m(supplyTotal), m(summary.directCost - supplyTotal), m(summary.directCost)]
          : ["", "COSTO DIRECTO", m(summary.directCost)],
      },
    ],
    { headerFill: BRAND, totalFill: BRAND_SOFT },
  );
  if (opts.breakdown) {
    c.space(3);
    c.paragraph(
      `Suministro: materiales puestos en obra. Servicio: mano de obra, equipos y herramientas, subcontratos${data.overhead.prorated ? " y supervisión prorrateada" : ""}.`,
      { size: 7, color: MUTED, font: "italic" },
    );
  }
  c.space(10);

  // Hoja resumen de costos
  const sumRows: TableRow[] = [
    { cells: ["Costo directo", "", m(summary.directCost)] },
    { cells: ["Gastos generales", pct(summary.overheadPct), m(summary.overhead)] },
    { cells: ["Utilidad", pct(summary.utilityPct), m(summary.utility)] },
  ];
  if (summary.discount > 0) {
    const rate = summary.subtotalBeforeDiscount > 0 ? summary.discount / summary.subtotalBeforeDiscount : 0;
    sumRows.push({ cells: ["Descuento", pct(rate), `-${m(summary.discount)}`] });
  }
  sumRows.push({ kind: "subtotal", cells: ["Subtotal (valor de venta)", "", m(summary.subtotal)] });
  if (data.applyIgv) sumRows.push({ cells: ["IGV", pct(summary.igvRate), m(summary.tax)] });
  sumRows.push({ kind: "total", cells: [data.applyIgv ? "TOTAL" : "TOTAL (no incluye IGV)", sym, m(summary.total)] });
  const boxWidth = 290;
  c.ensure(sumRows.length * 16 + 40);
  c.table(
    [
      { header: "", width: 0 },
      { header: "", width: 56, align: "right" },
      { header: "", width: 96, align: "right" },
    ],
    sumRows,
    { header: false, size: 8.5, x: c.left + c.width - boxWidth, width: boxWidth, totalFill: BRAND },
  );
  c.space(6);
  c.paragraph(`SON: ${amountInWords(summary.total, quote.currency)}`, { font: "bold", size: 7.8 });
  c.space(10);

  if (quote.executionDays || quote.workingDays > 0) {
    heading("PLAZO DE EJECUCIÓN");
    const range = quote.startDate && quote.endDate ? `, del ${date(quote.startDate)} al ${date(quote.endDate)}` : "";
    const plazo = quote.executionDays ? `${countInWords(quote.executionDays)} días calendario` : `${countInWords(quote.workingDays)} días hábiles`;
    c.paragraph(`${plazo}${range}.`, { size: 8.5 });
    c.space(8);
  }

  if (quote.terms.scope?.trim()) {
    heading("ALCANCE");
    c.paragraph(quote.terms.scope.trim(), { size: 8.5, bullets: true });
    c.space(8);
  }

  const until = addDays(quote.quoteDate, quote.validityDays);
  const conditions: [string, string | null][] = [
    ["Forma de pago", quote.terms.paymentTerms],
    ["Plazo de entrega", quote.terms.deliveryTerms],
    ["Lugar de ejecución", quote.location],
    ["Validez de la oferta", `${countInWords(quote.validityDays)} días calendario, hasta el ${date(until)}.`],
    ["Garantía", quote.terms.warrantyTerms],
    [
      "Moneda",
      `Precios expresados en ${CURRENCY_PHRASE[quote.currency]}${data.applyIgv ? "; el IGV se detalla por separado" : "; no incluyen IGV"}.`,
    ],
    ["Exclusiones", quote.terms.exclusions],
    ["Observaciones", quote.terms.notes],
  ];
  heading("CONDICIONES COMERCIALES");
  c.table(
    [
      { header: "", width: 26, bold: true },
      { header: "", width: 118, bold: true },
      { header: "", width: 0 },
    ],
    conditions
      .filter(([, v]) => v?.trim())
      .map(([label, value], i) => ({ cells: [`${ROMAN[i] ?? i + 1}.`, `${label}:`, value!.trim()] })),
    { header: false, size: 8.3, rules: false, padY: 2.4 },
  );
  c.space(14);

  // Cierre y firma: el texto de cierre, el saludo y la firma van juntos en la misma hoja
  const closing =
    `${company.legalName} será respetuoso de todos los acuerdos que se tomen antes del inicio de obra. ` +
    "Sin otro particular por el momento, quedamos a su disposición para cualquier consulta adicional.";
  const closingLead = 8.5 * 1.35;
  const SIGNATURE_HEIGHT = 40 + 4 + 3 * 11;
  c.ensure(c.wrap(closing, c.width, "regular", 8.5).length * closingLead + 6 + closingLead + SIGNATURE_HEIGHT);
  c.paragraph(closing, { size: 8.5 });
  c.space(6);
  c.paragraph("Muy atentamente,", { size: 8.5 });
  const signer = company.signatoryName.trim()
    ? { name: company.signatoryName.trim(), title: company.signatoryTitle.trim() }
    : { name: quote.owner?.name ?? "", title: quote.owner?.title ?? "" };
  c.space(40);
  const sx = c.left + 4;
  c.page.line(sx, c.y, sx + 200, c.y, { color: INK, width: 0.6 });
  c.space(4);
  for (const [text, bold] of [[signer.name, true], [signer.title, false], [company.legalName, false]] as const) {
    if (!text) continue;
    c.page.text(sx, c.y + 8, text, { font: bold ? "bold" : "regular", size: 8.5, color: bold ? INK : MUTED });
    c.space(11);
  }

  // 2. Detalle de partidas ---------------------------------------------------------
  c.startSection(FCC_SECTIONS.detail, opts.breakdown ? A4_LANDSCAPE : A4_PORTRAIT);
  projectBlock(c, data, false);
  const detailCols: Column[] = opts.breakdown
    ? [
        { header: "Ítem", width: 56 },
        { header: "Descripción de partidas", width: 0 },
        { header: "Und.", width: 34, align: "center" },
        { header: "Cantidad", width: 58, align: "right" },
        { header: "Tarifa suministro", width: 68, align: "right" },
        { header: `Suministro (${sym})`, width: 76, align: "right" },
        { header: "Tarifa servicio", width: 68, align: "right" },
        { header: `Servicio (${sym})`, width: 76, align: "right" },
        { header: `Costo directo (${sym})`, width: 84, align: "right" },
      ]
    : [
        { header: "Ítem", width: 56 },
        { header: "Descripción de partidas", width: 0 },
        { header: "Und.", width: 34, align: "center" },
        { header: "Cantidad", width: 58, align: "right" },
        { header: "Precio unitario", width: 70, align: "right" },
        { header: `Total (${sym})`, width: 80, align: "right" },
      ];
  const detailRows: TableRow[] = data.rows.map((r) => {
    const indent = r.level * 8;
    if (r.itemType === "TITULO") {
      return {
        kind: "group",
        indent,
        cells: opts.breakdown
          ? [r.code, r.description, "", "", "", m(r.supply), "", m(r.service), m(r.total)]
          : [r.code, r.description, "", "", "", m(r.total)],
      };
    }
    return {
      indent,
      cells: opts.breakdown
        ? [r.code, r.description, r.unit ?? "", q2.format(r.quantity), m(r.supplyUnit), m(r.supply), m(r.serviceUnit), m(r.service), m(r.total)]
        : [r.code, r.description, r.unit ?? "", q2.format(r.quantity), m(r.unitPrice), m(r.total)],
    };
  });
  detailRows.push({
    kind: "total",
    cells: opts.breakdown
      ? ["", "COSTO DIRECTO", "", "", "", m(supplyTotal), "", m(summary.directCost - supplyTotal), m(summary.directCost)]
      : ["", "COSTO DIRECTO", "", "", "", m(summary.directCost)],
  });
  c.table(detailCols, detailRows, { headerFill: BRAND, groupFill: GROUP_FILL, totalFill: BRAND_SOFT, indentColumn: 1 });
  c.space(6);
  c.paragraph("Precios unitarios de costo directo; los gastos generales, la utilidad y el IGV se aplican en el resumen.", {
    size: 7,
    color: MUTED,
    font: "italic",
  });

  if (opts.breakdown) {
    // 3. Gastos generales ----------------------------------------------------------
    c.startSection(FCC_SECTIONS.overhead, A4_PORTRAIT);
    projectBlock(c, data, false);
    if (data.overhead.mode === "PORCENTAJE") {
      c.paragraph(
        `Los gastos generales se calculan como el ${pct(summary.overheadPct)} del costo directo: ${sym} ${m(summary.overhead)}.`,
        { size: 8.5 },
      );
    } else {
      const groups = [...new Set(data.overhead.lines.map((l) => l.group))].sort(
        (a, b) => Object.keys(OVERHEAD_GROUP_LABEL).indexOf(a) - Object.keys(OVERHEAD_GROUP_LABEL).indexOf(b),
      );
      const ggRows: TableRow[] = [];
      groups.forEach((g, gi) => {
        const lines = data.overhead.lines.filter((l) => l.group === g);
        ggRows.push({
          kind: "group",
          cells: [`${gi + 1}`, (OVERHEAD_GROUP_LABEL[g] ?? g).toUpperCase(), "", "", "", "", "", m(lines.reduce((s, l) => s + l.partial, 0))],
        });
        lines.forEach((l, k) =>
          ggRows.push({
            cells: [
              `${gi + 1}.${k + 1}`,
              `${l.description}${data.overhead.prorated && l.isSupervision ? " (prorrateado en partidas)" : ""}`,
              BASIS_UNIT[l.basis],
              `${q2.format(l.participation * 100)} %`,
              q2.format(l.quantity),
              q2.format(l.duration),
              m(l.unitCost),
              m(l.partial),
            ],
          }),
        );
      });
      ggRows.push({ ruleAbove: true, cells: ["", "Gastos generales fijos", "", "", "", "", "", m(data.overhead.fixed)] });
      ggRows.push({ cells: ["", "Gastos generales variables", "", "", "", "", "", m(data.overhead.variable)] });
      if (data.overhead.prorated && data.overhead.supervision > 0) {
        ggRows.push({ cells: ["", "Supervisión trasladada al costo directo", "", "", "", "", "", `-${m(data.overhead.supervision)}`] });
      }
      ggRows.push({ kind: "total", cells: ["", "TOTAL GASTOS GENERALES", "", "", "", "", sym, m(summary.overhead)] });
      ggRows.push({ kind: "note", cells: ["", `Incidencia sobre el costo directo: ${pct(summary.overheadPct)}`] });
      c.table(
        [
          { header: "Ítem", width: 32 },
          { header: "Descripción", width: 0 },
          { header: "Und.", width: 30, align: "center" },
          { header: "Incidencia", width: 50, align: "right" },
          { header: "N° elem.", width: 44, align: "right" },
          { header: "Cantidad", width: 48, align: "right" },
          { header: "Unitario", width: 62, align: "right" },
          { header: `Parcial (${sym})`, width: 70, align: "right" },
        ],
        ggRows,
        { headerFill: BRAND, groupFill: GROUP_FILL, totalFill: BRAND_SOFT },
      );
    }

    // 4. APU -----------------------------------------------------------------------
    if (data.apus.length) {
      c.startSection(FCC_SECTIONS.apu, A4_PORTRAIT);
      projectBlock(c, data, false);
      for (const apu of data.apus) {
        const unit = apu.unit ?? "und";
        c.ensure(96);
        c.table(
          [
            { header: "", width: 56, bold: true },
            { header: "", width: 0 },
            { header: "", width: 150, align: "right", bold: true },
          ],
          [
            { kind: "group", fill: BRAND_SOFT, cells: [apu.code, apu.description, `CU ${sym} ${m(apu.unitCost)} / ${unit}`] },
            {
              fill: BRAND_SOFT,
              cells: [
                "",
                `Rendimiento: ${q2.format(apu.dailyOutput)} ${unit}/día  ·  Jornada: ${q2.format(apu.dailyHours)} h  ·  Metrado: ${q2.format(apu.quantity)} ${unit}`,
                "",
              ],
            },
          ],
          { header: false, size: 8, rules: false, padY: 2.2 },
        );
        const lines: TableRow[] = [];
        for (const cat of CATEGORY_ORDER) {
          const items = apu.lines.filter((l) => l.category === cat);
          if (!items.length) continue;
          lines.push({ kind: "group", cells: ["", CATEGORY_LABEL[cat], "", "", "", "", m(apu.byCategory[cat])] });
          for (const l of items) {
            lines.push({
              cells: [
                l.code,
                l.name,
                l.unit,
                l.crew != null ? q2.format(l.crew) : "",
                l.mode === "PORCENTAJE" ? `${q2.format(l.quantity * 100)} %` : q4.format(l.quantity),
                m(l.unitPrice),
                m(l.partial),
              ],
            });
          }
        }
        lines.push({ kind: "subtotal", cells: ["", "COSTO UNITARIO DIRECTO", "", "", "", "", m(apu.unitCost)] });
        if (Math.abs(apu.offeredUnitCost - apu.unitCost) >= 0.005) {
          lines.push({ cells: ["", "Supervisión prorrateada", "", "", "", "", m(apu.offeredUnitCost - apu.unitCost)] });
          lines.push({ kind: "subtotal", cells: ["", "PRECIO UNITARIO OFERTADO", "", "", "", "", m(apu.offeredUnitCost)] });
        }
        c.table(
          [
            { header: "Código", width: 50 },
            { header: "Descripción", width: 0 },
            { header: "Und.", width: 34, align: "center" },
            { header: "Cuadrilla", width: 46, align: "right" },
            { header: "Cantidad", width: 56, align: "right" },
            { header: `Precio (${sym})`, width: 60, align: "right" },
            { header: `Parcial (${sym})`, width: 64, align: "right" },
          ],
          lines,
          { headerFill: INK, groupFill: GROUP_FILL, size: 7.6 },
        );
        c.space(12);
      }
    }
  }

  const logo = data.logo ? pdf.addImage(data.logo) : null;
  c.finish((entry, i, total) => decoratePage(entry, i, total, data, opts.stamp, logo));
  return pdf.toBuffer();
}

// --- Piezas ----------------------------------------------------------------------

function projectBlock(c: Composer, data: FccData, full: boolean) {
  const q = data.quote;
  const left: [string, string][] = [
    ["PROYECTO", q.title],
    ["CLIENTE", q.client.name],
  ];
  const right: [string, string][] = [
    ["DISCIPLINA", q.discipline],
    ["MONEDA", CURRENCY_LABEL[q.currency]],
  ];
  if (full) {
    left.push(["RUC", [q.client.ruc, q.client.address].filter(Boolean).join("  ·  ")]);
    left.push(["ÁREA / LUGAR", q.location ?? "—"]);
    if (q.contact) left.push(["ATENCIÓN", [q.contact.name, q.contact.position].filter(Boolean).join(" — ")]);
    right.push(["PLAZO", q.executionDays ? `${q.executionDays} días calendario` : q.workingDays > 0 ? `${q.workingDays} días hábiles` : "—"]);
    right.push(["VALIDEZ", `${q.validityDays} días`]);
    if (q.startDate) right.push(["INICIO", date(q.startDate)]);
  }
  const rows: TableRow[] = [];
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    rows.push({ cells: [left[i]?.[0] ?? "", left[i]?.[1] ?? "", right[i]?.[0] ?? "", right[i]?.[1] ?? ""] });
  }
  c.table(
    [
      { header: "", width: 70, label: true },
      { header: "", width: 0 },
      { header: "", width: 64, label: true },
      { header: "", width: 128 },
    ],
    rows,
    { header: false, size: 8, rules: false, boxed: true, padY: 2.2 },
  );
  c.space(12);
}

/** Logo en la cabecera: caja máxima (pt) */
const LOGO_MAX_W = 128;
const LOGO_MAX_H = 38;
const LOGO_TOP = 7;
const DETAIL_SEP = "   ·   ";

/** Agrupa segmentos en líneas que caben en `width` (sin partir un segmento si cabe entero). */
function packLine(segments: string[], width: number, size: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const seg of segments) {
    const candidate = line ? `${line}${DETAIL_SEP}${seg}` : seg;
    if (measure(candidate, "regular", size) <= width) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    const parts = wrapText(seg, width, "regular", size);
    lines.push(...parts.slice(0, -1));
    line = parts.at(-1) ?? "";
  }
  if (line) lines.push(line);
  return lines;
}

const MAX_DETAIL_LINES = 3;

/**
 * Datos de contacto en ≤ 3 líneas: identidad (RUC, dirección) y contacto
 * (teléfono, correo, web). Si no caben, primero se reduce un poco la letra,
 * luego se reparten en otro orden (dirección primero), después se omite la web
 * y, como último recurso, se recorta la última línea.
 */
function detailLines(company: CompanyProfile, width: number): { lines: string[]; size: number } {
  const ruc = company.ruc && `RUC ${company.ruc}`;
  const phone = company.phone && `Tel. ${company.phone}`;
  const id = [ruc, company.address].filter(Boolean);
  const contact = [phone, company.email].filter(Boolean);
  const full = [...contact, company.website].filter(Boolean);
  const attempts: [() => string[], number][] = [
    [() => [...packLine(id, width, 7.2), ...packLine(full, width, 7.2)], 7.2],
    [() => [...packLine(id, width, 6.6), ...packLine(full, width, 6.6)], 6.6],
    [() => packLine([company.address, ruc, phone, company.email, company.website].filter(Boolean), width, 6.6), 6.6],
    [() => [...packLine(id, width, 6.6), ...packLine(contact, width, 6.6)], 6.6],
  ];
  for (const [build, size] of attempts) {
    const lines = build();
    if (lines.length <= MAX_DETAIL_LINES) return { lines, size };
  }
  const size = 6.6;
  const lines = [...packLine(id, width, size), ...packLine(contact, width, size)];
  const last = ellipsize(lines.slice(MAX_DETAIL_LINES - 1).join(DETAIL_SEP), width, "regular", size);
  return { lines: [...lines.slice(0, MAX_DETAIL_LINES - 1), last], size };
}

function decoratePage(entry: PageEntry, index: number, total: number, data: FccData, stamp: FccStamp, logo: ImageHandle | null) {
  const { page, section } = entry;
  const { company, quote } = data;
  const W = page.size.width;
  const H = page.size.height;
  const x0 = MARGIN;
  const right = W - MARGIN;
  const top = MARGIN - 8;
  const bw = 172;
  const bx = right - bw;

  // Cabecera: logo (si hay) y, a su derecha, razón social y datos de contacto
  page.rect(x0, top, right - x0, 3, { fill: BRAND });
  let textX = x0;
  if (logo) {
    const scale = Math.min(LOGO_MAX_W / logo.width, LOGO_MAX_H / logo.height);
    const lw = logo.width * scale;
    const lh = logo.height * scale;
    page.image(logo, x0, top + LOGO_TOP + (LOGO_MAX_H - lh) / 2, lw, lh);
    textX = x0 + lw + 12;
  }
  const textW = bx - 14 - textX;
  // Con logo, la razón social va como primera línea del bloque (el logo ya es la marca)
  const nameSize = logo ? 9.5 : 13;
  const name = ellipsize(company.legalName, textW, "bold", nameSize);
  page.text(textX, top + (logo ? 17 : 20), name, { font: "bold", size: nameSize, color: logo ? INK : BRAND });
  const details = detailLines(company, textW);
  const firstDetail = logo ? 28 : 31;
  details.lines.forEach((line, i) => page.text(textX, top + firstDetail + i * 9, line, { size: details.size, color: MUTED }));
  if (company.area) page.text(x0, top + 59, company.area.toUpperCase(), { font: "bold", size: 7.2, color: BRAND });
  page.text(x0, top + 71, section, { font: "bold", size: 10.5, color: INK });

  const by = top + 9;
  const rh = 14;
  const box: [string, string][] = [
    ["Documento", quote.code],
    ["Revisión", quote.revision],
    ["Fecha", date(quote.quoteDate)],
    ["Hoja", `${index + 1} de ${total}`],
  ];
  page.rect(bx, by, bw, rh * box.length, { stroke: RULE, lineWidth: 0.6 });
  page.line(bx + 58, by, bx + 58, by + rh * box.length, { color: RULE, width: 0.4 });
  box.forEach(([k, v], i) => {
    if (i) page.line(bx, by + i * rh, bx + bw, by + i * rh, { color: RULE, width: 0.4 });
    page.text(bx + 6, by + i * rh + 9.8, k, { size: 7.2, color: MUTED });
    page.text(bx + 64, by + i * rh + 9.8, v, { font: "bold", size: 8, color: INK });
  });
  page.line(x0, top + 78, right, top + 78, { color: INK, width: 0.8 });

  // Pie
  const fy = H - MARGIN - 12;
  page.line(x0, fy, right, fy, { color: RULE, width: 0.5 });
  const leftText =
    stamp.kind === "official"
      ? `FCC N° ${stamp.number}  ·  Emitido el ${stampFmt.format(stamp.issuedAt)} por ${stamp.issuedBy}`
      : "VISTA PREVIA  ·  Documento no registrado: no válido para enviar al cliente";
  const rightText =
    stamp.kind === "official"
      ? `Huella del presupuesto aprobado: ${stamp.contentHash.slice(0, 16)}`
      : `Generado el ${stampFmt.format(stamp.issuedAt)}`;
  page.text(x0, fy + 10, leftText, { size: 6.8, color: stamp.kind === "official" ? MUTED : WATERMARK, font: stamp.kind === "official" ? "regular" : "bold" });
  page.text(right - measure(rightText, "regular", 6.8), fy + 10, rightText, { size: 6.8, color: MUTED });

  if (stamp.kind === "preview") {
    const size = W > H ? 110 : 92;
    page.watermark(stamp.watermark, { size, color: WATERMARK, widthPt: measure(stamp.watermark, "bold", size) });
  }
}
