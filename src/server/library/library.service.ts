import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { CurrentUser } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { loadCompanyProfile } from "@/server/documents/fcc.data";
import { readStoredFile, removeStoredFile, writeStoredFile } from "@/server/documents/storage";
import { docxLogo } from "@/server/documents/word.service";
import { BusinessError, toFailure } from "@/server/quotes/budget.service";
import { buildLibraryDocx, buildProcedureDocx, LIBRARY_FILE_NAME, procedureFileName } from "@/lib/export/procedure-docx";
import { findProcedure, PROCEDURES } from "@/lib/library/procedures";
import { todayInLima } from "@/lib/quotes/new-quote";

/**
 * Biblioteca técnica.
 *
 *  - Procedimientos estándar de la empresa (lib/library/procedures): se leen en
 *    pantalla y se descargan en Word generados al vuelo.
 *  - Documentos cargados (PETS del cliente, procedimientos firmados en PDF,
 *    hojas técnicas): se guardan en storage/documents/biblioteca/<código>/.
 */

export const LIBRARY_MAX_BYTES = 10 * 1024 * 1024;

export const LIBRARY_MIME: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  doc: "application/msword",
  xls: "application/vnd.ms-excel",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

export const libraryUploadSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3, "Indique el código del documento.")
    .max(40)
    .regex(/^[A-Za-z0-9._-]+$/, "El código solo admite letras, números, punto, guion y guion bajo."),
  title: z.string().trim().min(5, "Indique el título.").max(200),
  specialty: z.string().trim().min(3, "Indique la especialidad.").max(60),
  docType: z.enum(["PETS", "INSTRUCTIVO", "PROTOCOLO", "OTRO"]),
  version: z.string().trim().min(1).max(10).default("1"),
  description: z.string().trim().max(1000).optional().nullable(),
});
export type LibraryUploadInput = z.input<typeof libraryUploadSchema>;

/** Firma del archivo: que la extensión diga lo mismo que el contenido. */
function sniff(bytes: Buffer, ext: string) {
  const head = bytes.subarray(0, 8);
  if (ext === "pdf") return head.subarray(0, 5).toString("latin1") === "%PDF-";
  if (ext === "docx" || ext === "xlsx") return head[0] === 0x50 && head[1] === 0x4b; // ZIP
  if (ext === "doc" || ext === "xls") return head.readUInt32BE(0) === 0xd0cf11e0; // OLE2
  if (ext === "jpg" || ext === "jpeg") return head[0] === 0xff && head[1] === 0xd8;
  if (ext === "png") return head.readUInt32BE(0) === 0x89504e47;
  return false;
}

