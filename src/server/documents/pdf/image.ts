/**
 * Imágenes para el PDF (logo de la empresa), sin dependencias:
 *  - JPEG: se incrusta tal cual (DCTDecode); solo se leen tamaño y canales.
 *  - PNG: se decodifica (todas las profundidades y tipos de color, entrelazado
 *    Adam7, paleta y transparencia tRNS), se separa el canal alfa como /SMask
 *    y se reduce al tamaño útil para no engordar cada FCC.
 */
import { deflateSync, inflateSync } from "node:zlib";

export type ImageFormat = "png" | "jpeg";

export const IMAGE_MIME: Record<ImageFormat, string> = { png: "image/png", jpeg: "image/jpeg" };

/** Imagen lista para un XObject del PDF (8 bits por componente). */
export interface PdfImage {
  width: number;
  height: number;
  colorSpace: "DeviceRGB" | "DeviceGray";
  filter: "DCTDecode" | "FlateDecode";
  data: Buffer;
  /** Canal alfa en escala de grises, FlateDecode (→ /SMask); null si es opaca */
  alpha: Buffer | null;
}

/** Imagen decodificada: color de 1 (gris) o 3 (RGB) canales, alfa opcional. */
export interface Raster {
  width: number;
  height: number;
  channels: 1 | 3;
  color: Uint8Array;
  alpha: Uint8Array | null;
}

/** Error con un mensaje que se puede mostrar al usuario tal cual. */
export class ImageError extends Error {
  override name = "ImageError";
}

const MAX_SIDE = 6000;
const MAX_PIXELS = 16_000_000;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function sniffImage(bytes: Uint8Array): ImageFormat | null {
  if (bytes.length >= 8 && PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  return null;
}

function checkSize(width: number, height: number) {
  if (width < 1 || height < 1) throw new ImageError("La imagen no tiene dimensiones válidas.");
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw new ImageError(`La imagen es demasiado grande (${width} × ${height} px); use una de hasta ${MAX_SIDE} px por lado.`);
  }
}

// --- JPEG ---------------------------------------------------------------------------

export interface JpegInfo {
  width: number;
  height: number;
  components: number;
}

/** Lee el marcador SOF (tamaño y canales) sin decodificar la imagen. */
export function readJpegInfo(buf: Buffer): JpegInfo {
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) throw new ImageError("El JPG está dañado (marcador inválido).");
    const marker = buf[i + 1]!;
    if (marker === 0xff) {
      i += 1; // relleno
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const length = buf.readUInt16BE(i + 2);
    if (length < 2 || i + 2 + length > buf.length) break;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const info = { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5), components: buf[i + 9]! };
      if (buf[i + 4] !== 8) throw new ImageError("El JPG usa 12 bits por canal; guárdelo como JPG estándar de 8 bits o como PNG.");
      return info;
    }
    if (marker >= 0xc3 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      throw new ImageError("Tipo de JPG no admitido (sin pérdida o aritmético); guárdelo como JPG estándar o PNG.");
    }
    if (marker === 0xda) break; // datos de imagen antes del encabezado: dañado
    i += 2 + length;
  }
  throw new ImageError("El JPG está dañado o incompleto.");
}

function jpegForPdf(buf: Buffer): PdfImage {
  const info = readJpegInfo(buf);
  checkSize(info.width, info.height);
  if (info.components !== 1 && info.components !== 3) {
    throw new ImageError("El JPG está en CMYK; guárdelo en RGB o como PNG.");
  }
  return {
    width: info.width,
    height: info.height,
    colorSpace: info.components === 1 ? "DeviceGray" : "DeviceRGB",
    filter: "DCTDecode",
    data: buf,
    alpha: null,
  };
}

// --- PNG ----------------------------------------------------------------------------

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };

/** Pasadas Adam7: [x0, y0, dx, dy] */
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

