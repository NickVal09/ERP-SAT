/**
 * Escritor PDF 1.4 mínimo y sin dependencias: páginas de distinto tamaño,
 * texto con las fuentes estándar, rectángulos, líneas, imágenes (con máscara
 * alfa) y una marca de agua semitransparente. Los contenidos van comprimidos
 * (FlateDecode).
 *
 * Coordenadas "de pantalla": origen arriba a la izquierda, y hacia abajo, en
 * puntos (1/72"). La conversión al sistema PDF (origen abajo) se hace aquí.
 */
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { FONT_RESOURCES, toWinAnsi, type FontKey } from "./fonts";
import type { PdfImage } from "./image";

/** Imagen registrada en el documento (un solo XObject compartido por todas las hojas). */
export interface ImageHandle {
  readonly name: string;
  /** Tamaño en píxeles (para conservar la proporción) */
  readonly width: number;
  readonly height: number;
}

export type Rgb = readonly [number, number, number];

export interface PageSize {
  width: number;
  height: number;
}

export const A4_PORTRAIT: PageSize = { width: 595.28, height: 841.89 };
export const A4_LANDSCAPE: PageSize = { width: 841.89, height: 595.28 };

const BLACK: Rgb = [0, 0, 0];

const n = (v: number) => String(Math.round(v * 100) / 100);
const color = (c: Rgb) => c.map((x) => n(x)).join(" ");
const hex = (bytes: number[]) => Buffer.from(bytes).toString("hex").toUpperCase();

export interface TextStyle {
  font?: FontKey;
  size?: number;
  color?: Rgb;
}

export class PdfPage {
  readonly ops: string[] = [];

  constructor(readonly size: PageSize) {}

  private y(top: number) {
    return this.size.height - top;
  }

  /** Texto en (x, línea base medida desde arriba). */
  text(x: number, baseline: number, text: string, style: TextStyle = {}) {
    const bytes = toWinAnsi(text);
    if (bytes.length === 0) return;
    const font = FONT_RESOURCES[style.font ?? "regular"].id;
    this.ops.push(
      `BT /${font} ${n(style.size ?? 9)} Tf ${color(style.color ?? BLACK)} rg 1 0 0 1 ${n(x)} ${n(this.y(baseline))} Tm <${hex(bytes)}> Tj ET`,
    );
  }

