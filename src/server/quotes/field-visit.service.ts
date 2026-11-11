import "server-only";
import { mkdir, readFile, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Prisma } from "@prisma/client";
import type { CurrentUser } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import type { PreparedPhoto } from "@/server/operations/evidence";
import { todayInLima } from "@/lib/quotes/new-quote";
import { fieldVisitSchema, MAX_VISIT_PHOTOS, type FieldVisitInput } from "@/lib/validation/tdr";
import { BusinessError, toFailure } from "./budget.service";
import { safeSegment, workingQuote } from "./tdr.service";

/**
 * Visita técnica en campo previa a la cotización: quién fue, con quién se
 * coordinó en planta, condiciones encontradas (accesos, interferencias) y lo
 * que exigirá el trabajo (andamios, manlift, LOTO, PETAR…), con hasta 6 fotos.
 *
 *   storage/visitas/<quoteId>/<fotoId>.<ext>     (FIELD_VISIT_STORAGE_DIR para cambiar la raíz)
 *
 * Las fotos llegan comprimidas desde el navegador y se validan con
 * preparePhoto (imagen real, medidas, SHA-256). Mismas reglas de permisos y de
 * revisiones que el TDR (ver tdr.service.ts).
 */

export function visitRoot(): string {
  return path.resolve(process.env.FIELD_VISIT_STORAGE_DIR || path.join(process.cwd(), "storage", "visitas"));
}

function resolveKey(key: string): string {
  const root = visitRoot();
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error(`Ruta de foto inválida: ${key}`);
  return full;
}

async function writeVisitPhoto(key: string, bytes: Buffer) {
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes, { flag: "wx" });
}

async function removeVisitPhotos(keys: string[]) {
  await Promise.all(
    keys.map(async (k) => {
      try {
        await unlink(resolveKey(k));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("No se pudo borrar la foto de la visita", k, e);
      }
    }),
  );
}

/** Borra la carpeta de fotos de visitas de una revisión (para quien elimine la cotización). */
export async function removeQuoteVisitFolder(quoteId: string) {
  await rm(resolveKey(safeSegment(quoteId)), { recursive: true, force: true });
}

export async function readVisitPhoto(photoId: string) {
  const photo = await prisma.fieldVisitPhoto.findUnique({ where: { id: photoId }, select: { fileKey: true, mimeType: true } });
  if (!photo) return null;
  try {
    return { photo, bytes: await readFile(resolveKey(photo.fileKey)) };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { photo, bytes: null };
    throw e;
  }
}

const flags = (v: { needsScaffold: boolean; needsManlift: boolean; needsLoto: boolean; needsPetar: boolean }) =>
  [v.needsScaffold && "andamios", v.needsManlift && "manlift", v.needsLoto && "LOTO", v.needsPetar && "PETAR"].filter(Boolean).join(", ") || "ninguno";

/**
 * Crea o actualiza una visita. `uploads` trae las fotos nuevas ya validadas
 * (clave = nombre en el FormData: foto1…foto6).
 */