function paeth(a: number, b: number, c: number) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Deshace los filtros PNG de `rows` filas que empiezan en `offset`. */
function unfilter(raw: Buffer, offset: number, rowBytes: number, rows: number, bpp: number): Uint8Array {
  const out = new Uint8Array(rowBytes * rows);
  for (let y = 0; y < rows; y++) {
    const type = raw[offset + y * (rowBytes + 1)];
    const src = offset + y * (rowBytes + 1) + 1;
    const o = y * rowBytes;
    const p = o - rowBytes;
    for (let i = 0; i < rowBytes; i++) {
      const x = raw[src + i]!;
      const a = i >= bpp ? out[o + i - bpp]! : 0;
      const b = y > 0 ? out[p + i]! : 0;
      const c = y > 0 && i >= bpp ? out[p + i - bpp]! : 0;
      let v: number;
      switch (type) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: v = x + paeth(a, b, c); break;
        default: throw new ImageError("El PNG está dañado (filtro desconocido).");
      }
      out[o + i] = v & 0xff;
    }
  }
  return out;
}

export function decodePng(buf: Buffer): Raster {
  if (sniffImage(buf) !== "png") throw new ImageError("El archivo no es un PNG.");
  let ihdr: Buffer | null = null;
  let plte: Buffer | null = null;
  let trns: Buffer | null = null;
  const idat: Buffer[] = [];
  let pos = 8;
  let ended = false;
  while (!ended && pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("latin1", pos + 4, pos + 8);
    const start = pos + 8;
    const end = start + len;
    if (end > buf.length) throw new ImageError("El PNG está incompleto.");
    const data = buf.subarray(start, end);
    if (type === "IHDR") ihdr = data;
    else if (type === "PLTE") plte = data;
    else if (type === "tRNS") trns = data;
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") ended = true;
    pos = end + 4; // + CRC
  }
  if (!ihdr || ihdr.length < 13 || idat.length === 0) throw new ImageError("El PNG está dañado o incompleto.");

  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const depth = ihdr[8]!;
  const colorType = ihdr[9]!;
  const interlace = ihdr[12]!;
  checkSize(width, height);
  const channels = CHANNELS[colorType];
  if (!channels || !DEPTHS[colorType]!.includes(depth) || ihdr[10] !== 0 || ihdr[11] !== 0 || interlace > 1) {
    throw new ImageError("Formato de PNG no admitido.");
  }
  if (colorType === 3 && (!plte || plte.length < 3)) throw new ImageError("El PNG con paleta no trae la paleta.");

  const bitsPerPixel = channels * depth;
  const bpp = Math.max(1, bitsPerPixel >> 3);
  const passes = interlace ? ADAM7 : ([[0, 0, 1, 1]] as const);
  const layout = passes
    .map(([x0, y0, dx, dy]) => {
      const pw = Math.ceil((width - x0) / dx);
      const ph = Math.ceil((height - y0) / dy);
      return { x0, y0, dx, dy, pw, ph, rowBytes: Math.ceil((pw * bitsPerPixel) / 8) };
    })
    .filter((p) => p.pw > 0 && p.ph > 0);
  const expected = layout.reduce((s, p) => s + p.ph * (p.rowBytes + 1), 0);

  let raw: Buffer;
  try {
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expected + 64 });
  } catch {
    throw new ImageError("El PNG está dañado (datos comprimidos inválidos).");
  }
  if (raw.length < expected) throw new ImageError("El PNG está incompleto.");

  const outChannels: 1 | 3 = colorType === 0 || colorType === 4 ? 1 : 3;
  const color = new Uint8Array(width * height * outChannels);
  const alpha = new Uint8Array(width * height).fill(255);
  const maxv = (1 << depth) - 1;
  const to8 = (v: number) => (depth === 16 ? v >> 8 : depth === 8 ? v : Math.round((v * 255) / maxv));
  const key =
    trns && colorType === 0 && trns.length >= 2
      ? [trns.readUInt16BE(0)]
      : trns && colorType === 2 && trns.length >= 6
        ? [trns.readUInt16BE(0), trns.readUInt16BE(2), trns.readUInt16BE(4)]
        : null;

  let offset = 0;
  for (const p of layout) {
    const rows = unfilter(raw, offset, p.rowBytes, p.ph, bpp);
    offset += p.ph * (p.rowBytes + 1);
    const sample = (row: number, si: number) => {
      const base = row * p.rowBytes;
      if (depth === 8) return rows[base + si]!;
      if (depth === 16) return (rows[base + si * 2]! << 8) | rows[base + si * 2 + 1]!;
      const bit = si * depth;
      return (rows[base + (bit >> 3)]! >> (8 - depth - (bit & 7))) & maxv;
    };
    for (let py = 0; py < p.ph; py++) {
      const y = p.y0 + py * p.dy;
      for (let px = 0; px < p.pw; px++) {
        const i = y * width + p.x0 + px * p.dx;
        const si = px * channels;
        switch (colorType) {
          case 0: {
            const g = sample(py, si);
            color[i] = to8(g);
            if (key && g === key[0]) alpha[i] = 0;
            break;
          }
          case 2: {
            const r = sample(py, si), g = sample(py, si + 1), b = sample(py, si + 2);
            color[i * 3] = to8(r);
            color[i * 3 + 1] = to8(g);
            color[i * 3 + 2] = to8(b);
            if (key && r === key[0] && g === key[1] && b === key[2]) alpha[i] = 0;
            break;
          }
          case 3: {
            const idx = sample(py, si);
            if (idx * 3 + 2 >= plte!.length) throw new ImageError("El PNG está dañado (índice fuera de la paleta).");
            color[i * 3] = plte![idx * 3]!;
            color[i * 3 + 1] = plte![idx * 3 + 1]!;
            color[i * 3 + 2] = plte![idx * 3 + 2]!;
            if (trns && idx < trns.length) alpha[i] = trns[idx]!;
            break;
          }
          case 4:
            color[i] = to8(sample(py, si));
            alpha[i] = to8(sample(py, si + 1));
            break;
          case 6:
            color[i * 3] = to8(sample(py, si));
            color[i * 3 + 1] = to8(sample(py, si + 1));
            color[i * 3 + 2] = to8(sample(py, si + 2));
            alpha[i] = to8(sample(py, si + 3));
            break;
        }
      }
    }
  }
  return { width, height, channels: outChannels, color, alpha: alpha.every((a) => a === 255) ? null : alpha };
}

