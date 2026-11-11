/**
 * Control de revisiones (Rev A, B, C…) y máquina de estados de la cotización.
 *
 *   BORRADOR ──► EN_REVISION ──► APROBADA ──► ENVIADA ──► ADJUDICADA ──► EN_EJECUCION ──► CERRADA ──► FACTURADA
 *                                                                                   └──────────────────► FACTURADA
 *      ▲              │                          │
 *      └── RECHAZADA ◄┘                          └──► NO_ADJUDICADA
 *
 * Desde APROBADA (inclusive) la revisión queda BLOQUEADA: cualquier cambio exige
 * clonarla a la revisión siguiente; la anterior pasa a SUPERADA.
 */
import type { QuoteStatus } from "./types";

export const LOCKED_STATUSES: readonly QuoteStatus[] = [
  "APROBADA",
  "ENVIADA",
  "ADJUDICADA",
  "NO_ADJUDICADA",
  "EN_EJECUCION",
  "CERRADA",
  "SUPERADA",
  "FACTURADA",
];

export const QUOTE_TRANSITIONS: Readonly<Record<QuoteStatus, readonly QuoteStatus[]>> = {
  BORRADOR: ["EN_REVISION"],
  EN_REVISION: ["APROBADA", "RECHAZADA", "BORRADOR"],
  RECHAZADA: ["BORRADOR"],
  APROBADA: ["ENVIADA", "SUPERADA"],
  ENVIADA: ["ADJUDICADA", "NO_ADJUDICADA", "SUPERADA"],
  ADJUDICADA: ["EN_EJECUCION"],
  NO_ADJUDICADA: [],
  EN_EJECUCION: ["CERRADA", "FACTURADA"],
  CERRADA: ["FACTURADA"],
  SUPERADA: [],
  FACTURADA: [],
};

/**
 * Estados desde los que se puede crear una nueva revisión (clonación). La
 * revisión de origen pasa a SUPERADA. Un BORRADOR/RECHAZADA se corrige en la
 * misma revisión (RECHAZADA → BORRADOR).
 */
export const REVISABLE_STATUSES: readonly QuoteStatus[] = ["APROBADA", "ENVIADA"];

export class QuoteLockedError extends Error {
  constructor(code: string, revision: string, status?: QuoteStatus) {
    super(
      status === "EN_REVISION"
        ? `La cotización ${code} Rev ${revision} está en aprobación. Retírela de aprobación para modificarla.`
        : `La cotización ${code} Rev ${revision} está bloqueada. Cree una nueva revisión para modificarla.`,
    );
    this.name = "QuoteLockedError";
  }
}

export class InvalidTransitionError extends Error {
  constructor(from: QuoteStatus, to: QuoteStatus) {
    super(`Transición no permitida: ${from} → ${to}`);
    this.name = "InvalidTransitionError";
  }
}

/**
 * Editable solo en BORRADOR / RECHAZADA sin bloqueo. EN_REVISION no bloquea la
 * revisión (no congela snapshot) pero sí impide editar: lo que firma Comercial
 * debe ser exactamente lo que luego firman Gerencia Técnica y Finanzas.
 */
export function isQuoteEditable(q: { status: QuoteStatus; isLocked: boolean }): boolean {
  return !q.isLocked && !LOCKED_STATUSES.includes(q.status) && q.status !== "EN_REVISION";
}

export function assertQuoteEditable(q: { code: string; revision: string; status: QuoteStatus; isLocked: boolean }): void {
  if (!isQuoteEditable(q)) throw new QuoteLockedError(q.code, q.revision, q.status);
}

