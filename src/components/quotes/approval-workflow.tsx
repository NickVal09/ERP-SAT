"use client";

/**
 * Aprobaciones de una revisión: estado + acciones del workflow, las tres
 * etapas de firma (Comercial → Gerencia Técnica → Finanzas), integridad del
 * documento e historial. Los datos llegan ya verificados desde el servidor.
 */
import * as React from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Circle,
  Clock,
  FileLock2,
  PenLine,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trophy,
  Undo2,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/tooltip";
import { QuoteTabs } from "@/components/quotes/quote-tabs";
import { ROLE_LABEL, STAGE_LABEL, STATUS_LABEL, WORK_ORDER_STATUS_LABEL } from "@/lib/labels";
import {
  CONTENT_CHANGED_HELP,
  QUOTE_ACTION_HELP,
  QUOTE_STATUS_HELP,
  SIGNATURE_INVALID_HELP,
  SIGNATURE_VALID_HELP,
  stageHelp,
  type StageState,
} from "@/lib/ui/help-texts";
import { cn, fmt } from "@/lib/utils";
import type { ApprovalPageData, ApprovalStageView } from "@/server/quotes/approval.queries";

type ActionResult = { ok: true; message?: string } | { ok: false; error: string };
type TransitionTo = ApprovalPageData["actions"][number];

interface Props {
  data: ApprovalPageData;
  transitionAction: (input: { quoteId: string; to: TransitionTo; note?: string }) => Promise<ActionResult>;
  signAction: (input: { quoteId: string; stage: ApprovalStageView["stage"]; decision: "APROBADO" | "RECHAZADO"; comments?: string }) => Promise<ActionResult>;
}

const shortHash = (h: string | null) => (h ? `${h.slice(0, 10)}…` : "—");

