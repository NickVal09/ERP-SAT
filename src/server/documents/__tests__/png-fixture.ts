/** Codificador PNG mínimo para las pruebas (chunks con CRC válido y los cinco filtros). */
import { deflateSync } from "node:zlib";

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

export interface PngSpec {
  width: number;
  height: number;
  colorType: number;
  depth: number;
  interlace?: 0 | 1;
  plte?: number[];
  trns?: number[];
}

export function png(spec: PngSpec, scanlines: Buffer) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(spec.width, 0);
  ihdr.writeUInt32BE(spec.height, 4);
  ihdr[8] = spec.depth;
  ihdr[9] = spec.colorType;
  ihdr[12] = spec.interlace ?? 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    ...(spec.plte ? [chunk("PLTE", Buffer.from(spec.plte))] : []),
    ...(spec.trns ? [chunk("tRNS", Buffer.from(spec.trns))] : []),
    chunk("IDAT", deflateSync(scanlines)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function paeth(a: number, b: number, c: number) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Filtra una fila (tipo 0-4) como lo haría un codificador PNG. */
function filterRow(type: number, row: number[], prev: number[] | null, bpp: number): number[] {
  return row.map((x, i) => {
    const a = i >= bpp ? row[i - bpp]! : 0;
    const b = prev ? prev[i]! : 0;
    const c = prev && i >= bpp ? prev[i - bpp]! : 0;
    const pred = [0, a, b, (a + b) >> 1, paeth(a, b, c)][type]!;
    return (x - pred) & 0xff;
  });
}

/** Filas de bytes → scanlines, alternando los cinco filtros. */
export function scanlines(rows: number[][], bpp: number, firstFilter = 0) {
  const out: number[] = [];
  rows.forEach((row, y) => {
    const type = (y + firstFilter) % 5;
    out.push(type, ...filterRow(type, row, y ? rows[y - 1]! : null, bpp));
  });
  return out;
}

/** Generador pseudoaleatorio determinista de bytes. */
export const rand = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) & 0xff;
