import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Prisma } from "@prisma/client";
import type { CurrentUser } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { readTdrAnalysis, tdrAnalysisSchema, type StoredTdrAnalysis } from "@/lib/validation/tdr";
import { BusinessError, toFailure } from "./budget.service";
import { detectTdrFormat, extractTdr, TDR_MAX_BYTES, TDR_MIME, TdrFormatError } from "./tdr-extract";

/**
 * Términos de referencia (TDR) del cliente.
 *
 *   storage/tdr/<quoteId>/<id>.<pdf|docx|xlsx>     (TDR_STORAGE_DIR para cambiar la raíz)
 *
 * Al cargarlo se extrae el texto y se propone un análisis (partidas, plazo,
 * condiciones) que el usuario revisa y corrige. Se registra en una revisión y
 * se muestra en todas las del mismo código: la Rev B conserva los antecedentes
 * de la Rev A.
 *
 * Permisos: ver con quote:VIEW; cargar, revisar y eliminar con quote:UPDATE
 * (lo verifican las Server Actions). Se permite aunque la revisión esté
 * bloqueada (aprobada, enviada…): el TDR no es contenido con precio. Solo una
 * revisión SUPERADA no admite cambios: se trabaja desde la vigente, donde se
 * ven y editan los antecedentes de todas las revisiones.
 */

export function tdrRoot(): string {
  return path.resolve(process.env.TDR_STORAGE_DIR || path.join(process.cwd(), "storage", "tdr"));
}

function resolveKey(key: string): string {
  const root = tdrRoot();
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error(`Ruta de TDR inválida: ${key}`);
  return full;
}

/** Nombre de carpeta seguro (los id de cotización ya lo son; esto evita sorpresas). */
export const safeSegment = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 64) || "x";

async function writeTdrFile(key: string, bytes: Buffer) {
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes, { flag: "wx" });
}

async function removeTdrFiles(keys: string[]) {
  await Promise.all(
    keys.map(async (k) => {
      try {
        await unlink(resolveKey(k));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("No se pudo borrar el TDR", k, e);
      }
    }),
  );
}

/**
 * Borra la carpeta de TDR de una revisión (para quien elimine la cotización:
 * la BD borra las filas en cascada, los archivos quedan en disco).
 */
export async function removeQuoteTdrFolder(quoteId: string) {
  await rm(resolveKey(safeSegment(quoteId)), { recursive: true, force: true });
}

/**
 * Revisión desde la que se registra o corrige un antecedente: debe existir y
 * no estar SUPERADA (compartido con las visitas técnicas).
 */
export async function workingQuote(quoteId: string) {
  const q = await prisma.projectQuote.findUnique({ where: { id: quoteId }, select: { id: true, code: true, revision: true, status: true } });
  if (!q) throw new BusinessError("Cotización no encontrada.");
  if (q.status === "SUPERADA") {
    throw new BusinessError(
      `La Rev ${q.revision} fue reemplazada por una revisión posterior. Registre o corrija el TDR y las visitas desde la revisión vigente: allí se ven los de todas las revisiones.`,
    );
  }
  return q;
}

/** Quita caracteres de control que PostgreSQL no admite en texto ni en JSON. */
const stripControl = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
/** Copia JSON con los textos limpios (jsonb rechaza \u0000). */
const cleanJson = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x: unknown) => (typeof x === "string" ? stripControl(x) : x))) as Prisma.InputJsonValue;

function cleanFileName(name: string, ext: string) {
  const base = path
    .basename(name.replace(/\\/g, "/"))
    .replace(/\.[^.]*$/, "")
    .replace(/[^\p{L}\p{N} ._()-]+/gu, "_")
    .trim()
    .slice(0, 120);
  return `${base || "TDR"}.${ext}`;
}

const mb = (n: number) => (n / 1024 / 1024).toFixed(1);

