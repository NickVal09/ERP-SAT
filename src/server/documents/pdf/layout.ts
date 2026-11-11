/**
 * Maquetación en flujo sobre PdfWriter: cursor vertical, saltos de página,
 * párrafos con ajuste de línea y tablas que repiten la cabecera al partirse.
 * La cabecera y el pie de cada página se dibujan al final (cuando ya se sabe
 * el total de hojas) con `finish()`.
 */
import { bytesWidth, toWinAnsi, type FontKey } from "./fonts";
import { A4_PORTRAIT, type PageSize, type PdfPage, type PdfWriter, type Rgb } from "./writer";

export const INK: Rgb = [0.11, 0.13, 0.16];
export const MUTED: Rgb = [0.38, 0.41, 0.46];
export const RULE: Rgb = [0.82, 0.84, 0.87];
export const WHITE: Rgb = [1, 1, 1];

export interface Frame {
  margin: number;
  /** Alto reservado arriba para la cabecera de página */
  header: number;
  /** Alto reservado abajo para el pie */
  footer: number;
}

export interface PageEntry {
  page: PdfPage;
  section: string;
}

export type Align = "left" | "right" | "center";

export interface Column {
  header: string;
  /** Ancho en puntos; 0 = ocupa el espacio restante (una sola columna flexible) */
  width: number;
  align?: Align;
  /** Columna de rótulo (negrita gris pequeña), para bloques clave/valor */
  label?: boolean;
  /** Texto en negrita en todas las filas */
  bold?: boolean;
}

export type RowKind = "normal" | "group" | "subtotal" | "total" | "note";

export interface TableRow {
  cells: (string | null | undefined)[];
  kind?: RowKind;
  /** Sangría (pt) de la columna `indentColumn` */
  indent?: number;
  fill?: Rgb;
  /** Raya de separación encima de la fila (sin negrita) */
  ruleAbove?: boolean;
}

export interface TableOptions {
  size?: number;
  header?: boolean;
  headerFill?: Rgb;
  groupFill?: Rgb;
  totalFill?: Rgb;
  x?: number;
  width?: number;
  indentColumn?: number;
  /** Bordes horizontales entre filas */
  rules?: boolean;
  /** Recuadro exterior (bloques de datos) */
  boxed?: boolean;
  padY?: number;
}

export interface ParagraphOptions {
  font?: FontKey;
  size?: number;
  color?: Rgb;
  indent?: number;
  width?: number;
  align?: Align;
  /** Interlineado como múltiplo del tamaño */
  leading?: number;
  /** Viñeta para líneas que empiezan con "-", "•" o "*" */
  bullets?: boolean;
}

const BULLET = /^\s*[-•*·]\s+/;

export class Composer {
  page!: PdfPage;
  y = 0;
  section = "";
  readonly pages: PageEntry[] = [];
  private size: PageSize = A4_PORTRAIT;

  constructor(
    readonly pdf: PdfWriter,
    readonly frame: Frame,
  ) {}

  get left() {
    return this.frame.margin;
  }
  get width() {
    return this.page.size.width - this.frame.margin * 2;
  }
  get bottom() {
    return this.page.size.height - this.frame.margin - this.frame.footer;
  }
  get remaining() {
    return this.bottom - this.y;
  }

  newPage(size: PageSize = this.size) {
    this.size = size;
    this.page = this.pdf.addPage(size);
    this.pages.push({ page: this.page, section: this.section });
    this.y = this.frame.margin + this.frame.header;
  }

  /** Nueva sección: siempre en hoja nueva, con su título en la cabecera. */
  startSection(title: string, size: PageSize = this.size) {
    this.section = title;
    this.newPage(size);
  }

  ensure(height: number) {
    if (this.y + height > this.bottom) this.newPage();
  }

  space(h: number) {
    this.y += h;
  }

  /** Parte un texto en líneas que caben en `width` (respeta los saltos de línea). */
  wrap(text: string, width: number, font: FontKey, size: number): string[] {
    return wrapText(text, width, font, size);
  }

