/**
 * Catálogos del módulo de Seguridad y Salud en el Trabajo (SSOMA): tipos de PETAR
 * con sus condiciones críticas, EPP específico, código de colores de inspección
 * pre-uso y escalas de la matriz IPERC (RM 050-2013-TR).
 *
 * Isomórfico (sin Prisma): lo usan los servicios, las páginas y las pruebas.
 */

export const PETAR_TYPES = ["ALTURA", "CALIENTE", "ESPACIO_CONFINADO", "ELECTRICO_LOTO"] as const;
export type PetarType = (typeof PETAR_TYPES)[number];

export const PETAR_LABEL: Record<PetarType, string> = {
  ALTURA: "Trabajo en altura",
  CALIENTE: "Trabajo en caliente",
  ESPACIO_CONFINADO: "Espacio confinado",
  ELECTRICO_LOTO: "Riesgo eléctrico / bloqueo LOTO",
};

export const PETAR_SHORT: Record<PetarType, string> = {
  ALTURA: "Altura",
  CALIENTE: "Caliente",
  ESPACIO_CONFINADO: "Esp. confinado",
  ELECTRICO_LOTO: "Eléctrico / LOTO",
};

export interface ChecklistItem {
  key: string;
  label: string;
}

/** Condiciones críticas comunes a todo PETAR. */
const COMMON: ChecklistItem[] = [
  { key: "ats", label: "ATS de la cuadrilla elaborado y difundido" },
  { key: "habilitacion", label: "Personal con SCTR y EMO vigentes, capacitado en la tarea" },
  { key: "pets", label: "PETS de la tarea difundido a la cuadrilla" },
  { key: "area", label: "Área delimitada y señalizada" },
  { key: "emergencia", label: "Plan de respuesta a emergencias y comunicación disponibles" },
];

/** Condiciones críticas por tipo de PETAR (se responden SÍ / NO / N.A.). */
export const PETAR_CHECKLIST: Record<PetarType, ChecklistItem[]> = {
  ALTURA: [
    ...COMMON,
    { key: "andamio", label: "Andamio certificado con tarjeta verde del día / escalera inspeccionada" },
    { key: "anclaje", label: "Puntos de anclaje ≥ 22,2 kN (5000 lb) identificados o línea de vida instalada" },
    { key: "arnes", label: "Arnés de cuerpo entero y línea de anclaje doble con absorbedor inspeccionados" },
    { key: "objetos", label: "Herramientas amarradas y área inferior delimitada (caída de objetos)" },
    { key: "rescate", label: "Plan de rescate con equipo disponible (rescate < 15 min)" },
    { key: "clima", label: "Sin viento fuerte, lluvia intensa ni tormenta eléctrica" },
  ],
  CALIENTE: [
    ...COMMON,
    { key: "combustibles", label: "Materiales combustibles retirados o cubiertos en un radio de 11 m" },
    { key: "extintor", label: "Extintor PQS operativo a menos de 3 m del punto de trabajo" },
    { key: "vigia", label: "Vigía contra incendios durante el trabajo y 30 min después" },
    { key: "equipo", label: "Máquina de soldar, cables, mangueras y válvulas antirretorno inspeccionados" },
    { key: "gases", label: "Atmósfera libre de gases inflamables (medición LEL < 10 %)" },
    { key: "biombos", label: "Biombos / mantas ignífugas para proteger a terceros" },
  ],
  ESPACIO_CONFINADO: [
    ...COMMON,
    { key: "atmosfera", label: "Medición de gases: O₂ 19,5–23,5 %, LEL < 10 %, CO < 25 ppm, H₂S < 10 ppm" },
    { key: "ventilacion", label: "Ventilación forzada instalada y operando" },
    { key: "aislamiento", label: "Energías y líneas de proceso aisladas, bloqueadas y etiquetadas" },
    { key: "vigia", label: "Vigía permanente en el acceso, con registro de ingreso y salida" },
    { key: "rescate", label: "Trípode, winche y arnés de rescate en el acceso" },
    { key: "comunicacion", label: "Comunicación continua entre el interior y el vigía" },
  ],
  ELECTRICO_LOTO: [
    ...COMMON,
    { key: "fuentes", label: "Fuentes de energía identificadas en el diagrama unifilar con el dueño del equipo" },
    { key: "bloqueo", label: "Candado y tarjeta personal de cada trabajador en cada punto de aislamiento" },
    { key: "ausencia", label: "Ausencia de tensión verificada con detector probado antes y después" },
    { key: "residual", label: "Energía residual descargada (condensadores, resortes, presión)" },
    { key: "tierra", label: "Puesta a tierra temporal instalada (media tensión / circuitos expuestos)" },
    { key: "dielectrico", label: "Herramientas aisladas y escaleras dieléctricas" },
  ],
};

