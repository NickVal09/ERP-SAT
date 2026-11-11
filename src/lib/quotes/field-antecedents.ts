import type { TdrCondition, TdrItem, TdrTerm } from "./tdr-parser";

/**
 * Antecedentes técnicos de una cotización (TDR del cliente y visitas técnicas)
 * que se muestran al costear. Se registran en una revisión y valen para todas
 * las revisiones del mismo código.
 */

export const VISIT_REQUIREMENTS = [
  ["needsScaffold", "Andamios", "Trabajo en altura con andamio certificado: montaje, inspección y tarjeta."],
  ["needsManlift", "Manlift", "Plataforma elevadora (manlift) con operador acreditado."],
  ["needsLoto", "LOTO", "Bloqueo y etiquetado de energías (LOTO) coordinado con el cliente."],
  ["needsPetar", "PETAR", "Permiso escrito para trabajo de alto riesgo (PETAR) antes de iniciar."],
] as const;

export type VisitRequirementKey = (typeof VISIT_REQUIREMENTS)[number][0];

export interface FieldVisitSummary {
  id: string;
  visitDate: string;
  revision: string;
  attendees: string[];
  clientContact: string | null;
  clientContactRole: string | null;
  accessibility: string | null;
  interferences: string | null;
  needsScaffold: boolean;
  needsManlift: boolean;
  needsLoto: boolean;
  needsPetar: boolean;
  otherRequirements: string | null;
  notes: string | null;
  photoCount: number;
}

export interface TdrItemGroup {
  docId: string;
  fileName: string;
  revision: string;
  reviewed: boolean;
  items: TdrItem[];
}

export interface FieldAntecedents {
  tdrCount: number;
  visitCount: number;
  latestVisit: FieldVisitSummary | null;
  /** Plazo del TDR más reciente que lo indica */
  term: (TdrTerm & { fileName: string }) | null;
  /** Condiciones comerciales de los TDR (sin repetir) */
  conditions: TdrCondition[];
  /** Partidas sugeridas por TDR */
  itemGroups: TdrItemGroup[];
  /** Códigos de la tabla de unidades (para agregar partidas al presupuesto) */
  unitCodes: string[];
}

export const dayTypeLabel = (t: TdrTerm["dayType"]) => (t === "CALENDARIO" ? "calendario" : t === "HABILES" ? "hábiles" : "");

export function termLabel(term: Pick<TdrTerm, "days" | "dayType"> | null): string | null {
  if (!term?.days) return null;
  return `${term.days} ${term.days === 1 ? "día" : "días"}${term.dayType ? ` ${dayTypeLabel(term.dayType)}` : ""}`;
}

/** Unidad de una partida sugerida → código registrado (las no registradas pasan a «und»). */
export function budgetUnit(unit: string | null, unitCodes: readonly string[]): { code: string; mapped: boolean } {
  if (unit && unitCodes.includes(unit)) return { code: unit, mapped: true };
  const lower = unit?.toLowerCase();
  const match = lower ? unitCodes.find((c) => c.toLowerCase() === lower) : undefined;
  if (match) return { code: match, mapped: true };
  return { code: unitCodes.includes("und") ? "und" : (unitCodes[0] ?? "und"), mapped: false };
}