/** Reduce por promedio de área (con alfa premultiplicado: sin halos en los bordes transparentes). */
export function downscale(r: Raster, width: number, height: number): Raster {
  const { channels: cc } = r;
  const color = new Uint8Array(width * height * cc);
  const alpha = r.alpha ? new Uint8Array(width * height) : null;
  const acc = [0, 0, 0];
  for (let y = 0; y < height; y++) {
    const sy0 = Math.floor((y * r.height) / height);
    const sy1 = Math.max(sy0 + 1, Math.floor(((y + 1) * r.height) / height));
    for (let x = 0; x < width; x++) {
      const sx0 = Math.floor((x * r.width) / width);
      const sx1 = Math.max(sx0 + 1, Math.floor(((x + 1) * r.width) / width));
      acc[0] = acc[1] = acc[2] = 0;
      let sa = 0;
      let count = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const i = sy * r.width + sx;
          const a = r.alpha ? r.alpha[i]! : 255;
          sa += a;
          count++;
          for (let c = 0; c < cc; c++) acc[c]! += r.color[i * cc + c]! * a;
        }
      }
      const o = y * width + x;
      if (alpha) alpha[o] = Math.round(sa / count);
      for (let c = 0; c < cc; c++) color[o * cc + c] = sa ? Math.round(acc[c]! / sa) : 0;
    }
  }
  return { width, height, channels: cc, color, alpha };
}

export interface FitOptions {
  /** Tamaño máximo en píxeles; las imágenes más grandes se reducen (solo PNG) */
  maxWidth?: number;
  maxHeight?: number;
}

function pngForPdf(buf: Buffer, opts: FitOptions): PdfImage {
  let r = decodePng(buf);
  const scale = Math.min(1, (opts.maxWidth ?? Infinity) / r.width, (opts.maxHeight ?? Infinity) / r.height);
  if (scale < 1) r = downscale(r, Math.max(1, Math.round(r.width * scale)), Math.max(1, Math.round(r.height * scale)));
  return {
    width: r.width,
    height: r.height,
    colorSpace: r.channels === 1 ? "DeviceGray" : "DeviceRGB",
    filter: "FlateDecode",
    data: deflateSync(r.color),
    alpha: r.alpha ? deflateSync(r.alpha) : null,
  };
}

/** PNG o JPEG → imagen para el PDF. Lanza ImageError con un mensaje para el usuario. */
export function toPdfImage(bytes: Buffer, opts: FitOptions = {}): PdfImage & { format: ImageFormat } {
  const format = sniffImage(bytes);
  if (format === "png") return { format, ...pngForPdf(bytes, opts) };
  if (format === "jpeg") return { format, ...jpegForPdf(bytes) };
  throw new ImageError("Use una imagen PNG o JPG.");
}
