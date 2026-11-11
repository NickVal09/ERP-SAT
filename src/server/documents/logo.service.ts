import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { MAX_LOGO_BYTES } from "@/lib/fcc/logo-limits";
import { IMAGE_MIME, ImageError, toPdfImage, type PdfImage } from "./pdf/image";
import { readStoredFile, removeStoredFile, writeStoredFile } from "./storage";

/**
 * Logo de la empresa para la cabecera del FCC. El archivo original se guarda en
 * el almacenamiento de documentos (company/logo-<huella>.png|jpg) y la BD
 * registra su SHA-256: si el archivo falta o cambió, el FCC sale sin logo y la
 * pantalla lo avisa. Cada FCC oficial incrusta su propia copia del logo.
 */
export const COMPANY_LOGO_KEY = "company.logo";
export { MAX_LOGO_BYTES };
/** Píxeles útiles: la cabecera lo muestra a ≤ 128 × 40 pt (≈ 400 ppp) */
const LOGO_RASTER = { maxWidth: 720, maxHeight: 240 };

type Db = Prisma.TransactionClient | typeof prisma;

const logoMetaSchema = z.object({
  storageKey: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  format: z.enum(["png", "jpeg"]),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  bytes: z.number().int().positive(),
  fileName: z.string().max(200),
  uploadedAt: z.string(),
});
export type CompanyLogoMeta = z.infer<typeof logoMetaSchema>;
export type LogoFileState = "OK" | "ALTERADO" | "SIN_ARCHIVO";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export async function loadLogoMeta(db: Db): Promise<CompanyLogoMeta | null> {
  const row = await db.companySetting.findUnique({ where: { key: COMPANY_LOGO_KEY } });
  const parsed = logoMetaSchema.safeParse(row?.value);
  return parsed.success ? parsed.data : null;
}

/** Archivo del logo vigente, verificado contra su huella. */
export async function openCompanyLogo(db: Db = prisma): Promise<{ meta: CompanyLogoMeta; state: LogoFileState; bytes: Buffer | null } | null> {
  const meta = await loadLogoMeta(db);
  if (!meta) return null;
  const bytes = await readStoredFile(meta.storageKey);
  const state: LogoFileState = !bytes ? "SIN_ARCHIVO" : sha256(bytes) === meta.sha256 ? "OK" : "ALTERADO";
  return { meta, state, bytes: state === "OK" ? bytes : null };
}

export function logoMime(meta: CompanyLogoMeta) {
  return IMAGE_MIME[meta.format];
}

// Decodificar un PNG cuesta poco, pero se repite en cada vista previa: caché por huella
const decoded = new Map<string, PdfImage>();

/** Logo listo para el PDF, o null si no hay logo o su archivo no está íntegro. */
export async function loadLogoForPdf(db: Db): Promise<PdfImage | null> {
  const logo = await openCompanyLogo(db);
  if (!logo?.bytes) return null;
  const hit = decoded.get(logo.meta.sha256);
  if (hit) return hit;
  try {
    const image = toPdfImage(logo.bytes, LOGO_RASTER);
    if (decoded.size >= 4) decoded.delete(decoded.keys().next().value!);
    decoded.set(logo.meta.sha256, image);
    return image;
  } catch (e) {
    if (e instanceof ImageError) return null;
    throw e;
  }
}

export type LogoResult = { ok: true; message: string } | { ok: false; error: string };

/** Reemplaza el logo (solo administradores; la acción lo verifica). */
export async function saveCompanyLogo(user: CurrentUser, file: { name: string; bytes: Buffer }): Promise<LogoResult> {
  if (file.bytes.length === 0) return { ok: false, error: "Seleccione una imagen." };
  if (file.bytes.length > MAX_LOGO_BYTES) {
    return { ok: false, error: `La imagen pesa ${(file.bytes.length / 1024 / 1024).toFixed(1)} MB; el máximo es 1 MB.` };
  }
  let image: ReturnType<typeof toPdfImage>;
  try {
    image = toPdfImage(file.bytes, LOGO_RASTER);
  } catch (e) {
    if (e instanceof ImageError) return { ok: false, error: e.message };
    throw e;
  }

  const hash = sha256(file.bytes);
  const storageKey = `company/logo-${hash.slice(0, 16)}.${image.format === "png" ? "png" : "jpg"}`;
  let created = false;
  try {
    await writeStoredFile(storageKey, file.bytes);
    created = true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    const existing = await readStoredFile(storageKey);
    if (!existing || sha256(existing) !== hash) throw new Error(`Ya existe ${storageKey} con otro contenido.`);
  }

  const original = sniffDimensions(file.bytes, image);
  const meta: CompanyLogoMeta = {
    storageKey,
    sha256: hash,
    format: image.format,
    width: original.width,
    height: original.height,
    bytes: file.bytes.length,
    fileName: file.name.slice(0, 200),
    uploadedAt: new Date().toISOString(),
  };
  let before: CompanyLogoMeta | null;
  try {
    before = await prisma.$transaction(async (tx) => {
      const prev = await loadLogoMeta(tx);
      await tx.companySetting.upsert({ where: { key: COMPANY_LOGO_KEY }, create: { key: COMPANY_LOGO_KEY, value: meta }, update: { value: meta } });
      await tx.auditLog.create({
        data: { userId: user.id, action: "UPDATE", entity: "CompanySetting", entityId: COMPANY_LOGO_KEY, before: prev ?? undefined, after: meta },
      });
      return prev;
    });
  } catch (e) {
    if (created) await removeStoredFile(storageKey).catch(() => undefined);
    throw e;
  }
  if (before && before.storageKey !== storageKey) await removeStoredFile(before.storageKey).catch(() => undefined);
  return { ok: true, message: "Logo guardado; se aplica a las vistas previas y a los próximos FCC emitidos." };
}

/** Quita el logo. Los FCC ya emitidos conservan el suyo (va incrustado en el PDF). */
export async function removeCompanyLogo(user: CurrentUser): Promise<LogoResult> {
  const before = await prisma.$transaction(async (tx) => {
    const prev = await loadLogoMeta(tx);
    if (!prev) return null;
    await tx.companySetting.delete({ where: { key: COMPANY_LOGO_KEY } });
    await tx.auditLog.create({
      data: { userId: user.id, action: "DELETE", entity: "CompanySetting", entityId: COMPANY_LOGO_KEY, before: prev },
    });
    return prev;
  });
  if (!before) return { ok: true, message: "No había logo cargado." };
  await removeStoredFile(before.storageKey).catch(() => undefined);
  return { ok: true, message: "Logo quitado; los FCC ya emitidos conservan el suyo." };
}

/** Tamaño original (el PNG pudo reducirse para el PDF). */
function sniffDimensions(bytes: Buffer, image: { format: "png" | "jpeg"; width: number; height: number }) {
  if (image.format === "png") return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  return { width: image.width, height: image.height };
}