  paragraph(text: string, opts: ParagraphOptions = {}) {
    const size = opts.size ?? 9;
    const font = opts.font ?? "regular";
    const lh = size * (opts.leading ?? 1.35);
    const x0 = this.left + (opts.indent ?? 0);
    const width = (opts.width ?? this.width) - (opts.indent ?? 0);
    for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
      const bullet = opts.bullets && BULLET.test(raw);
      const body = bullet ? raw.replace(BULLET, "") : raw;
      const offset = bullet ? 10 : 0;
      const lines = body.trim() === "" ? [""] : this.wrap(body, width - offset, font, size);
      lines.forEach((line, i) => {
        this.ensure(lh);
        const baseline = this.y + size * 0.95;
        if (bullet && i === 0) this.page.text(x0 + 2, baseline, "•", { font, size, color: opts.color ?? INK });
        const w = measure(line, font, size);
        const x =
          opts.align === "right" ? x0 + width - w : opts.align === "center" ? x0 + (width - w) / 2 : x0 + offset;
        this.page.text(x, baseline, line, { font, size, color: opts.color ?? INK });
        this.y += lh;
      });
    }
  }

  table(columns: Column[], rows: TableRow[], opts: TableOptions = {}) {
    const size = opts.size ?? 8;
    const lh = size * 1.22;
    const padX = 3.5;
    const padY = opts.padY ?? 2.8;
    const x0 = opts.x ?? this.left;
    const totalWidth = opts.width ?? this.width;
    const fixed = columns.reduce((s, c) => s + c.width, 0);
    const widths = columns.map((c) => (c.width === 0 ? Math.max(40, totalWidth - fixed) : c.width));
    const xs = widths.map((_, i) => x0 + widths.slice(0, i).reduce((s, w) => s + w, 0));
    const showHeader = opts.header ?? true;
    const headerFill = opts.headerFill ?? INK;

    const fontFor = (row: TableRow, col: number): FontKey =>
      columns[col]?.label || columns[col]?.bold || (row.kind && row.kind !== "normal" && row.kind !== "note")
        ? "bold"
        : row.kind === "note"
          ? "italic"
          : "regular";
    const sizeFor = (col: number) => (columns[col]?.label ? size - 0.8 : size);
    const layoutRow = (row: TableRow) => {
      const lines = columns.map((c, i) => {
        const text = row.cells[i];
        if (text == null || text === "") return [] as string[];
        const indent = i === (opts.indentColumn ?? -1) ? (row.indent ?? 0) : 0;
        return this.wrap(text, widths[i]! - padX * 2 - indent, fontFor(row, i), sizeFor(i));
      });
      const height = Math.max(1, ...lines.map((l) => l.length)) * lh + padY * 2;
      return { lines, height };
    };

    const headerLines = columns.map((c, i) => this.wrap(c.header, widths[i]! - padX * 2, "bold", size - 0.5));
    const headerHeight = showHeader ? Math.max(1, ...headerLines.map((l) => l.length)) * lh + padY * 2 : 0;
    const drawHeader = () => {
      if (!showHeader) return;
      this.page.rect(x0, this.y, totalWidth, headerHeight, { fill: headerFill });
      headerLines.forEach((lines, i) =>
        lines.forEach((line, k) => {
          const w = measure(line, "bold", size - 0.5);
          const align = columns[i]!.align ?? "left";
          const x = align === "right" ? xs[i]! + widths[i]! - padX - w : align === "center" ? xs[i]! + (widths[i]! - w) / 2 : xs[i]! + padX;
          this.page.text(x, this.y + padY + (size - 0.5) * 0.85 + k * lh, line, { font: "bold", size: size - 0.5, color: WHITE });
        }),
      );
      this.y += headerHeight;
    };

    const laid = rows.map(layoutRow);
    let boxTop = this.y;
    this.ensure(headerHeight + (laid[0]?.height ?? 0));
    boxTop = this.y;
    drawHeader();

    const closeBox = () => {
      if (opts.boxed) this.page.rect(x0, boxTop, totalWidth, this.y - boxTop, { stroke: RULE, lineWidth: 0.6 });
    };

    rows.forEach((row, r) => {
      const { lines, height } = laid[r]!;
      // Un título de grupo no queda solo al pie de la hoja
      const keep = row.kind === "group" && laid[r + 1] ? laid[r + 1]!.height : 0;
      if (this.y + height + keep > this.bottom) {
        closeBox();
        this.newPage();
        boxTop = this.y;
        drawHeader();
      }
      const fill =
        row.fill ?? (row.kind === "group" ? opts.groupFill : row.kind === "total" ? opts.totalFill : undefined);
      if (fill) this.page.rect(x0, this.y, totalWidth, height, { fill });
      const onDark = row.kind === "total" && opts.totalFill && luminance(opts.totalFill) < 0.5;
      if (row.kind === "subtotal" || row.kind === "total" || row.ruleAbove) this.page.line(x0, this.y, x0 + totalWidth, this.y, { color: INK, width: 0.7 });

      lines.forEach((cellLines, i) => {
        const col = columns[i]!;
        const font = fontFor(row, i);
        const fs = sizeFor(i);
        const indent = i === (opts.indentColumn ?? -1) ? (row.indent ?? 0) : 0;
        const colour = onDark ? WHITE : col.label || row.kind === "note" ? MUTED : INK;
        cellLines.forEach((line, k) => {
          const w = measure(line, font, fs);
          const align = col.align ?? "left";
          const x =
            align === "right" ? xs[i]! + widths[i]! - padX - w : align === "center" ? xs[i]! + (widths[i]! - w) / 2 : xs[i]! + padX + indent;
          this.page.text(x, this.y + padY + fs * 0.85 + k * lh, line, { font, size: fs, color: colour });
        });
      });
      this.y += height;
      if (opts.rules ?? true) this.page.line(x0, this.y, x0 + totalWidth, this.y, { color: RULE, width: 0.4 });
    });
    closeBox();
  }

  /** Dibuja cabecera y pie de cada hoja (n° de hoja / total). */
  finish(draw: (entry: PageEntry, index: number, total: number) => void) {
    this.pages.forEach((entry, i) => draw(entry, i, this.pages.length));
  }
}

function measure(text: string, font: FontKey, size: number) {
  return bytesWidth(toWinAnsi(text), font, size);
}

/** Parte un texto en líneas que caben en `width` (respeta los saltos de línea). */
export function wrapText(text: string, width: number, font: FontKey, size: number): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\r\n?/g, "\n").split("\n")) {
    const words = para.split(/ +/).filter((w, i) => w !== "" || i === 0);
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate, font, size) <= width) {
        line = candidate;
        continue;
      }
      if (line) out.push(line);
      // Palabra más larga que la línea: se corta por caracteres
      let rest = word;
      while (measure(rest, font, size) > width && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && measure(rest.slice(0, cut), font, size) > width) cut--;
        out.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    out.push(line);
  }
  return out;
}

/** Recorta con "…" lo que no cabe en `width`. */
export function ellipsize(text: string, width: number, font: FontKey, size: number): string {
  if (measure(text, font, size) <= width) return text;
  let cut = text.length;
  while (cut > 1 && measure(`${text.slice(0, cut).trimEnd()}…`, font, size) > width) cut--;
  return `${text.slice(0, cut).trimEnd()}…`;
}

function luminance([r, g, b]: Rgb) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export { measure };
