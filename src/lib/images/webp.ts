/**
 * Lectura mínima de archivos WebP (sin decodificar la imagen ni dependencias):
 *
 *   RIFF <tamaño LE32> WEBP  +  primer bloque: "VP8 " (con pérdida), "VP8L" (sin pérdida)
 *                                o "VP8X" (extendido: alfa, EXIF, animación…)
 *
 * Sirve para validar en el servidor que lo subido es de verdad un WebP y medirlo
 * (ancho × alto). Funciona en servidor y navegador (solo Uint8Array).
 */

export interface WebpInfo {
  width: number;
  height: number;
  /** Bloque que define la imagen */
  format: "VP8" | "VP8L" | "VP8X";
  alpha: boolean;
  animated: boolean;
}

/** Error con un mensaje que se puede mostrar al usuario. */
export class WebpError extends Error {
  override name = "WebpError";
}

const ascii = (b: Uint8Array, at: number, len: number) => String.fromCharCode(...b.subarray(at, at + len));
const u16 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8);
const u24 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16);
const u32 = (b: Uint8Array, at: number) => (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16)) + b[at + 3]! * 0x1000000;

/** ¿Empieza con la firma RIFF....WEBP? */
export function isWebp(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP";
}

/** Tamaño y tipo de un WebP. Lanza WebpError si la firma o el encabezado no son válidos. */
export function readWebpInfo(bytes: Uint8Array): WebpInfo {
  if (!isWebp(bytes)) throw new WebpError("No es un archivo WebP.");
  if (bytes.length < 30) throw new WebpError("El WebP está incompleto.");
  const riffSize = u32(bytes, 4);
  if (riffSize + 8 > bytes.length) throw new WebpError("El WebP está incompleto (cortado durante la subida).");
  const chunk = ascii(bytes, 12, 4);
  const size = u32(bytes, 16);
  if (20 + size > bytes.length) throw new WebpError("El WebP está dañado (bloque de imagen incompleto).");
  const at = 20;

  if (chunk === "VP8 ") {
    // Cabecera de cuadro (3 bytes; bit 0 = 0 en un cuadro clave) + código de inicio 9D 01 2A
    if (size < 10) throw new WebpError("El WebP está dañado (VP8 sin cabecera).");
    if ((bytes[at]! & 0x01) !== 0) throw new WebpError("El WebP está dañado (VP8 sin cuadro clave).");
    if (bytes[at + 3] !== 0x9d || bytes[at + 4] !== 0x01 || bytes[at + 5] !== 0x2a) throw new WebpError("El WebP está dañado (VP8 sin código de inicio).");
    return { format: "VP8", width: u16(bytes, at + 6) & 0x3fff, height: u16(bytes, at + 8) & 0x3fff, alpha: false, animated: false };
  }
  if (chunk === "VP8L") {
    // Firma 0x2F + 14 bits (ancho − 1) + 14 bits (alto − 1) + 1 bit alfa + 3 bits versión (0)
    if (size < 5 || bytes[at] !== 0x2f) throw new WebpError("El WebP está dañado (VP8L sin firma).");
    const b1 = bytes[at + 1]!;
    const b2 = bytes[at + 2]!;
    const b3 = bytes[at + 3]!;
    const b4 = bytes[at + 4]!;
    if (b4 >> 5 !== 0) throw new WebpError("Versión de WebP sin pérdida no admitida.");
    return {
      format: "VP8L",
      width: 1 + (b1 | ((b2 & 0x3f) << 8)),
      height: 1 + ((b2 >> 6) | (b3 << 2) | ((b4 & 0x0f) << 10)),
      alpha: (b4 & 0x10) !== 0,
      animated: false,
    };
  }
  if (chunk === "VP8X") {
    // Banderas (1 byte) · reservado (3) · ancho − 1 (24 bits) · alto − 1 (24 bits)
    if (size < 10) throw new WebpError("El WebP está dañado (VP8X incompleto).");
    const flags = bytes[at]!;
    return { format: "VP8X", width: 1 + u24(bytes, at + 4), height: 1 + u24(bytes, at + 7), alpha: (flags & 0x10) !== 0, animated: (flags & 0x02) !== 0 };
  }
  throw new WebpError(`El WebP tiene un bloque de imagen desconocido («${chunk.trim()}»).`);
}
