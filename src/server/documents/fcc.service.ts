import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { APPROVAL_SEQUENCE, type QuoteStatus } from "@/lib/engine/apu-engine";
import { STAGE_LABEL, STATUS_LABEL } from "@/lib/labels";
import { BusinessError, toFailure } from "@/server/quotes/budget.service";
import { budgetSnapshot, snapshotHash, verifyApproval } from "@/server/quotes/signature";
import { nextNumber } from "@/server/sequence";
import { fccFileName, renderFccPdf } from "./fcc-pdf";
import { loadFccData } from "./fcc.data";
import { readStoredFile, removeStoredFile, writeStoredFile } from "./storage";

/**
 * FCC oficial = PDF numerado (FCC-AA-NNNN), guardado y con su SHA-256 en
 * GeneratedDocument. Solo se emite desde una revisión aprobada cuyo presupuesto
 * recalculado coincide con el congelado al aprobar y con lo que firmaron las
 * tres etapas. Cualquier otro PDF es una vista previa con marca de agua.
 */

type Failure = { ok: false; error: string };
type Db = Parameters<typeof budgetSnapshot>[0];

export const FCC_OFFICIAL_STATUSES: readonly QuoteStatus[] = ["APROBADA", "ENVIADA", "ADJUDICADA", "EN_EJECUCION", "CERRADA", "FACTURADA"];

export const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** Motivo por el que no se puede emitir el FCC oficial (null = se puede). */
export function fccOfficialBlock(q: { status: QuoteStatus; isLocked: boolean }): string | null {
  if (q.status === "SUPERADA") return "Esta revisión fue superada: emita el FCC desde la revisión vigente.";
  if (q.status === "NO_ADJUDICADA") return "La cotización no fue adjudicada.";
  if (!q.isLocked || !FCC_OFFICIAL_STATUSES.includes(q.status)) {
    return "El FCC oficial se emite cuando la revisión está aprobada por Comercial, Gerencia Técnica y Finanzas. Mientras tanto, use la vista previa.";
  }
  return null;
}

/** Marca de agua de la vista previa según el estado. */
export function previewWatermark(q: { status: QuoteStatus; isLocked: boolean }): string {
  if (!fccOfficialBlock(q)) return "VISTA PREVIA";
  return q.isLocked ? STATUS_LABEL[q.status].toUpperCase() : "BORRADOR";
}

/** El presupuesto actual es exactamente el aprobado y las tres firmas verifican. */
export async function verifyApprovedContent(db: Db, quoteId: string): Promise<{ ok: true; contentHash: string } | Failure> {
  const q = await db.projectQuote.findUniqueOrThrow({
    where: { id: quoteId },
    select: {
      id: true,
      code: true,
      revision: true,
      lockedSnapshot: true,
      approvals: {
        select: { stage: true, decision: true, approverId: true, decidedAt: true, signedTotal: true, contentHash: true, signatureHash: true },
      },
    },
  });
  if (!q.lockedSnapshot) return { ok: false, error: "La revisión no tiene un presupuesto congelado al aprobar." };
  const hash = snapshotHash(await budgetSnapshot(db, quoteId));
  if (snapshotHash(q.lockedSnapshot) !== hash) {
    return {
      ok: false,
      error: "El presupuesto recalculado no coincide con el aprobado (¿cambió el calendario o algún dato maestro?). No se emite el FCC.",
    };
  }
  for (const stage of APPROVAL_SEQUENCE) {
    const a = q.approvals.find((x) => x.stage === stage);
    if (!a || a.decision !== "APROBADO") return { ok: false, error: `Falta la aprobación de ${STAGE_LABEL[stage]}.` };
    if (!verifyApproval(a, q)) return { ok: false, error: `La firma de ${STAGE_LABEL[stage]} no verifica.` };
    if (a.contentHash && a.contentHash !== hash) return { ok: false, error: `La firma de ${STAGE_LABEL[stage]} corresponde a otro contenido.` };
  }
  return { ok: true, contentHash: hash };
}