  rect(x: number, top: number, width: number, height: number, opts: { fill?: Rgb; stroke?: Rgb; lineWidth?: number }) {
    if (!opts.fill && !opts.stroke) return;
    const paint = opts.fill && opts.stroke ? "B" : opts.fill ? "f" : "S";
    this.ops.push(
      [
        "q",
        opts.fill ? `${color(opts.fill)} rg` : "",
        opts.stroke ? `${color(opts.stroke)} RG ${n(opts.lineWidth ?? 0.5)} w` : "",
        `${n(x)} ${n(this.y(top + height))} ${n(width)} ${n(height)} re ${paint} Q`,
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  /** Imagen en el rectángulo (x, top, ancho, alto). */
  image(img: ImageHandle, x: number, top: number, width: number, height: number) {
    this.ops.push(`q ${n(width)} 0 0 ${n(height)} ${n(x)} ${n(this.y(top + height))} cm /${img.name} Do Q`);
  }

  line(x1: number, y1: number, x2: number, y2: number, opts: { color?: Rgb; width?: number } = {}) {
    this.ops.push(
      `q ${color(opts.color ?? BLACK)} RG ${n(opts.width ?? 0.5)} w ${n(x1)} ${n(this.y(y1))} m ${n(x2)} ${n(this.y(y2))} l S Q`,
    );
  }

  /** Texto girado y semitransparente centrado en la página (marca de agua). */
  watermark(text: string, style: { size: number; color: Rgb; widthPt: number }) {
    const bytes = toWinAnsi(text);
    const angle = Math.atan2(this.size.height, this.size.width);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    // Centro de la página menos medio texto a lo largo de la diagonal
    const cx = this.size.width / 2 - (style.widthPt / 2) * cos + (style.size / 3) * sin;
    const cy = this.size.height / 2 - (style.widthPt / 2) * sin - (style.size / 3) * cos;
    this.ops.push(
      `q /GS1 gs BT /${FONT_RESOURCES.bold.id} ${n(style.size)} Tf ${color(style.color)} rg ${cos.toFixed(4)} ${sin.toFixed(4)} ${(-sin).toFixed(4)} ${cos.toFixed(4)} ${n(cx)} ${n(cy)} Tm <${hex(bytes)}> Tj ET Q`,
    );
  }
}

export interface PdfInfo {
  title: string;
  author: string;
  subject?: string;
  keywords?: string;
  creationDate: Date;
}

/** Cadena de texto PDF en UTF-16BE (metadatos con tildes). */
function pdfText(s: string): string {
  const buf = Buffer.from(s, "utf16le");
  for (let i = 0; i + 1 < buf.length; i += 2) {
    const a = buf[i]!;
    buf[i] = buf[i + 1]!;
    buf[i + 1] = a;
  }
  return `<FEFF${buf.toString("hex").toUpperCase()}>`;
}

/** D:AAAAMMDDHHmmSS-05'00' (hora de Lima). */
function pdfDate(d: Date): string {
  const lima = new Date(d.getTime() - 5 * 3600_000);
  const p = (x: number) => String(x).padStart(2, "0");
  return `D:${lima.getUTCFullYear()}${p(lima.getUTCMonth() + 1)}${p(lima.getUTCDate())}${p(lima.getUTCHours())}${p(lima.getUTCMinutes())}${p(lima.getUTCSeconds())}-05'00'`;
}

export class PdfWriter {
  readonly pages: PdfPage[] = [];
  private readonly images: { handle: ImageHandle; image: PdfImage }[] = [];

  constructor(private readonly info: PdfInfo) {}

  addPage(size: PageSize = A4_PORTRAIT): PdfPage {
    const page = new PdfPage(size);
    this.pages.push(page);
    return page;
  }

  addImage(image: PdfImage): ImageHandle {
    const handle = { name: `Im${this.images.length + 1}`, width: image.width, height: image.height };
    this.images.push({ handle, image });
    return handle;
  }

  toBuffer(): Buffer {
    const chunks: Buffer[] = [];
    const offsets: number[] = [];
    let length = 0;
    const push = (b: Buffer | string) => {
      const buf = typeof b === "string" ? Buffer.from(b, "latin1") : b;
      chunks.push(buf);
      length += buf.length;
    };
    const object = (num: number, dict: string, stream?: Buffer) => {
      offsets[num] = length;
      if (stream) {
        push(`${num} 0 obj\n<< ${dict} /Length ${stream.length} >>\nstream\n`);
        push(stream);
        push("\nendstream\nendobj\n");
      } else {
        push(`${num} 0 obj\n${dict}\nendobj\n`);
      }
    };

    // 1 catálogo · 2 árbol de páginas · 3-5 fuentes · 6 transparencia · 7 info · 8+ páginas y contenidos
    // · al final, imágenes (y su máscara alfa)
    const fontKeys = Object.keys(FONT_RESOURCES) as FontKey[];
    const fontObj = (i: number) => 3 + i;
    const pageObj = (i: number) => 8 + i * 2;
    let next = 8 + this.pages.length * 2;
    const imageObjs = this.images.map(({ image }) => ({ obj: next++, smask: image.alpha ? next++ : null }));
    const total = next - 1;

    push("%PDF-1.4\n");
    push(Buffer.from([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    object(1, "<< /Type /Catalog /Pages 2 0 R >>");
    object(2, `<< /Type /Pages /Kids [${this.pages.map((_, i) => `${pageObj(i)} 0 R`).join(" ")}] /Count ${this.pages.length} >>`);
    fontKeys.forEach((k, i) =>
      object(fontObj(i), `<< /Type /Font /Subtype /Type1 /BaseFont /${FONT_RESOURCES[k].baseFont} /Encoding /WinAnsiEncoding >>`),
    );
    object(6, "<< /Type /ExtGState /ca 0.09 /CA 0.09 >>");
    const meta = [
      `/Title ${pdfText(this.info.title)}`,
      `/Author ${pdfText(this.info.author)}`,
      this.info.subject ? `/Subject ${pdfText(this.info.subject)}` : "",
      this.info.keywords ? `/Keywords ${pdfText(this.info.keywords)}` : "",
      `/Creator ${pdfText("ERP SAT")}`,
      `/Producer ${pdfText("ERP SAT · generador PDF interno")}`,
      `/CreationDate (${pdfDate(this.info.creationDate)})`,
    ];
    object(7, `<< ${meta.filter(Boolean).join(" ")} >>`);

    const fonts = fontKeys.map((k, i) => `/${FONT_RESOURCES[k].id} ${fontObj(i)} 0 R`).join(" ");
    const xobjects = this.images.length
      ? ` /XObject << ${this.images.map(({ handle }, i) => `/${handle.name} ${imageObjs[i]!.obj} 0 R`).join(" ")} >>`
      : "";
    this.pages.forEach((page, i) => {
      object(
        pageObj(i),
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(page.size.width)} ${n(page.size.height)}] ` +
          `/Resources << /Font << ${fonts} >> /ExtGState << /GS1 6 0 R >>${xobjects} >> /Contents ${pageObj(i) + 1} 0 R >>`,
      );
      object(pageObj(i) + 1, "/Filter /FlateDecode", deflateSync(Buffer.from(page.ops.join("\n"), "latin1")));
    });
    this.images.forEach(({ image }, i) => {
      const { obj, smask } = imageObjs[i]!;
      const size = `/Width ${image.width} /Height ${image.height} /BitsPerComponent 8`;
      object(
        obj,
        `/Type /XObject /Subtype /Image ${size} /ColorSpace /${image.colorSpace} /Filter /${image.filter} /Interpolate true` +
          (smask ? ` /SMask ${smask} 0 R` : ""),
        image.data,
      );
      if (smask && image.alpha) {
        object(smask, `/Type /XObject /Subtype /Image ${size} /ColorSpace /DeviceGray /Filter /FlateDecode /Interpolate true`, image.alpha);
      }
    });

    const xref = length;
    const id = createHash("md5").update(`${this.info.title}|${this.info.creationDate.toISOString()}|${length}`).digest("hex").toUpperCase();
    push(`xref\n0 ${total + 1}\n0000000000 65535 f \n`);
    for (let i = 1; i <= total; i++) push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
    push(`trailer\n<< /Size ${total + 1} /Root 1 0 R /Info 7 0 R /ID [<${id}> <${id}>] >>\nstartxref\n${xref}\n%%EOF\n`);
    return Buffer.concat(chunks);
  }
}
