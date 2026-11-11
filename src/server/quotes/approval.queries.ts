import "server-only";
import { prisma } from "@/server/db";
import { hasPermission, type CurrentUser } from "@/server/auth/rbac";
import { APPROVAL_SEQUENCE, approvalOutcome, canSignStage, canTransition, STAGE_ROLE, type ApprovalStage, type QuoteStatus } from "@/lib/engine/apu-engine";
import { STAGE_LABEL, STATUS_LABEL } from "@/lib/labels";
import { isManualTransition } from "./approval.service";
import { budgetSnapshot, snapshotHash, verifyApproval } from "./signature";

export interface ApprovalStageView {
  stage: ApprovalStage;
  role: string;
  decision: "PENDIENTE" | "APROBADO" | "RECHAZADO";
  approverName: string | null;
  decidedAt: string | null;
  comments: string | null;
  signedTotal: number | null;
  signatureHash: string | null;
  contentHash: string | null;
  /** La firma recalculada coincide con la guardada */
  signatureValid: boolean;
  /** Lo firmado coincide con el contenido actual (o el congelado si está bloqueada) */
  contentMatches: boolean | null;
  isCurrent: boolean;
  canSign: boolean;
  /** Por qué el usuario actual no puede firmar esta etapa (si le compete) */
  blockedReason: string | null;
}

export interface HistoryEntry {
  id: string;
  at: string;
  userName: string | null;
  text: string;
  note: string | null;
}

export type ApprovalPageData = Awaited<ReturnType<typeof loadApprovalPage>>;

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export async function loadApprovalPage(quoteId: string, user: CurrentUser) {
  const q = await prisma.projectQuote.findUniqueOrThrow({
    where: { id: quoteId },
    include: {
      client: { select: { businessName: true } },
      approvals: { include: { approver: { select: { name: true } } } },
      workOrder: { select: { id: true, number: true, status: true } },
    },
  });
  const status = q.status as QuoteStatus;

  // Huella del contenido: la congelada si la revisión está bloqueada; si no, la actual
  const lockedHash = q.lockedSnapshot ? snapshotHash(q.lockedSnapshot) : null;
  const current = await budgetSnapshot(prisma, quoteId);
  const currentHash = snapshotHash(current);
  const referenceHash = lockedHash ?? currentHash;
  const referenceTotal = q.isLocked ? q.cacheTotal.toNumber() : current.summary.total;

  const outcome = approvalOutcome(q.approvals);
  const mayApprove = hasPermission(user, "quote", "APPROVE");
  const byStage = new Map(q.approvals.map((a) => [a.stage, a]));

  const stages: ApprovalStageView[] = APPROVAL_SEQUENCE.map((stage) => {
    const a = byStage.get(stage);
    const isCurrent = status === "EN_REVISION" && outcome.outcome === "PENDIENTE" && outcome.nextStage === stage;
    const check = isCurrent ? canSignStage(user, stage, q.approvals) : null;
    const signed = a != null && a.decision !== "PENDIENTE";
    return {
      stage,
      role: STAGE_ROLE[stage],
      decision: a?.decision ?? "PENDIENTE",
      approverName: a?.approver?.name ?? null,
      decidedAt: a?.decidedAt?.toISOString() ?? null,
      comments: a?.comments ?? null,
      signedTotal: a?.signedTotal?.toNumber() ?? null,
      signatureHash: a?.signatureHash ?? null,
      contentHash: a?.contentHash ?? null,
      signatureValid: signed ? verifyApproval(a, q) : false,
      contentMatches: !signed ? null : a.contentHash ? a.contentHash === referenceHash : a.signedTotal?.toNumber() === referenceTotal,
      isCurrent,
      canSign: isCurrent && mayApprove && check?.ok === true,
      blockedReason: isCurrent && check && !check.ok && (mayApprove || user.roles.includes(STAGE_ROLE[stage])) ? check.reason : null,
    };
  });

  const logs = await prisma.auditLog.findMany({
    where: { entityId: quoteId, entity: { in: ["ProjectQuote", "ProjectQuote.budget"] } },
    orderBy: { createdAt: "desc" },
    take: 60,
    include: { user: { select: { name: true } } },
  });
  const history: HistoryEntry[] = logs.map((l) => {
    const after = obj(l.after);
    const before = obj(l.before);
    let text: string;
    switch (l.action) {
      case "STATUS_CHANGE":
        text = `${STATUS_LABEL[before.status as QuoteStatus] ?? before.status ?? "—"} → ${STATUS_LABEL[after.status as QuoteStatus] ?? after.status}`;
        break;
      case "APPROVE":
        text = `${after.decision === "RECHAZADO" ? "Rechazó" : "Aprobó"} la etapa ${STAGE_LABEL[after.stage as ApprovalStage] ?? after.stage}`;
        break;
      case "UPDATE":
        text = typeof after.total === "number" ? `Guardó el presupuesto (total ${after.total.toLocaleString("es-PE", { minimumFractionDigits: 2 })})` : "Guardó el presupuesto";
        break;
      case "CREATE_REVISION":
        text = `Creó la revisión desde ${after.from ?? "la anterior"}`;
        break;
      default:
        text = l.action;
    }
    return { id: l.id, at: l.createdAt.toISOString(), userName: l.user?.name ?? null, text, note: typeof after.note === "string" ? after.note : null };
  });

  const mayUpdate = hasPermission(user, "quote", "UPDATE");
  const actions = (["EN_REVISION", "BORRADOR", "ENVIADA", "ADJUDICADA", "NO_ADJUDICADA"] as const).filter(
    (to) => mayUpdate && canTransition(status, to) && isManualTransition(status, to),
  );

  return {
    quote: {
      id: q.id,
      code: q.code,
      revision: q.revision,
      title: q.title,
      clientName: q.client.businessName,
      status,
      isLocked: q.isLocked,
      currency: q.currency as "PEN" | "USD",
      total: referenceTotal,
      lockedAt: q.lockedAt?.toISOString() ?? null,
      sentAt: q.sentAt?.toISOString() ?? null,
      lostReason: q.lostReason,
      /** Orden de trabajo generada al adjudicar (trazabilidad cotización → OT) */
      workOrder: q.workOrder ? { id: q.workOrder.id, number: q.workOrder.number, status: q.workOrder.status as string } : null,
    },
    contentHash: referenceHash,
    contentIsFrozen: lockedHash != null,
    /** Todas las firmas aprobadas cubren el mismo contenido */
    signaturesAgree: new Set(q.approvals.filter((a) => a.decision === "APROBADO" && a.contentHash).map((a) => a.contentHash)).size <= 1,
    stages,
    history,
    actions: [...actions],
    /** La ronda mostrada pertenece a un envío anterior (tras rechazo) */
    previousRound: status === "BORRADOR" && q.approvals.some((a) => a.decision !== "PENDIENTE"),
  };
}
