import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { readWebpInfo } from "@/lib/images/webp";
import { readJpegInfo, sniffImage } from "@/server/documents/pdf/image";
import { BusinessError } from "@/server/quotes/budget.service";

/**
 * Evidencias fotográficas de los partes diarios.
 *
 *   storage/evidencias/<OT>/<fecha>/<id>.<webp|jpg|png>   (EVIDENCE_STORAGE_DIR para cambiar la raíz)
 *
 * El navegador comprime cada foto (WebP, o JPEG si no sabe codificar WebP; máx.
 * 1600 px por lado) antes de enviarla; aquí se valida que sea una imagen real
 * por su firma (JPEG, PNG o RIFF....WEBP), se mide y se calcula su SHA-256. La
 * URL registrada en la base de datos (/api/evidencias/<id>) sirve el archivo
 * solo a usuarios con acceso a la OT. Word y el PDF no admiten WebP:
 * `photoForDocument` lo convierte a JPEG al generar el informe.
 */

export const MAX_PHOTOS = 6;
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

export function evidenceRoot(): string {
  return path.resolve(process.env.EVIDENCE_STORAGE_DIR || path.join(process.cwd(), "storage", "evidencias"));
}

function resolveKey(key: string): string {
  const root = evidenceRoot();
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error(`Ruta de evidencia inválida: ${key}`);
  return full;
}

/** Carpeta segura a partir del código de la OT (OT-26-0001). */
const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 60) || "OT";

export type PhotoExt = "jpg" | "png" | "webp";

export const PHOTO_MIME: Record<PhotoExt, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

export interface PreparedPhoto {
  id: string;
  bytes: Buffer;
  mimeType: string;
  ext: PhotoExt;
  width: number;
  height: number;
  sha256: string;
}

function pngSize(buf: Buffer) {
  // IHDR: ancho y alto en los bytes 16–23
  if (buf.length < 24) throw new BusinessError("La imagen PNG está incompleta.");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** Formato por la firma del archivo (no por la extensión ni el tipo que declara el navegador). */
export function sniffPhoto(bytes: Uint8Array): PhotoExt | null {
  const kind = sniffImage(bytes);
  if (kind === "jpeg") return "jpg";
  if (kind === "png") return "png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") return "webp";
  return null;
}

/** Valida y mide una foto subida (JPEG, PNG o WebP). */
export function preparePhoto(bytes: Buffer, name: string): PreparedPhoto {
  if (bytes.length === 0) throw new BusinessError(`${name}: el archivo está vacío.`);
  if (bytes.length > MAX_PHOTO_BYTES) throw new BusinessError(`${name}: supera ${MAX_PHOTO_BYTES / 1024 / 1024} MB aun comprimida.`);
  const ext = sniffPhoto(bytes);
  if (!ext) throw new BusinessError(`${name}: no es una imagen JPEG, PNG o WebP.`);
  let size: { width: number; height: number };
  try {
    if (ext === "webp") {
      const info = readWebpInfo(bytes);
      if (info.animated) throw new BusinessError(`${name}: las imágenes WebP animadas no se admiten como evidencia.`);
      size = info;
    } else {
      size = ext === "jpg" ? readJpegInfo(bytes) : pngSize(bytes);
    }
  } catch (e) {
    if (e instanceof BusinessError) throw e;
    throw new BusinessError(`${name}: la imagen está dañada.`);
  }
  if (!(size.width > 0 && size.height > 0) || size.width > 8000 || size.height > 8000) throw new BusinessError(`${name}: dimensiones no válidas.`);
  return {
    id: randomUUID(),
    bytes,
    mimeType: PHOTO_MIME[ext],
    ext,
    width: size.width,
    height: size.height,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

export function evidenceKey(workOrderNumber: string, logDate: string, photo: Pick<PreparedPhoto, "id" | "ext">) {
  return `${safe(workOrderNumber)}/${logDate}/${photo.id}.${photo.ext}`;
}

export const evidenceUrl = (photoId: string) => `/api/evidencias/${photoId}`;

export async function writeEvidence(key: string, bytes: Buffer) {
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes, { flag: "wx" });
}

export async function readEvidence(key: string): Promise<Buffer | null> {
  try {
    return await readFile(resolveKey(key));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

/** Borra sin fallar si el archivo ya no está. */
export async function removeEvidence(keys: string[]) {
  await Promise.all(
    keys.map(async (k) => {
      try {
        await unlink(resolveKey(k));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("No se pudo borrar la evidencia", k, e);
      }
    }),
  );
}

/**
 * Foto lista para Word o PDF (que no admiten WebP): JPEG y PNG pasan tal cual;
 * WebP se convierte a JPEG (calidad 85, fondo blanco) con sharp, la librería
 * de imágenes que trae Next.js. null si el archivo no es una imagen o no se
 * pudo convertir (el informe lo cuenta como foto faltante).
 */
export async function photoForDocument(bytes: Buffer): Promise<{ bytes: Buffer; kind: "jpeg" | "png" } | null> {
  const ext = sniffPhoto(bytes);
  if (ext === "jpg") return { bytes, kind: "jpeg" };
  if (ext === "png") return { bytes, kind: "png" };
  if (ext !== "webp") return null;
  try {
    const sharp = (await import("sharp")).default;
    const jpeg = await sharp(bytes).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
    return { bytes: jpeg, kind: "jpeg" };
  } catch (e) {
    console.error("No se pudo convertir la foto WebP a JPEG para el informe", e);
    return null;
  }
}