export function canTransition(from: QuoteStatus, to: QuoteStatus): boolean {
  return QUOTE_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: QuoteStatus, to: QuoteStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

/** ¿El nuevo estado bloquea la revisión? */
export function locksOn(status: QuoteStatus): boolean {
  return LOCKED_STATUSES.includes(status);
}

/** 0 → "A", 25 → "Z", 26 → "AA", 27 → "AB"… (estilo columnas de Excel) */
export function revisionLabel(index: number): string {
  if (!Number.isInteger(index) || index < 0) throw new RangeError("Índice de revisión inválido");
  let n = index + 1;
  let label = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

export function revisionIndex(label: string): number {
  if (!/^[A-Z]+$/.test(label)) throw new RangeError(`Revisión inválida: ${label}`);
  return [...label].reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
}

export function nextRevision(current: { revisionNumber: number }): { revision: string; revisionNumber: number } {
  const revisionNumber = current.revisionNumber + 1;
  return { revision: revisionLabel(revisionNumber), revisionNumber };
}

// --- Workflow de aprobación ---------------------------------------------------

export type ApprovalStage = "COMERCIAL" | "GERENCIA_TECNICA" | "FINANZAS";
export type ApprovalDecision = "PENDIENTE" | "APROBADO" | "RECHAZADO";

export const APPROVAL_SEQUENCE: readonly ApprovalStage[] = ["COMERCIAL", "GERENCIA_TECNICA", "FINANZAS"];

/** Rol que firma cada etapa */
export const STAGE_ROLE: Readonly<Record<ApprovalStage, string>> = {
  COMERCIAL: "COMERCIAL",
  GERENCIA_TECNICA: "GERENTE_TECNICO",
  FINANZAS: "FINANZAS",
};

/**
 * Resultado consolidado: RECHAZADA si alguna etapa rechaza; APROBADA si todas
 * aprueban; si no, la siguiente etapa pendiente (secuencial).
 */
export function approvalOutcome(approvals: { stage: ApprovalStage; decision: ApprovalDecision }[]):
  | { outcome: "RECHAZADA" | "APROBADA" }
  | { outcome: "PENDIENTE"; nextStage: ApprovalStage } {
  const byStage = new Map(approvals.map((a) => [a.stage, a.decision]));
  if ([...byStage.values()].includes("RECHAZADO")) return { outcome: "RECHAZADA" };
  const next = APPROVAL_SEQUENCE.find((s) => byStage.get(s) !== "APROBADO");
  return next ? { outcome: "PENDIENTE", nextStage: next } : { outcome: "APROBADA" };
}

/**
 * ¿Puede `user` firmar `stage` ahora? Exige (1) que sea la etapa que toca,
 * (2) el rol de la etapa (ADMIN puede suplir cualquier rol) y (3) segregación
 * de funciones: nadie firma dos etapas de la misma ronda, ni siquiera ADMIN.
 */
export function canSignStage(
  user: { id: string; roles: readonly string[] },
  stage: ApprovalStage,
  approvals: { stage: ApprovalStage; decision: ApprovalDecision; approverId: string | null }[],
): { ok: true } | { ok: false; reason: string } {
  const state = approvalOutcome(approvals);
  if (state.outcome !== "PENDIENTE" || state.nextStage !== stage) {
    return { ok: false, reason: "No es el turno de esta etapa." };
  }
  if (!user.roles.includes(STAGE_ROLE[stage]) && !user.roles.includes("ADMIN")) {
    return { ok: false, reason: `Requiere el rol ${STAGE_ROLE[stage]}.` };
  }
  if (approvals.some((a) => a.stage !== stage && a.decision !== "PENDIENTE" && a.approverId === user.id)) {
    return { ok: false, reason: "Ya firmó otra etapa de esta ronda; la firma debe ser de otra persona." };
  }
  return { ok: true };
}

/** Datos que cubre la firma de una etapa. */
export interface ApprovalSignatureInput {
  quoteId: string;
  code: string;
  revision: string;
  stage: ApprovalStage;
  decision: "APROBADO" | "RECHAZADO";
  userId: string;
  /** Total con IGV firmado */
  total: number;
  decidedAt: Date;
  /** SHA-256 del contenido del presupuesto (snapshot del motor). Ausente en firmas antiguas. */
  contentHash?: string | null;
}

/** Texto canónico que se hashea (SHA-256) para firmar o verificar una etapa. */
export function approvalSignaturePayload(x: ApprovalSignatureInput): string {
  return stableStringify({ ...x, contentHash: x.contentHash ?? undefined });
}

/**
 * JSON canónico (claves ordenadas) del snapshot a firmar. El hash SHA-256 se
 * calcula en el servidor: crypto.createHash("sha256").update(stableStringify(x)).
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(",")}}`;
}