export async function saveFieldVisit(user: CurrentUser, raw: FieldVisitInput, uploads: Map<string, PreparedPhoto>) {
  const written: string[] = [];
  try {
    const parsed = fieldVisitSchema.safeParse(raw);
    if (!parsed.success) throw new BusinessError(parsed.error.issues[0]?.message ?? "Datos de la visita inválidos.");
    const input = parsed.data;
    if (input.visitDate > todayInLima()) throw new BusinessError("La fecha de la inspección no puede ser posterior a hoy.");
    const quote = await workingQuote(input.quoteId);

    const existing = input.id
      ? await prisma.fieldVisit.findUnique({ where: { id: input.id }, include: { photos: true, quote: { select: { code: true, revision: true } } } })
      : null;
    if (input.id && (!existing || existing.quote.code !== quote.code)) throw new BusinessError("La visita ya no existe o pertenece a otra cotización. Recargue la página.");
    // Las fotos de una visita viven en la carpeta de la revisión donde se registró
    const ownerQuoteId = existing?.quoteId ?? quote.id;

    const existingIds = new Set(existing?.photos.map((p) => p.id) ?? []);
    const kept = input.photos.flatMap((p, sortOrder) => (p.id ? [{ id: p.id, caption: p.caption, sortOrder }] : []));
    if (kept.some((p) => !existingIds.has(p.id))) throw new BusinessError("Una de las fotos ya no existe. Recargue la página.");
    const added = input.photos.flatMap((p, sortOrder) => {
      if (!p.upload) return [];
      const prep = uploads.get(p.upload);
      if (!prep) throw new BusinessError(`Falta el archivo de la foto ${sortOrder + 1}.`);
      return [{ prep, caption: p.caption, sortOrder, key: `${safeSegment(ownerQuoteId)}/${prep.id}.${prep.ext}` }];
    });
    if (kept.length + added.length > MAX_VISIT_PHOTOS) throw new BusinessError(`Máximo ${MAX_VISIT_PHOTOS} fotos por visita.`);
    const keptIds = new Set(kept.map((p) => p.id));
    const removed = existing?.photos.filter((p) => !keptIds.has(p.id)) ?? [];

    for (const p of added) {
      await writeVisitPhoto(p.key, p.prep.bytes);
      written.push(p.key);
    }

    const data = {
      visitDate: new Date(`${input.visitDate}T00:00:00Z`),
      attendees: input.attendees,
      clientContact: input.clientContact,
      clientContactRole: input.clientContactRole,
      accessibility: input.accessibility,
      interferences: input.interferences,
      needsScaffold: input.needsScaffold,
      needsManlift: input.needsManlift,
      needsLoto: input.needsLoto,
      needsPetar: input.needsPetar,
      otherRequirements: input.otherRequirements,
      notes: input.notes,
    };

    const id = await prisma.$transaction(async (tx) => {
      const visit = existing
        ? await tx.fieldVisit.update({ where: { id: existing.id }, data })
        : await tx.fieldVisit.create({ data: { ...data, quoteId: quote.id, createdById: user.id } });
      if (removed.length) await tx.fieldVisitPhoto.deleteMany({ where: { id: { in: removed.map((p) => p.id) }, visitId: visit.id } });
      for (const p of kept) await tx.fieldVisitPhoto.update({ where: { id: p.id }, data: { caption: p.caption, sortOrder: p.sortOrder } });
      if (added.length) {
        await tx.fieldVisitPhoto.createMany({
          data: added.map((p) => ({
            id: p.prep.id,
            visitId: visit.id,
            sortOrder: p.sortOrder,
            caption: p.caption,
            fileKey: p.key,
            mimeType: p.prep.mimeType,
            sizeBytes: p.prep.bytes.length,
            width: p.prep.width,
            height: p.prep.height,
            sha256: p.prep.sha256,
            uploadedById: user.id,
          })),
        });
      }
      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: existing ? "UPDATE" : "CREATE",
          entity: "FieldVisit",
          entityId: visit.id,
          before: existing
            ? { visitDate: existing.visitDate.toISOString().slice(0, 10), requirements: flags(existing), photos: existing.photos.length }
            : undefined,
          after: {
            quote: `${quote.code} Rev ${existing?.quote.revision ?? quote.revision}`,
            visitDate: input.visitDate,
            attendees: input.attendees,
            requirements: flags(input),
            photos: kept.length + added.length,
          },
        },
      });
      return visit.id;
    });
    await removeVisitPhotos(removed.map((p) => p.fileKey));
    return { ok: true as const, id, created: !existing };
  } catch (e) {
    await removeVisitPhotos(written);
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") {
      return { ok: false as const, error: "La visita cambió mientras la editaba (otra persona la modificó o eliminó). Recargue la página." };
    }
    return toFailure(e);
  }
}

export async function deleteFieldVisit(user: CurrentUser, quoteId: string, visitId: string) {
  try {
    const quote = await workingQuote(quoteId);
    const visit = await prisma.fieldVisit.findUnique({
      where: { id: visitId },
      include: { photos: { select: { fileKey: true } }, quote: { select: { code: true, revision: true } } },
    });
    if (!visit || visit.quote.code !== quote.code) throw new BusinessError("La visita ya no existe o pertenece a otra cotización. Recargue la página.");
    await prisma.$transaction([
      prisma.fieldVisit.delete({ where: { id: visit.id } }),
      prisma.auditLog.create({
        data: {
          userId: user.id,
          action: "DELETE",
          entity: "FieldVisit",
          entityId: visit.id,
          before: {
            quote: `${visit.quote.code} Rev ${visit.quote.revision}`,
            visitDate: visit.visitDate.toISOString().slice(0, 10),
            attendees: visit.attendees as Prisma.InputJsonValue,
            requirements: flags(visit),
            photos: visit.photos.length,
          },
        },
      }),
    ]);
    await removeVisitPhotos(visit.photos.map((p) => p.fileKey));
    return { ok: true as const };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") return { ok: false as const, error: "La visita ya fue eliminada. Recargue la página." };
    return toFailure(e);
  }
}