/** EPP específico que se verifica en cada tipo de PETAR. */
export const PETAR_PPE: Record<PetarType, string[]> = {
  ALTURA: ["Arnés de cuerpo entero", "Línea de anclaje doble con absorbedor", "Casco con barbiquejo", "Bolsa portaherramientas"],
  CALIENTE: ["Careta de soldar", "Casaca y pantalón de cuero", "Escarpines y guantes de caña larga", "Respirador para humos metálicos", "Careta facial para esmerilar"],
  ESPACIO_CONFINADO: ["Detector multigás calibrado", "Respirador / equipo autónomo según medición", "Arnés con argolla dorsal para rescate", "Linterna antiexplosiva"],
  ELECTRICO_LOTO: ["Detector de tensión", "Guantes dieléctricos clase según tensión", "Careta facial con protección contra arco", "Ropa ignífuga (categoría de arco)", "Candados y tarjetas personales"],
};

export type ChecklistAnswer = "SI" | "NO" | "NA";

/** Un PETAR se autoriza solo si ninguna condición crítica quedó en NO ni sin responder. */
export function checklistIssues(items: ChecklistItem[], answers: Record<string, ChecklistAnswer | undefined>): string[] {
  const issues: string[] = [];
  for (const it of items) {
    const a = answers[it.key];
    if (!a) issues.push(`Sin responder: ${it.label}`);
    else if (a === "NO") issues.push(`No cumple: ${it.label}`);
  }
  return issues;
}

// --- Código de colores de inspección pre-uso -------------------------------------------

export interface ColorOfMonth {
  name: string;
  /** Color para mostrar la cinta en pantalla */
  hex: string;
}

/**
 * Cinta del mes (inspección pre-uso de herramientas, extensiones y accesorios de izaje).
 * Valor por defecto: se cambia en SSOMA › Inspecciones (CompanySetting "ssoma.colorCode").
 */
export const DEFAULT_COLOR_CODE: ColorOfMonth[] = [
  { name: "Blanco", hex: "#f8fafc" },
  { name: "Azul", hex: "#2563eb" },
  { name: "Amarillo", hex: "#facc15" },
  { name: "Verde", hex: "#16a34a" },
  { name: "Rojo", hex: "#dc2626" },
  { name: "Naranja", hex: "#f97316" },
  { name: "Blanco", hex: "#f8fafc" },
  { name: "Azul", hex: "#2563eb" },
  { name: "Amarillo", hex: "#facc15" },
  { name: "Verde", hex: "#16a34a" },
  { name: "Rojo", hex: "#dc2626" },
  { name: "Naranja", hex: "#f97316" },
];

export const MONTH_NAMES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Setiembre", "Octubre", "Noviembre", "Diciembre"];

/** "2026-11-09" → "2026-11" */
export const periodOf = (isoDate: string) => isoDate.slice(0, 7);

export function colorFor(period: string, code: ColorOfMonth[] = DEFAULT_COLOR_CODE): ColorOfMonth {
  const m = Number(period.slice(5, 7));
  return code[(m - 1 + 12) % 12] ?? DEFAULT_COLOR_CODE[0]!;
}

/** Valida y completa el código guardado (12 meses con nombre y color hex). */
export function normalizeColorCode(raw: unknown): ColorOfMonth[] {
  if (!Array.isArray(raw) || raw.length !== 12) return DEFAULT_COLOR_CODE;
  return raw.map((c, i) => {
    const o = c as Partial<ColorOfMonth> | null;
    const name = typeof o?.name === "string" && o.name.trim() ? o.name.trim().slice(0, 30) : DEFAULT_COLOR_CODE[i]!.name;
    const hex = typeof o?.hex === "string" && /^#[0-9a-f]{6}$/i.test(o.hex) ? o.hex : DEFAULT_COLOR_CODE[i]!.hex;
    return { name, hex };
  });
}

/** Checklist de inspección pre-uso (herramientas eléctricas, extensiones, equipos de medición). */
export const TOOL_CHECKLIST: ChecklistItem[] = [
  { key: "carcasa", label: "Carcasa y mangos sin fisuras ni piezas sueltas" },
  { key: "cable", label: "Cable, enchufe y extensión sin empalmes, cortes ni aislamiento dañado" },
  { key: "interruptor", label: "Interruptor / gatillo y parada funcionan" },
  { key: "guardas", label: "Guardas y protecciones instaladas (disco, broca, partes móviles)" },
  { key: "accesorios", label: "Accesorios (disco, broca, puntas) en buen estado y del tamaño correcto" },
  { key: "calibracion", label: "Equipos de medición: calibración vigente, puntas y batería en buen estado" },
  { key: "rotulo", label: "Rótulo de identificación legible" },
];

/** Una inspección es APTA si ningún punto quedó marcado como deficiente (null = no aplica). */
export function inspectionResult(answers: Record<string, boolean | null | undefined>): "APTO" | "NO_APTO" {
  return Object.values(answers).some((v) => v === false) ? "NO_APTO" : "APTO";
}

// --- EPP --------------------------------------------------------------------------