export async function uploadTdr(user: CurrentUser, quoteId: string, file: { name: string; bytes: Buffer }) {
  try {
    if (file.bytes.length === 0) throw new BusinessError("El archivo está vacío.");
    if (file.bytes.length > TDR_MAX_BYTES) throw new BusinessError(`El archivo pesa ${mb(file.bytes.length)} MB; el máximo es ${TDR_MAX_BYTES / 1024 / 1024} MB.`);
    const quote = await workingQuote(quoteId);

    let format: Awaited<ReturnType<typeof detectTdrFormat>>;
    try {
      format = await detectTdrFormat(file.bytes);
    } catch (e) {
      if (e instanceof TdrFormatError) throw new BusinessError(e.message);
      throw e;
    }
    if (!format) throw new BusinessError("Formato no admitido: cargue el TDR en PDF, Word (.docx) o Excel (.xlsx).");

    const sha256 = createHash("sha256").update(file.bytes).digest("hex");
    const dup = await prisma.quoteTdrDocument.findFirst({
      where: { sha256, quote: { code: quote.code } },
      select: { fileName: true, quote: { select: { revision: true } } },
    });
    if (dup) throw new BusinessError(`Este archivo ya está cargado en la Rev ${dup.quote.revision} (${dup.fileName}).`);

    const units = (await prisma.unitOfMeasure.findMany({ select: { code: true } })).map((u) => u.code);
    const result = await extractTdr(file.bytes, format, units);
    const analysis = result.analysis
      ? cleanJson({ ...result.analysis, reviewedAt: null, reviewedBy: null } satisfies StoredTdrAnalysis)
      : undefined;

    const id = randomUUID();
    const fileKey = `${safeSegment(quote.id)}/${id}.${format}`;
    const fileName = cleanFileName(file.name, format);
    await writeTdrFile(fileKey, file.bytes);
    try {
      await prisma.$transaction(async (tx) => {
        await tx.quoteTdrDocument.create({
          data: {
            id,
            quoteId: quote.id,
            fileName,
            fileKey,
            mimeType: TDR_MIME[format],
            sizeBytes: file.bytes.length,
            sha256,
            parseStatus: result.status,
            parseMessage: result.message,
            extractedText: result.text ? stripControl(result.text) : null,
            analysis,
            uploadedById: user.id,
          },
        });
        await tx.auditLog.create({
          data: {
            userId: user.id,
            action: "CREATE",
            entity: "QuoteTdrDocument",
            entityId: id,
            after: {
              quote: `${quote.code} Rev ${quote.revision}`,
              fileName,
              sha256,
              parseStatus: result.status,
              items: result.analysis?.items.length ?? 0,
              termDays: result.analysis?.term?.days ?? null,
              conditions: result.analysis?.conditions.length ?? 0,
            },
          },
        });
      });
    } catch (e) {
      await removeTdrFiles([fileKey]);
      throw e;
    }
    return { ok: true as const, id, status: result.status, message: result.message };
  } catch (e) {
    return toFailure(e);
  }
}

async function tdrOfQuote(quoteCode: string, tdrId: string) {
  const doc = await prisma.quoteTdrDocument.findUnique({
    where: { id: tdrId },
    select: { id: true, fileKey: true, fileName: true, sha256: true, analysis: true, quote: { select: { code: true, revision: true } } },
  });
  if (!doc || doc.quote.code !== quoteCode) throw new BusinessError("El TDR ya no existe o pertenece a otra cotización. Recargue la página.");
  return doc;
}

/** Guarda la revisión del usuario (partidas, plazo y condiciones corregidos). */
export async function saveTdrAnalysis(user: CurrentUser, quoteId: string, tdrId: string, raw: unknown) {
  try {
    const parsed = tdrAnalysisSchema.safeParse(raw);
    if (!parsed.success) throw new BusinessError(parsed.error.issues[0]?.message ?? "Análisis inválido.");
    const quote = await workingQuote(quoteId);
    const doc = await tdrOfQuote(quote.code, tdrId);
    const before = readTdrAnalysis(doc.analysis);
    const term = parsed.data.term && (parsed.data.term.days || parsed.data.term.text) ? parsed.data.term : null;
    const next: StoredTdrAnalysis = { ...parsed.data, term, reviewedAt: new Date().toISOString(), reviewedBy: user.name ?? null };
    await prisma.$transaction([
      prisma.quoteTdrDocument.update({ where: { id: doc.id }, data: { analysis: cleanJson(next) } }),
      prisma.auditLog.create({
        data: {
          userId: user.id,
          action: "UPDATE",
          entity: "QuoteTdrDocument",
          entityId: doc.id,
          before: { items: before?.items.length ?? 0, termDays: before?.term?.days ?? null, conditions: before?.conditions.length ?? 0 },
          after: { items: next.items.length, termDays: next.term?.days ?? null, conditions: next.conditions.length },
        },
      }),
    ]);
    return { ok: true as const };
  } catch (e) {
    return toFailure(e);
  }
}

export async function deleteTdr(user: CurrentUser, quoteId: string, tdrId: string) {
  try {
    const quote = await workingQuote(quoteId);
    const doc = await tdrOfQuote(quote.code, tdrId);
    await prisma.$transaction([
      prisma.quoteTdrDocument.delete({ where: { id: doc.id } }),
      prisma.auditLog.create({
        data: {
          userId: user.id,
          action: "DELETE",
          entity: "QuoteTdrDocument",
          entityId: doc.id,
          before: { quote: `${doc.quote.code} Rev ${doc.quote.revision}`, fileName: doc.fileName, sha256: doc.sha256 },
        },
      }),
    ]);
    await removeTdrFiles([doc.fileKey]);
    return { ok: true as const, fileName: doc.fileName };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") return { ok: false as const, error: "El TDR ya fue eliminado. Recargue la página." };
    return toFailure(e);
  }
}

/** Archivo del TDR, verificado contra su SHA-256 (para la descarga protegida). */
export async function readTdrFile(id: string) {
  const doc = await prisma.quoteTdrDocument.findUnique({ where: { id }, select: { fileKey: true, fileName: true, mimeType: true, sha256: true } });
  if (!doc) return null;
  let bytes: Buffer | null = null;
  try {
    bytes = await readFile(resolveKey(doc.fileKey));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  if (!bytes) return { doc, bytes: null, intact: false };
  return { doc, bytes, intact: createHash("sha256").update(bytes).digest("hex") === doc.sha256 };
}