export function ApprovalWorkflow({ data, transitionAction, signAction }: Props) {
  const { quote, stages } = data;
  const [message, setMessage] = React.useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [isPending, startTransition] = React.useTransition();

  const run = (fn: () => Promise<ActionResult>, okText?: string) =>
    startTransition(async () => {
      setMessage(null);
      const res = await fn();
      setMessage(res.ok ? { kind: "ok", text: res.message ?? okText ?? "Listo." } : { kind: "error", text: res.error });
    });

  const transition = (to: TransitionTo, note?: string) => run(() => transitionAction({ quoteId: quote.id, to, note }), `Estado actualizado: ${STATUS_LABEL[to]}.`);

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-10">
      {/* Cabecera */}
      <header className="space-y-3 border-b pb-4">
        <QuoteTabs quoteId={quote.id} active="aprobaciones" />
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-lg font-semibold">
                {quote.code} <span className="text-muted-foreground">Rev {quote.revision}</span>
              </h1>
              <Hint help={QUOTE_STATUS_HELP[quote.status]} side="bottom">
                <Badge variant={quote.isLocked ? "secondary" : "outline"}>
                  {quote.isLocked && <FileLock2 className="size-3" />} {STATUS_LABEL[quote.status]}
                </Badge>
              </Hint>
            </div>
            <p className="text-sm text-muted-foreground">
              {quote.title} · {quote.clientName}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Total con IGV</p>
            <p className="font-mono text-2xl font-semibold tabular-nums">{fmt.currency(quote.total, quote.currency)}</p>
          </div>
        </div>
      </header>

      {message && (
        <div
          role={message.kind === "error" ? "alert" : "status"}
          className={cn(
            "rounded-md border px-3 py-2 text-sm",
            message.kind === "error" ? "border-destructive/50 bg-destructive/10 text-destructive" : "border-emerald-500/40 bg-emerald-500/10",
          )}
        >
          {message.text}
        </div>
      )}

      <StatusPanel data={data} pending={isPending} onTransition={transition} />

      {/* Etapas */}
      <section aria-labelledby="stages-title" className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 id="stages-title" className="text-sm font-semibold">
            Firmas {data.previousRound && <span className="font-normal text-muted-foreground">· ronda anterior (se reinician al reenviar)</span>}
          </h2>
          <p className="text-xs text-muted-foreground">Secuencial: cada etapa firma después de la anterior</p>
        </div>
        <ol className="grid gap-3 md:grid-cols-3">
          {stages.map((s, i) => (
            <StageCard
              key={s.stage}
              index={i + 1}
              stage={s}
              total={quote.total}
              currency={quote.currency}
              contentHash={data.contentHash}
              skipped={s.decision === "PENDIENTE" && stages.some((x) => x.decision === "RECHAZADO")}
              pending={isPending}
              onSign={(decision, comments) => run(() => signAction({ quoteId: quote.id, stage: s.stage, decision, comments }))}
            />
          ))}
        </ol>
      </section>

      <IntegrityPanel data={data} />

      {/* Historial */}
      <section aria-labelledby="history-title" className="space-y-2">
        <h2 id="history-title" className="text-sm font-semibold">Historial</h2>
        {data.history.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin movimientos registrados.</p>
        ) : (
          <ol className="divide-y rounded-md border text-sm">
            {data.history.map((h) => (
              <li key={h.id} className="grid gap-x-4 px-3 py-2 sm:grid-cols-[10.5rem_1fr]">
                <time dateTime={h.at} className="text-xs tabular-nums text-muted-foreground sm:pt-0.5">
                  {fmt.dateTime(h.at)}
                </time>
                <div className="min-w-0">
                  <span>{h.text}</span>
                  {h.userName && <span className="text-muted-foreground"> · {h.userName}</span>}
                  {h.note && <p className="mt-0.5 text-xs italic text-muted-foreground">“{h.note}”</p>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

// --- Estado y acciones ----------------------------------------------------------

function StatusPanel({ data, pending, onTransition }: { data: ApprovalPageData; pending: boolean; onTransition: (to: TransitionTo, note?: string) => void }) {
  const { quote, stages, actions } = data;
  const [lostOpen, setLostOpen] = React.useState(false);
  const [lostReason, setLostReason] = React.useState("");
  const current = stages.find((s) => s.isCurrent);
  const rejected = stages.find((s) => s.decision === "RECHAZADO");
  const can = (to: TransitionTo) => actions.includes(to);

  let text: React.ReactNode;
  switch (quote.status) {
    case "BORRADOR":
      text = rejected
        ? `Rechazada por ${STAGE_LABEL[rejected.stage]} en la ronda anterior. Corrija el presupuesto y vuelva a enviarla.`
        : "Aún no se envía a aprobación. Al enviarla, el presupuesto queda en solo lectura y se piden las firmas de Comercial → Gerencia Técnica → Finanzas.";
      break;
    case "EN_REVISION":
      text = (
        <>
          Esperando la firma de <b>{current ? STAGE_LABEL[current.stage] : "—"}</b>. El presupuesto está en solo lectura; para cambiarlo, retírela de
          aprobación (se anulan las firmas de esta ronda).
        </>
      );
      break;
    case "RECHAZADA":
      text = (
        <>
          Rechazada por <b>{rejected ? STAGE_LABEL[rejected.stage] : "—"}</b>
          {rejected?.comments && <>: “{rejected.comments}”</>}. Reábrala para corregir el presupuesto y volver a enviarla.
        </>
      );
      break;
    case "APROBADA":
      text = `Aprobada y bloqueada${quote.lockedAt ? ` (${fmt.dateTime(quote.lockedAt)})` : ""}. Lista para enviarse al cliente; cualquier cambio requiere una nueva revisión.`;
      break;
    case "ENVIADA":
      text = `Enviada al cliente${quote.sentAt ? ` (${fmt.dateTime(quote.sentAt)})` : ""}. Registre el resultado cuando el cliente responda.`;
      break;
    case "ADJUDICADA":
      text = quote.workOrder
        ? "Adjudicada. Se generaron la orden de trabajo, las reservas de stock y la SolPed de los materiales faltantes."
        : "Adjudicada. Genere la orden de trabajo desde el módulo de Operaciones.";
      break;
    case "NO_ADJUDICADA":
      text = `No adjudicada${quote.lostReason ? `: “${quote.lostReason}”` : ""}.`;
      break;
    case "SUPERADA":
      text = "Esta revisión fue reemplazada por una posterior. Sus firmas se conservan como registro.";
      break;
    default:
      text = STATUS_LABEL[quote.status];
  }

  return (
    <section aria-label="Estado del workflow" className="space-y-3 rounded-lg border bg-muted/30 p-4">
      <p className="text-sm">{text}</p>
      {quote.workOrder && (
        <p className="text-sm">
          Orden de trabajo:{" "}
          <Link href={`/operaciones/${quote.workOrder.id}`} className="font-mono font-medium text-brand-blue underline-offset-2 hover:underline">
            {quote.workOrder.number}
          </Link>{" "}
          <span className="text-muted-foreground">({WORK_ORDER_STATUS_LABEL[quote.workOrder.status] ?? quote.workOrder.status})</span>
        </p>
      )}
      {actions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {can("EN_REVISION") && (
            <Hint help={QUOTE_ACTION_HELP.EN_REVISION} asChild>
              <Button onClick={() => onTransition("EN_REVISION")} disabled={pending}>
                <Send /> Enviar a aprobación
              </Button>
            </Hint>
          )}
          {can("BORRADOR") && quote.status === "RECHAZADA" && (
            <Hint help={QUOTE_ACTION_HELP.REABRIR} asChild>
              <Button onClick={() => onTransition("BORRADOR")} disabled={pending}>
                <RotateCcw /> Reabrir para corrección
              </Button>
            </Hint>
          )}
          {can("BORRADOR") && quote.status === "EN_REVISION" && (
            <Hint help={QUOTE_ACTION_HELP.RETIRAR} asChild>
              <Button
                variant="outline"
                disabled={pending}
                onClick={() => {
                  if (window.confirm("¿Retirar de aprobación? Se anularán las firmas de esta ronda y el presupuesto volverá a ser editable.")) onTransition("BORRADOR");
                }}
              >
                <Undo2 /> Retirar de aprobación
              </Button>
            </Hint>
          )}
          {can("ENVIADA") && (
            <Hint help={QUOTE_ACTION_HELP.ENVIADA} asChild>
              <Button onClick={() => onTransition("ENVIADA")} disabled={pending}>
                <Send /> Marcar como enviada al cliente
              </Button>
            </Hint>
          )}
          {can("ADJUDICADA") && (
            <Hint help={QUOTE_ACTION_HELP.ADJUDICADA} asChild>
              <Button onClick={() => onTransition("ADJUDICADA")} disabled={pending}>
                <Trophy /> Adjudicada
              </Button>
            </Hint>
          )}
          {can("NO_ADJUDICADA") && !lostOpen && (
            <Hint help={QUOTE_ACTION_HELP.NO_ADJUDICADA} asChild>
              <Button variant="outline" onClick={() => setLostOpen(true)} disabled={pending}>
                <XCircle /> No adjudicada
              </Button>
            </Hint>
          )}
        </div>
      )}
      {lostOpen && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (lostReason.trim()) onTransition("NO_ADJUDICADA", lostReason);
          }}
        >
          <input
            autoFocus
            aria-label="Motivo de no adjudicación"
            placeholder="Motivo (precio, plazo, alcance…)"
            value={lostReason}
            onChange={(e) => setLostReason(e.target.value)}
            className="h-9 min-w-[16rem] flex-1 rounded-md border border-input bg-background px-3 text-sm"
          />
          <Button type="submit" variant="destructive" disabled={pending || !lostReason.trim()}>
            Registrar
          </Button>
          <Button type="button" variant="ghost" onClick={() => setLostOpen(false)}>
            Cancelar
          </Button>
        </form>
      )}
    </section>
  );
}

// --- Etapa de firma ---------------------------------------------------------------

function StageCard({
  index,
  stage: s,
  total,
  currency,
  contentHash,
  skipped,
  pending,
  onSign,
}: {
  index: number;
  stage: ApprovalStageView;
  total: number;
  currency: "PEN" | "USD";
  contentHash: string;
  /** Etapa posterior a un rechazo: ya no se firmará en esta ronda */
  skipped: boolean;
  pending: boolean;
  onSign: (decision: "APROBADO" | "RECHAZADO", comments?: string) => void;
}) {
  const [comments, setComments] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const signed = s.decision !== "PENDIENTE";

  const state: { icon: React.ReactNode; label: StageState; tone: string } = s.decision === "APROBADO"
    ? { icon: <CheckCircle2 className="size-4 text-emerald-600" />, label: "Aprobado", tone: "border-emerald-500/40" }
    : s.decision === "RECHAZADO"
      ? { icon: <XCircle className="size-4 text-destructive" />, label: "Rechazado", tone: "border-destructive/50" }
      : s.isCurrent
        ? { icon: <Clock className="size-4 text-amber-600" />, label: "Pendiente", tone: "border-amber-500/50 ring-1 ring-amber-500/30" }
        : skipped
          ? { icon: <Circle className="size-4 text-muted-foreground/50" />, label: "No aplica", tone: "opacity-60" }
          : { icon: <Circle className="size-4 text-muted-foreground" />, label: "En espera", tone: "" };

  return (
    <li className={cn("flex flex-col gap-3 rounded-lg border p-4", state.tone)} aria-current={s.isCurrent ? "step" : undefined}>
      <Hint help={stageHelp(s.stage, state.label)} asChild>
        {/* Toda la cabecera de la etapa muestra la ayuda (ratón, foco o pulsación larga) */}
        <div
          tabIndex={0}
          className="-m-1 flex cursor-help items-start justify-between gap-2 rounded-md p-1 outline-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div>
            <p className="text-xs text-muted-foreground">Etapa {index}</p>
            <h3 className="font-semibold">{STAGE_LABEL[s.stage]}</h3>
            <p className="text-xs text-muted-foreground">Rol: {ROLE_LABEL[s.role] ?? s.role}</p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium">
            {state.icon} {state.label}
          </span>
        </div>
      </Hint>

      {signed && (
        <div className="space-y-2 text-sm">
          <p>
            <span className="font-medium">{s.approverName ?? "—"}</span>
            {s.decidedAt && <span className="block text-xs text-muted-foreground">{fmt.dateTime(s.decidedAt)}</span>}
          </p>
          {s.comments && <p className="border-l-2 pl-2 text-xs italic text-muted-foreground">“{s.comments}”</p>}
          {s.signedTotal != null && (
            <p className="text-xs text-muted-foreground">
              Total firmado <span className="font-mono tabular-nums text-foreground">{fmt.currency(s.signedTotal, currency)}</span>
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {s.signatureValid ? (
              <Hint help={SIGNATURE_VALID_HELP}>
                <Badge variant="success">
                  <ShieldCheck className="size-3" /> Firma válida
                </Badge>
              </Hint>
            ) : (
              <Hint help={SIGNATURE_INVALID_HELP}>
                <Badge variant="destructive">
                  <ShieldAlert className="size-3" /> Firma no válida
                </Badge>
              </Hint>
            )}
            {s.contentMatches === false && (
              <Hint help={CONTENT_CHANGED_HELP}>
                <Badge variant="warning">Contenido distinto</Badge>
              </Hint>
            )}
          </div>
          <p className="font-mono text-[10px] text-muted-foreground" title={s.signatureHash ?? undefined}>
            firma {shortHash(s.signatureHash)}
          </p>
        </div>
      )}

      {s.isCurrent && s.canSign && (
        <form
          className="mt-auto space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            onSign("APROBADO", comments.trim() || undefined);
          }}
        >
          <textarea
            aria-label={`Comentarios de ${STAGE_LABEL[s.stage]}`}
            placeholder="Comentarios (obligatorio si rechaza)"
            value={comments}
            onChange={(e) => setComments(e.target.value)}
            rows={3}
            className="w-full resize-y rounded-md border border-input bg-background px-2 py-1.5 text-sm"
          />
          <p className="text-xs text-muted-foreground">
            Firmará <span className="font-mono text-foreground">{fmt.currency(total, currency)}</span> · contenido{" "}
            <span className="font-mono" title={contentHash}>
              {shortHash(contentHash)}
            </span>
          </p>
          {error && <p className="text-xs text-destructive">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={pending}>
              <PenLine /> Aprobar y firmar
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="text-destructive"
              disabled={pending}
              onClick={() => {
                if (!comments.trim()) return setError("Escriba el motivo del rechazo.");
                setError(null);
                onSign("RECHAZADO", comments.trim());
              }}
            >
              <XCircle /> Rechazar
            </Button>
          </div>
        </form>
      )}

      {s.isCurrent && !s.canSign && (
        <p className="mt-auto text-xs text-muted-foreground">
          Esperando la firma de un usuario con rol {ROLE_LABEL[s.role] ?? s.role}.
          {s.blockedReason && <span className="mt-1 block text-amber-700 dark:text-amber-300">{s.blockedReason}</span>}
        </p>
      )}
    </li>
  );
}

// --- Integridad ----------------------------------------------------------------------

function IntegrityPanel({ data }: { data: ApprovalPageData }) {
  const signed = data.stages.filter((s) => s.decision !== "PENDIENTE");
  if (signed.length === 0) return null;
  const allValid = signed.every((s) => s.signatureValid);
  const contentOk = signed.every((s) => s.contentMatches !== false) && data.signaturesAgree;

  return (
    <section aria-label="Integridad del documento" className="space-y-1.5 rounded-lg border p-4 text-sm">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold">
        {allValid && contentOk ? <ShieldCheck className="size-4 text-emerald-600" /> : <ShieldAlert className="size-4 text-destructive" />}
        Integridad
      </h2>
      <ul className="space-y-1 text-xs text-muted-foreground">
        <li>{allValid ? "✓ Todas las firmas se verifican contra los datos registrados." : "✗ Hay firmas que no coinciden con los datos registrados."}</li>
        <li>
          {contentOk
            ? `✓ Lo firmado coincide con el presupuesto ${data.contentIsFrozen ? "congelado al aprobar" : "actual"}.`
            : "✗ El presupuesto no coincide con lo que se firmó."}
        </li>
        <li className="font-mono" title={data.contentHash}>
          Huella del contenido {data.contentIsFrozen ? "(congelado)" : "(actual)"}: {shortHash(data.contentHash)}
        </li>
      </ul>
    </section>
  );
}
