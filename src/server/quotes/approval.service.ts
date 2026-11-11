import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import {
  APPROVAL_SEQUENCE,
  approvalOutcome,
  assertTransition,
  canSignStage,
  locksOn,
  type ApprovalStage,
  type QuoteStatus,
} from "@/lib/engine/apu-engine";
import { STAGE_LABEL } from "@/lib/labels";
import { createWorkOrderForQuote, type WorkOrderCreated } from "@/server/operations/work-order.service";
import { BusinessError, toFailure } from "./budget.service";
import { freezeCalendar } from "./frozen-calendar";
import { budgetSnapshot, signApproval, snapshotHash } from "./signature";

/**
 * Workflow de la cotización:
 *
 *   BORRADOR ──enviar──► EN_REVISION ──firmas C → GT → F──► APROBADA (bloqueada) ──► ENVIADA ──► ADJUDICADA (→ OT) / NO_ADJUDICADA
 *       ▲                    │  └── cualquier rechazo ──► RECHAZADA ──reabrir──┐
 *       └──── retirar ───────┘                                                 │
 *       └──────────────────────────────────────────────────────────────────────┘
 *
 * APROBADA y RECHAZADA solo se alcanzan firmando; SUPERADA solo creando una revisión.
 */

type Tx = Prisma.TransactionClient;
type Failure = { ok: false; error: string };

/** Transiciones que un usuario dispara a mano (con permiso quote:UPDATE). */
export const MANUAL_TRANSITIONS: Readonly<Partial<Record<QuoteStatus, readonly QuoteStatus[]>>> = {
  BORRADOR: ["EN_REVISION"],
  EN_REVISION: ["BORRADOR"],
  RECHAZADA: ["BORRADOR"],
  APROBADA: ["ENVIADA"],
  ENVIADA: ["ADJUDICADA", "NO_ADJUDICADA"],
};

export function isManualTransition(from: QuoteStatus, to: QuoteStatus): boolean {
  return MANUAL_TRANSITIONS[from]?.includes(to) ?? false;
}

async function applyTransition(tx: Tx, quoteId: string, to: QuoteStatus, user: CurrentUser, opts: { note?: string } = {}): Promise<WorkOrderCreated | null> {
  const q = await tx.projectQuote.findUniqueOrThrow({ where: { id: quoteId } });
  assertTransition(q.status, to);
  const data: Prisma.ProjectQuoteUpdateInput = { status: to };

  if (to === "EN_REVISION") {
    const snap = await budgetSnapshot(tx, quoteId);
    if (!snap.rows.some((r) => r.itemType === "PARTIDA")) throw new BusinessError("El presupuesto no tiene partidas.");
    if (!(snap.summary.total > 0)) throw new BusinessError("El total de la cotización es cero.");
    // Nueva ronda: las firmas de rondas anteriores quedan solo en el historial
    await tx.quoteApproval.deleteMany({ where: { quoteId } });
    await tx.quoteApproval.createMany({ data: APPROVAL_SEQUENCE.map((stage) => ({ quoteId, stage })) });
    // Desde aquí las firmas cubren los días hábiles: el calendario queda fijo
    data.frozenCalendar = (await freezeCalendar(tx, q)) as unknown as Prisma.InputJsonValue;
  }
  // De vuelta en borrador se vuelve a usar el calendario vigente
  if (to === "BORRADOR") data.frozenCalendar = Prisma.DbNull;
  // Al retirar, las firmas parciales dejan de tener sentido; tras un rechazo se
  // conservan para que el motivo siga visible hasta el próximo envío.
  if (q.status === "EN_REVISION" && to === "BORRADOR") await tx.quoteApproval.deleteMany({ where: { quoteId } });

  if (locksOn(to) && !q.isLocked) {
    data.isLocked = true;
    data.lockedAt = new Date();
    data.lockedSnapshot = (await budgetSnapshot(tx, quoteId)) as unknown as Prisma.InputJsonValue;
  }
  if (to === "ENVIADA") data.sentAt = new Date();
  if (to === "ADJUDICADA") data.awardedAt = new Date();
  if (to === "NO_ADJUDICADA") {
    if (!opts.note?.trim()) throw new BusinessError("Indique el motivo por el que no se adjudicó.");
    data.lostReason = opts.note.trim();
  }

  await tx.projectQuote.update({ where: { id: quoteId }, data });
  await tx.auditLog.create({
    data: {
      userId: user.id,
      action: "STATUS_CHANGE",
      entity: "ProjectQuote",
      entityId: quoteId,
      before: { status: q.status },
      after: { status: to, ...(opts.note?.trim() ? { note: opts.note.trim() } : {}) },
    },
  });
  // Buena pro: nace la Orden de Trabajo con reservas y SolPed de faltantes (misma transacción)
  return to === "ADJUDICADA" ? createWorkOrderForQuote(tx, quoteId, user) : null;
}

