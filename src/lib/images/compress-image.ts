/**
 * Compresión de fotos en el navegador antes de subirlas (partes diarios,
 * fichas de equipos, visitas de campo): máx. 1600 px por lado y ~0,5 MB.
 *
 *   compressImage(file)                      → JPEG (por defecto: lo leen todos los visores, Word y Excel)
 *   compressImage(file, { format: "webp" })  → WebP (≈30 % más liviano a igual calidad); si el
 *                                              navegador no sabe codificar WebP, cae a JPEG
 *
 * El resultado indica el formato real (`mimeType` / `ext`) para nombrar el archivo.
 * En el servidor, `preparePhoto` (server/operations/evidence.ts) valida JPEG, PNG y WebP.
 */
export const MAX_SIDE = 1600;
export const TARGET_BYTES = 550_000;

export type CompressFormat = "jpeg" | "webp";

export interface CompressOptions {
  /** Formato deseado (por defecto JPEG). WebP cae a JPEG si el navegador no lo codifica. */
  format?: CompressFormat;
  /** Lado mayor en px (por defecto 1600) */
  maxSide?: number;
  /** Peso objetivo en bytes (por defecto ~0,5 MB) */
  targetBytes?: number;
}

export interface CompressedImage {
  blob: Blob;
  width: number;
  height: number;
  mimeType: "image/jpeg" | "image/webp";
  ext: "jpg" | "webp";
}

let webpSupport: Promise<boolean> | null = null;

/** ¿Este navegador codifica WebP con canvas.toBlob? (Safari antiguo devuelve PNG). Se mide una vez. */
export function canEncodeWebp(): Promise<boolean> {
  if (typeof document === "undefined") return Promise.resolve(false);
  webpSupport ??= new Promise<boolean>((resolve) => {
    try {
      const c = document.createElement("canvas");
      c.width = 2;
      c.height = 2;
      c.toBlob((b) => resolve(!!b && b.type === "image/webp"), "image/webp", 0.8);
    } catch {
      resolve(false);
    }
  });
  return webpSupport;
}

/** Reduce la foto (máx. 1600 px por lado, ~0,5 MB) antes de enviarla. */
export async function compressImage(file: File, options: CompressOptions = {}): Promise<CompressedImage> {
  const maxSide = options.maxSide ?? MAX_SIDE;
  const targetBytes = options.targetBytes ?? TARGET_BYTES;
  const mimeType: CompressedImage["mimeType"] = options.format === "webp" && (await canEncodeWebp()) ? "image/webp" : "image/jpeg";
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`${file.name}: no se pudo leer la imagen.`));
      el.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("El navegador no permite comprimir imágenes.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const toBlob = (type: string, q: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, q));

    let type: string = mimeType;
    let quality = 0.82;
    let blob = await toBlob(type, quality);
    // Si el navegador ignoró WebP (devuelve PNG), se repite en JPEG
    if (blob && blob.type !== type) {
      type = "image/jpeg";
      blob = await toBlob(type, quality);
    }
    while (blob && blob.size > targetBytes && quality > 0.45) {
      quality -= 0.1;
      blob = await toBlob(type, quality);
    }
    if (!blob) throw new Error(`${file.name}: no se pudo comprimir.`);
    const webp = blob.type === "image/webp";
    return { blob, width, height, mimeType: webp ? "image/webp" : "image/jpeg", ext: webp ? "webp" : "jpg" };
  } finally {
    URL.revokeObjectURL(url);
  }
}