export const PPE_CATALOG = [
  "Casco de seguridad con barbiquejo",
  "Lentes de seguridad",
  "Zapatos de seguridad dieléctricos",
  "Guantes de cuero",
  "Guantes dieléctricos",
  "Ropa de trabajo con cintas reflectivas",
  "Tapones auditivos",
  "Orejeras",
  "Respirador con filtros",
  "Arnés de cuerpo entero",
  "Línea de anclaje doble con absorbedor",
  "Careta de soldar",
  "Careta facial",
  "Chaleco reflectivo",
  "Bloqueador solar",
];

export const PPE_REASONS: Record<string, string> = {
  INGRESO: "Ingreso / inducción",
  REPOSICION: "Reposición programada",
  DETERIORO: "Cambio por deterioro",
  PERDIDA: "Pérdida",
};

// --- IPERC (RM 050-2013-TR, Anexo 3) --------------------------------------------------

export const IPERC_INDEX = {
  people: ["1 a 3 personas", "4 a 12 personas", "Más de 12 personas"],
  procedure: ["Existen, son satisfactorios y suficientes", "Existen parcialmente / no satisfactorios", "No existen"],
  training: ["Personal entrenado, conoce el peligro", "Parcialmente entrenado", "No entrenado"],
  exposure: ["Esporádica (al menos 1 vez al año)", "Eventual (al menos 1 vez al mes)", "Permanente (al menos 1 vez al día)"],
  severity: ["Lesión sin incapacidad / disconfort", "Lesión con incapacidad temporal / daño a la salud reversible", "Lesión con incapacidad permanente / daño irreversible / muerte"],
} as const;

export type RiskLevel = "TRIVIAL" | "TOLERABLE" | "MODERADO" | "IMPORTANTE" | "INTOLERABLE";

export const RISK_LABEL: Record<RiskLevel, string> = {
  TRIVIAL: "Trivial",
  TOLERABLE: "Tolerable",
  MODERADO: "Moderado",
  IMPORTANTE: "Importante",
  INTOLERABLE: "Intolerable",
};

export const RISK_CLASS: Record<RiskLevel, string> = {
  TRIVIAL: "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200",
  TOLERABLE: "border-lime-500/40 bg-lime-500/10 text-lime-800 dark:text-lime-200",
  MODERADO: "border-amber-500/50 bg-amber-500/15 text-amber-900 dark:text-amber-200",
  IMPORTANTE: "border-orange-500/50 bg-orange-500/15 text-orange-900 dark:text-orange-200",
  INTOLERABLE: "border-red-500/50 bg-red-500/15 text-red-800 dark:text-red-200",
};

const clamp13 = (n: number) => Math.min(3, Math.max(1, Math.round(n)));

/** Índice de probabilidad = A + B + C + D (cada uno 1–3) → 4 a 12. */
export function probabilityIndex(r: { peopleIdx: number; procedureIdx: number; trainingIdx: number; exposureIdx: number }) {
  return clamp13(r.peopleIdx) + clamp13(r.procedureIdx) + clamp13(r.trainingIdx) + clamp13(r.exposureIdx);
}

/** Nivel de riesgo = probabilidad × severidad (4 a 36) y su grado. Significativo: Moderado o mayor. */
export function riskLevel(probability: number, severity: number): { score: number; level: RiskLevel; significant: boolean } {
  const score = probability * clamp13(severity);
  const level: RiskLevel = score <= 4 ? "TRIVIAL" : score <= 8 ? "TOLERABLE" : score <= 16 ? "MODERADO" : score <= 24 ? "IMPORTANTE" : "INTOLERABLE";
  return { score, level, significant: score > 8 };
}

/** Severidad sugerida por el texto del peligro (el SSOMA la ajusta en campo). */
export function suggestedSeverity(hazard: string): 1 | 2 | 3 {
  if (/ca[ií]da de (personas|altura)|electrocuci|electrocut|arco el[eé]ctrico|energizaci[oó]n|aplastamiento|volcadura|incendio|explosi|asfixia|atm[oó]sfera|atrapamiento|contacto con l[ií]neas|ca[ií]da de la carga/i.test(hazard)) return 3;
  if (/corte|golpe|proyecci|quemadura|ruido|sobreesfuerzo|ca[ií]da de objetos|tropiezo|radiaci[oó]n|humos|polvo|vibraci/i.test(hazard)) return 2;
  return 2;
}

export const PERMIT_STATUS_LABEL: Record<string, string> = { BORRADOR: "Por firmar", AUTORIZADO: "Autorizado", CERRADO: "Cerrado", ANULADO: "Anulado" };
export const PERMIT_STATUS_VARIANT: Record<string, "secondary" | "success" | "outline" | "warning"> = { BORRADOR: "warning", AUTORIZADO: "success", CERRADO: "secondary", ANULADO: "outline" };
export const SHIFT_LABEL: Record<string, string> = { DIA: "Día", NOCHE: "Noche" };