/** Cambio de estado manual (enviar, retirar, reabrir, enviar al cliente, adjudicación). */
export async function transitionQuoteStatus(
  quoteId: string,
  to: QuoteStatus,
  user: CurrentUser,
  opts: { note?: string } = {},
): Promise<{ ok: true; workOrder: WorkOrderCreated | null } | Failure> {
  try {
    const workOrder = await prisma.$transaction(async (tx) => {
      const q = await tx.projectQuote.findUniqueOrThrow({ where: { id: quoteId }, select: { status: true } });
      if (!isManualTransition(q.status, to)) {
        throw new BusinessError(
          to === "APROBADA" || to === "RECHAZADA"
            ? "La aprobación o el rechazo se registran con las firmas de cada etapa."
            : `No se puede pasar de ${q.status} a ${to} desde aquí.`,
        );
      }
      return applyTransition(tx, quoteId, to, user, opts);
    });
    return { ok: true, workOrder };
  } catch (e) {
    return toFailure(e);
  }
}

/**
 * Firma una etapa. La firma cubre: cotización, revisión, etapa, decisión,
 * firmante, total con IGV, fecha y el hash del contenido del presupuesto. Si la
 * etapa rechaza, la cotización pasa a RECHAZADA; si Finanzas aprueba, a APROBADA
 * (bloqueada, con el snapshot congelado). Todo en una sola transacción.
 */
export async function decideApproval(
  quoteId: string,
  stage: ApprovalStage,
  decision: "APROBADO" | "RECHAZADO",
  user: CurrentUser,
  comments?: string,
): Promise<{ ok: true; outcome: "PENDIENTE" | "APROBADA" | "RECHAZADA" } | Failure> {
  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const q = await tx.projectQuote.findUniqueOrThrow({ where: { id: quoteId }, include: { approvals: true } });
      if (q.status !== "EN_REVISION") throw new BusinessError("La cotización no está en aprobación.");
      const allowed = canSignStage(user, stage, q.approvals);
      if (!allowed.ok) throw new BusinessError(allowed.reason);
      const note = comments?.trim() || null;
      if (decision === "RECHAZADO" && !note) throw new BusinessError("Indique el motivo del rechazo.");

      const snapshot = await budgetSnapshot(tx, quoteId);
      const contentHash = snapshotHash(snapshot);
      const drift = q.approvals.find((a) => a.decision === "APROBADO" && a.contentHash && a.contentHash !== contentHash);
      if (drift) {
        throw new BusinessError(`El presupuesto cambió después de la firma de ${STAGE_LABEL[drift.stage]}. Retírelo de aprobación y vuelva a enviarlo.`);
      }

      const total = new Prisma.Decimal(snapshot.summary.total).toDecimalPlaces(4);
      const decidedAt = new Date();
      const signatureHash = signApproval({
        quoteId, code: q.code, revision: q.revision, stage, decision, userId: user.id, total: total.toNumber(), decidedAt, contentHash,
      });

      // Condicional: si dos personas firman a la vez, solo una gana
      const { count } = await tx.quoteApproval.updateMany({
        where: { quoteId, stage, decision: "PENDIENTE" },
        data: { decision, approverId: user.id, decidedAt, comments: note, signedTotal: total, contentHash, signatureHash },
      });
      if (count !== 1) throw new BusinessError("Esta etapa acaba de ser firmada por otra persona. Recargue la página.");

      await tx.auditLog.create({
        data: { userId: user.id, action: "APPROVE", entity: "ProjectQuote", entityId: quoteId, after: { stage, decision, total: total.toNumber(), signatureHash, ...(note ? { note } : {}) } },
      });

      const after = approvalOutcome(q.approvals.map((a) => (a.stage === stage ? { ...a, decision } : a)));
      if (after.outcome !== "PENDIENTE") await applyTransition(tx, quoteId, after.outcome, user);
      return after.outcome;
    });
    return { ok: true, outcome };
  } catch (e) {
    return toFailure(e);
  }
}
