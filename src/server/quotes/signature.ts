import "server-only";
import { createHash, createHmac } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { approvalSignaturePayload, calculateQuote, stableStringify, type ApprovalStage, type ApprovalSignatureInput } from "@/lib/engine/apu-engine";
import { loadCalcInput } from "./budget.queries";

/**
 * Firmas de aprobación.
 *
 *  contentHash   = SHA-256(JSON canónico del snapshot del motor: partidas + resumen)
 *  signatureHash = HMAC-SHA256(SIGNATURE_SECRET, approvalSignaturePayload(...))
 *
 * Con HMAC, quien edite la BD (total, fecha, firmante) no puede rehacer una firma
 * válida sin la clave del servidor. SIGNATURE_SECRET es independiente de
 * AUTH_SECRET: rotar la clave de sesiones no invalida las firmas.
 *
 * Firmas antiguas (sin contentHash) usaban SHA-256 simple; se siguen verificando.
 */

type Db = Parameters<typeof loadCalcInput>[0];

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function signingKey(): string {
  const key = process.env.SIGNATURE_SECRET;
  if (!key || key.length < 32) throw new Error("Configure SIGNATURE_SECRET (mín. 32 caracteres) en .env para firmar aprobaciones.");
  return key;
}

export function signApproval(input: ApprovalSignatureInput & { contentHash: string }): string {
  return createHmac("sha256", signingKey()).update(approvalSignaturePayload(input)).digest("hex");
}

/** Resultado del motor que firman las etapas y que se congela al aprobar. */
export async function budgetSnapshot(db: Db, quoteId: string) {
  const calc = calculateQuote(await loadCalcInput(db, quoteId));
  return {
    summary: calc.summary,
    workingDays: calc.workingDays,
    rows: calc.rows.map((r) => ({
      id: r.id,
      code: r.code,
      itemType: r.itemType,
      quantity: r.quantity,
      unitCost: r.unitCostWithSupervision,
      total: r.totalWithSupervision,
    })),
  };
}

export const snapshotHash = (snapshot: unknown) => sha256(stableStringify(snapshot));

export interface StoredApproval {
  stage: ApprovalStage;
  decision: "PENDIENTE" | "APROBADO" | "RECHAZADO";
  approverId: string | null;
  decidedAt: Date | null;
  signedTotal: Prisma.Decimal | null;
  contentHash: string | null;
  signatureHash: string | null;
}

/** Recalcula la firma con los datos guardados y la compara con la almacenada. */
export function verifyApproval(a: StoredApproval, quote: { id: string; code: string; revision: string }): boolean {
  if (a.decision === "PENDIENTE" || !a.signatureHash || !a.approverId || !a.decidedAt || a.signedTotal == null) return false;
  const input: ApprovalSignatureInput = {
    quoteId: quote.id,
    code: quote.code,
    revision: quote.revision,
    stage: a.stage,
    decision: a.decision,
    userId: a.approverId,
    total: a.signedTotal.toNumber(),
    decidedAt: a.decidedAt,
    contentHash: a.contentHash,
  };
  if (!a.contentHash) return sha256(approvalSignaturePayload(input)) === a.signatureHash; // formato anterior
  try {
    return signApproval({ ...input, contentHash: a.contentHash }) === a.signatureHash;
  } catch {
    return false; // sin clave configurada no se puede verificar
  }
}