/** PDF no registrado, con marca de agua (cualquier estado). */
export async function renderFccPreview(quoteId: string, opts: { breakdown: boolean }) {
  const q = await prisma.projectQuote.findUniqueOrThrow({ where: { id: quoteId }, select: { code: true, revision: true, status: true, isLocked: true } });
  const data = await loadFccData(prisma, quoteId);
  const bytes = renderFccPdf(data, { breakdown: opts.breakdown, stamp: { kind: "preview", watermark: previewWatermark(q), issuedAt: new Date() } });
  return { bytes, fileName: `Vista previa ${fccFileName(q.code, q.revision, { breakdown: opts.breakdown })}` };
}

/** Emite y registra el FCC oficial. */
export async function generateOfficialFcc(
  quoteId: string,
  user: CurrentUser,
  opts: { breakdown: boolean },
): Promise<{ ok: true; id: string; number: string; fileName: string } | Failure> {
  let written: string | null = null;
  try {
    return await prisma.$transaction(
      async (tx) => {
        // Serializa con transiciones de estado y otras emisiones de la misma revisión
        await tx.$queryRaw`SELECT id FROM project_quotes WHERE id = ${quoteId} FOR UPDATE`;
        const q = await tx.projectQuote.findUniqueOrThrow({
          where: { id: quoteId },
          select: { code: true, revision: true, status: true, isLocked: true },
        });
        const blocked = fccOfficialBlock(q);
        if (blocked) throw new BusinessError(blocked);
        const integrity = await verifyApprovedContent(tx, quoteId);
        if (!integrity.ok) throw new BusinessError(integrity.error);

        const [data, issuer] = await Promise.all([
          loadFccData(tx, quoteId),
          tx.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true } }),
        ]);
        const issuedAt = new Date();
        const number = await nextNumber(tx, "FCC", issuedAt);
        const bytes = renderFccPdf(data, {
          breakdown: opts.breakdown,
          stamp: { kind: "official", number, contentHash: integrity.contentHash, issuedAt, issuedBy: issuer.name },
        });
        const hash = sha256(bytes);
        const storageKey = `fcc/${issuedAt.getUTCFullYear()}/${number}.pdf`;
        await writeStoredFile(storageKey, bytes);
        written = storageKey;

        const fileName = fccFileName(q.code, q.revision, { number, breakdown: opts.breakdown });
        const doc = await tx.generatedDocument.create({
          data: { type: "FCC", quoteId, fileName, storageKey, sha256: hash, showCostBreakdown: opts.breakdown, generatedById: user.id },
        });
        await tx.auditLog.create({
          data: {
            userId: user.id,
            action: "EXPORT",
            entity: "GeneratedDocument",
            entityId: doc.id,
            after: { type: "FCC", number, quoteId, code: q.code, revision: q.revision, breakdown: opts.breakdown, sha256: hash, contentHash: integrity.contentHash },
          },
        });
        return { ok: true as const, id: doc.id, number, fileName };
      },
      { timeout: 30_000 },
    );
  } catch (e) {
    if (written) await removeStoredFile(written).catch(() => undefined);
    return toFailure(e);
  }
}

export type StoredDocumentState = "OK" | "ALTERADO" | "SIN_ARCHIVO";

/** Archivo de un documento emitido + verificación contra su huella registrada. */
export async function openStoredDocument(documentId: string) {
  const doc = await prisma.generatedDocument.findUnique({
    where: { id: documentId },
    select: { id: true, type: true, quoteId: true, fileName: true, storageKey: true, sha256: true },
  });
  if (!doc) return null;
  const bytes = await readStoredFile(doc.storageKey);
  const state: StoredDocumentState = !bytes ? "SIN_ARCHIVO" : sha256(bytes) === doc.sha256 ? "OK" : "ALTERADO";
  return { doc, bytes, state };
}