export async function uploadLibraryDocument(user: CurrentUser, input: LibraryUploadInput, file: { name: string; bytes: Buffer }) {
  try {
    const d = libraryUploadSchema.parse(input);
    const ext = (file.name.split(".").pop() ?? "").toLowerCase();
    const mimeType = LIBRARY_MIME[ext];
    if (!mimeType) throw new BusinessError("Formato no admitido: cargue PDF, Word, Excel o imagen (JPG / PNG).");
    if (file.bytes.length === 0) throw new BusinessError("El archivo está vacío.");
    if (file.bytes.length > LIBRARY_MAX_BYTES) throw new BusinessError(`El archivo supera ${LIBRARY_MAX_BYTES / 1024 / 1024} MB.`);
    if (!sniff(file.bytes, ext)) throw new BusinessError("El contenido del archivo no corresponde a su extensión.");
    const code = d.code.toUpperCase();
    if (findProcedure(code)) throw new BusinessError(`${code} es un procedimiento estándar de la biblioteca; use otro código (p. ej. ${code}-CLI).`);

    const existing = await prisma.libraryDocument.findUnique({ where: { code } });
    const sha256 = createHash("sha256").update(file.bytes).digest("hex");
    const safeName = file.name.replace(/[^A-Za-z0-9._ -]+/g, "_").slice(-120);
    const fileKey = `biblioteca/${code}/${randomUUID()}.${ext}`;
    await writeStoredFile(fileKey, file.bytes);

    try {
      const saved = await prisma.$transaction(async (tx) => {
        const data = {
          title: d.title,
          specialty: d.specialty,
          docType: d.docType,
          version: d.version,
          description: d.description || null,
          fileKey,
          fileName: safeName,
          mimeType,
          sizeBytes: file.bytes.length,
          sha256,
          isActive: true,
          uploadedById: user.id,
        };
        const doc = existing ? await tx.libraryDocument.update({ where: { id: existing.id }, data }) : await tx.libraryDocument.create({ data: { code, ...data } });
        await tx.auditLog.create({
          data: {
            userId: user.id,
            action: existing ? "UPDATE" : "CREATE",
            entity: "LibraryDocument",
            entityId: doc.id,
            before: existing ? { version: existing.version, fileName: existing.fileName, sha256: existing.sha256 } : undefined,
            after: { code, version: d.version, fileName: safeName, sha256 },
          },
        });
        return doc;
      });
      // La versión anterior se reemplaza (la auditoría conserva su huella)
      if (existing) await removeStoredFile(existing.fileKey).catch(() => undefined);
      return { ok: true as const, id: saved.id, code, replaced: Boolean(existing) };
    } catch (e) {
      await removeStoredFile(fileKey).catch(() => undefined);
      throw e;
    }
  } catch (e) {
    return toFailure(e);
  }
}

export async function setLibraryDocumentActive(user: CurrentUser, id: string, isActive: boolean) {
  try {
    const doc = await prisma.libraryDocument.findUnique({ where: { id } });
    if (!doc) throw new BusinessError("El documento no existe.");
    await prisma.$transaction([
      prisma.libraryDocument.update({ where: { id }, data: { isActive } }),
      prisma.auditLog.create({ data: { userId: user.id, action: "UPDATE", entity: "LibraryDocument", entityId: id, before: { isActive: doc.isActive }, after: { isActive } } }),
    ]);
    return { ok: true as const };
  } catch (e) {
    return toFailure(e);
  }
}

export async function loadLibraryUploads(opts: { includeInactive: boolean }) {
  const rows = await prisma.libraryDocument.findMany({
    where: opts.includeInactive ? {} : { isActive: true },
    orderBy: [{ specialty: "asc" }, { code: "asc" }],
    include: { uploadedBy: { select: { name: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    title: r.title,
    specialty: r.specialty,
    docType: r.docType,
    version: r.version,
    description: r.description,
    fileName: r.fileName,
    sizeBytes: r.sizeBytes,
    isActive: r.isActive,
    uploadedBy: r.uploadedBy.name,
    createdAt: r.createdAt.toISOString(),
  }));
}
export type LibraryUpload = Awaited<ReturnType<typeof loadLibraryUploads>>[number];

/** Archivo cargado, verificado contra su SHA-256. */
export async function readLibraryUpload(id: string) {
  const doc = await prisma.libraryDocument.findUnique({ where: { id } });
  if (!doc) return null;
  const bytes = await readStoredFile(doc.fileKey);
  if (!bytes) return { doc, bytes: null, intact: false };
  const intact = createHash("sha256").update(bytes).digest("hex") === doc.sha256;
  return { doc, bytes, intact };
}

async function docxOptions() {
  const [company, logo] = await Promise.all([loadCompanyProfile(prisma), docxLogo()]);
  return { company, logo, issued: todayInLima() };
}

/** Word de un procedimiento estándar, o de la biblioteca completa (`code` = "todos"). */
export async function renderProcedureDocx(code: string) {
  const o = await docxOptions();
  if (code.toLowerCase() === "todos") return { bytes: await buildLibraryDocx(PROCEDURES, o), fileName: LIBRARY_FILE_NAME };
  const p = findProcedure(code);
  if (!p) return null;
  return { bytes: await buildProcedureDocx(p, o), fileName: procedureFileName(p) };
}
