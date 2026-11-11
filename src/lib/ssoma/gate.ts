/**
 * Verificación SSOMA del parte diario: bloquea el ENVÍO y la APROBACIÓN si falta
 * la charla de 5 minutos, si algún trabajador no está habilitado (SCTR / EMO) o si
 * una partida de alto riesgo trabajada ese día no tiene su PETAR autorizado.
 * Lógica pura: el servicio arma la entrada con la base de datos.
 */
import { fieldFitness } from "@/lib/hr/tareo";
import { PETAR_LABEL, type PetarType } from "@/lib/ssoma/catalog";

export interface GateWorker {
  name: string;
  isActive?: boolean;
  sctrExpiry: string | null;
  emoExpiry: string | null;
  emoResult: "APTO" | "APTO_CON_RESTRICCIONES" | "NO_APTO" | null;
}

export interface GateTask {
  wbsItemId: string;
  code: string;
  description: string;
  petar: PetarType[];
}

export interface GatePermit {
  number: string;
  type: PetarType;
  status: "BORRADOR" | "AUTORIZADO" | "CERRADO" | "ANULADO";
  /** Partidas cubiertas; vacío = toda la obra ese día */
  wbsItemIds: string[];
}

export interface GateInput {
  logDate: string;
  talk: { topic: string; attendeeCount: number } | null;
  workers: GateWorker[];
  /** Partidas trabajadas en el parte (avance, personal o equipos) con los PETAR que exigen */
  tasks: GateTask[];
  /** PETAR de la OT con fecha del parte */
  permits: GatePermit[];
}

export interface GateItem {
  key: "CHARLA" | "HABILITACION" | "PETAR";
  ok: boolean;
  label: string;
  detail: string;
}

export interface GateResult {
  ok: boolean;
  items: GateItem[];
  blocks: string[];
}

const VALID: GatePermit["status"][] = ["AUTORIZADO", "CERRADO"];

export function safetyGate(input: GateInput): GateResult {
  const items: GateItem[] = [];

  // 1) Charla de 5 minutos registrada con tema y asistentes
  const talkOk = !!input.talk && input.talk.topic.trim().length > 0 && input.talk.attendeeCount > 0;
  items.push({
    key: "CHARLA",
    ok: talkOk,
    label: "Charla de 5 minutos",
    detail: talkOk ? `«${input.talk!.topic}» · ${input.talk!.attendeeCount} asistente(s)` : "No hay charla registrada para la OT en esta fecha y turno (SSOMA › Charlas: tema y asistentes).",
  });

  // 2) Personal habilitado en la fecha del parte (SCTR y EMO vigentes, EMO apto)
  const unfit = input.workers
    .map((w) => ({ w, fit: fieldFitness({ sctrExpiry: w.sctrExpiry, emoExpiry: w.emoExpiry, emoResult: w.emoResult, isActive: w.isActive }, input.logDate) }))
    .filter((x) => !x.fit.ok);
  items.push({
    key: "HABILITACION",
    ok: unfit.length === 0,
    label: "SCTR y EMO del personal",
    detail: unfit.length === 0 ? `${input.workers.length} trabajador(es) habilitado(s)` : unfit.map((x) => `${x.w.name}: ${x.fit.blocks.join(", ")}`).join(" · "),
  });

  // 3) PETAR autorizado para cada partida de alto riesgo trabajada
  const missing: string[] = [];
  for (const t of input.tasks) {
    for (const type of t.petar) {
      const covered = input.permits.some((p) => p.type === type && VALID.includes(p.status) && (p.wbsItemIds.length === 0 || p.wbsItemIds.includes(t.wbsItemId)));
      if (!covered) missing.push(`${PETAR_LABEL[type]} para la partida ${t.code} ${t.description}`);
    }
  }
  const highRisk = input.tasks.filter((t) => t.petar.length > 0);
  items.push({
    key: "PETAR",
    ok: missing.length === 0,
    label: "PETAR firmados (alto riesgo)",
    detail:
      missing.length > 0
        ? `Falta PETAR autorizado: ${missing.join(" · ")}`
        : highRisk.length === 0
          ? "Ninguna partida trabajada exige PETAR"
          : `${highRisk.length} partida(s) de alto riesgo con PETAR autorizado`,
  });

  const blocks = items.filter((i) => !i.ok).map((i) => `${i.label}: ${i.detail}`);
  return { ok: blocks.length === 0, items, blocks };
}
