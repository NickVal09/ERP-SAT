/**
 * Legajo técnico de seguridad de la obra: PETS por partida, PETAR exigidos e IPERC
 * inicial. Lógica pura (sin BD): la usan el servicio al generar la OT y las pruebas.
 */
import { findProcedure, guidesFor } from "@/lib/library/procedures";
import { PETAR_TYPES, probabilityIndex, riskLevel, suggestedSeverity, type PetarType } from "@/lib/ssoma/catalog";

/** PETS / instructivos sugeridos para una partida por su descripción (guías por actividad). */
export function suggestProcedures(description: string): string[] {
  return [...new Set(guidesFor(description).flatMap((g) => g.documents))];
}

/** PETAR que exigen los procedimientos (solo los PETS de alto riesgo traen `petar`). */
export function petarFor(procedureCodes: Iterable<string>): PetarType[] {
  const set = new Set<PetarType>();
  for (const c of procedureCodes) for (const t of findProcedure(c)?.petar ?? []) set.add(t);
  return PETAR_TYPES.filter((t) => set.has(t));
}

export interface SafetyTask {
  wbsItemId: string;
  code: string;
  description: string;
  procedureCodes: string[];
}

export interface SafetyFileProcedure {
  code: string;
  version: string;
  title: string;
  docType: string;
  petar: PetarType[];
  wbsItemIds: string[];
}

/** Documento cargado por los usuarios a la biblioteca (sin peligros ni PETAR estructurados). */
export interface UploadedProcedure {
  code: string;
  version: string;
  title: string;
  docType: string;
}

/** Agrupa los PETS de la obra con las partidas en que aplican (orden de la primera aparición). */
export function compileProcedures(tasks: SafetyTask[], uploaded: ReadonlyMap<string, UploadedProcedure> = new Map()): SafetyFileProcedure[] {
  const byCode = new Map<string, SafetyFileProcedure>();
  for (const t of tasks) {
    for (const code of t.procedureCodes) {
      const p = findProcedure(code) ?? uploaded.get(code.toUpperCase());
      if (!p) continue;
      const petar: PetarType[] = "petar" in p && Array.isArray(p.petar) ? [...p.petar] : [];
      const cur: SafetyFileProcedure = byCode.get(p.code) ?? { code: p.code, version: p.version, title: p.title, docType: p.docType, petar, wbsItemIds: [] };
      if (!cur.wbsItemIds.includes(t.wbsItemId)) cur.wbsItemIds.push(t.wbsItemId);
      byCode.set(p.code, cur);
    }
  }
  return [...byCode.values()];
}

export interface IpercDraft {
  wbsItemId: string | null;
  activity: string;
  task: string;
  hazard: string;
  risk: string;
  peopleIdx: number;
  procedureIdx: number;
  trainingIdx: number;
  exposureIdx: number;
  severity: number;
  controls: string;
  residualProb: number;
  residualSeverity: number;
  procedureCode: string;
}

/** Riesgo asociado al peligro (texto corto para la matriz). */
function riskOf(hazard: string) {
  const h = hazard.toLowerCase();
  if (/ca[ií]da de personas|ca[ií]da desde/.test(h)) return "Lesiones graves o muerte por caída a distinto nivel";
  if (/ca[ií]da de (objetos|la carga)/.test(h)) return "Golpes o aplastamiento por caída de objetos";
  if (/el[eé]ctric|energizaci|tensi[oó]n|arco|retroalimentaci/.test(h)) return "Electrocución o quemaduras por arco eléctrico";
  if (/incendio|explosi|chispa|inflamable/.test(h)) return "Quemaduras, incendio o explosión";
  if (/atm[oó]sfera|ox[ií]geno|gases|t[oó]xica/.test(h)) return "Asfixia o intoxicación";
  if (/humos|polvo|s[ií]lice/.test(h)) return "Enfermedad respiratoria";
  if (/atrapamiento|aplastamiento|volcadura/.test(h)) return "Atrapamiento o aplastamiento";
  if (/corte|proyecci|golpe/.test(h)) return "Cortes, golpes o lesiones oculares";
  if (/sobreesfuerzo|manipulaci/.test(h)) return "Lesiones musculoesqueléticas";
  if (/suspensi/.test(h)) return "Trauma por suspensión";
  return "Lesión al personal";
}

/**
 * IPERC inicial: una fila por peligro de cada PETS de cada partida, con la
 * evaluación por defecto (4–12 personas, procedimiento existente, personal
 * parcialmente entrenado, exposición eventual) y el riesgo residual con los
 * controles del PETS. El supervisor SSOMA la ajusta en campo.
 */
export function buildIperc(tasks: SafetyTask[]): IpercDraft[] {
  const rows: IpercDraft[] = [];
  for (const t of tasks) {
    for (const code of t.procedureCodes) {
      const p = findProcedure(code);
      if (!p || p.docType !== "PETS") continue;
      for (const [hazard, control] of p.hazards) {
        const severity = suggestedSeverity(hazard);
        rows.push({
          wbsItemId: t.wbsItemId,
          activity: `${t.code} ${t.description}`.slice(0, 300),
          task: p.title,
          hazard,
          risk: riskOf(hazard),
          peopleIdx: 2,
          procedureIdx: 1,
          trainingIdx: 2,
          exposureIdx: 2,
          severity,
          controls: control,
          // Con los controles del PETS: personal entrenado y exposición controlada
          residualProb: 1 + 1 + 1 + 2,
          residualSeverity: severity,
          procedureCode: p.code,
        });
      }
    }
  }
  return rows;
}

/** Nivel inicial y residual de una fila de la matriz. */
export function ipercLevels(r: { peopleIdx: number; procedureIdx: number; trainingIdx: number; exposureIdx: number; severity: number; residualProb?: number | null; residualSeverity?: number | null }) {
  const probability = probabilityIndex(r);
  const initial = riskLevel(probability, r.severity);
  const residual = r.residualProb != null && r.residualSeverity != null ? riskLevel(r.residualProb, r.residualSeverity) : null;
  return { probability, initial, residual };
}
