/**
 * Carga masiva de personal desde la PLANILLA MENSUAL de SAT: reglas de lectura
 * de cada celda (DNI, nombres, fechas, sueldo, AFP/ONP, banco) y de los
 * encabezados. Isomórfico y sin base de datos: lo usan el servidor, la vista
 * previa en el navegador y las pruebas.
 */
import { cleanText, foldText, headerText, parseCellNumber } from "@/lib/inventory/import-rules";

export { cleanText, foldText };

// -----------------------------------------------------------------------------
//  Columnas del formato SAT
// -----------------------------------------------------------------------------

export type PayrollField = "name" | "jobTitle" | "dni" | "hireDate" | "endDate" | "familyFlag" | "salary" | "familyAmount" | "pension" | "cuspp" | "bank" | "account";

/** Orden de resolución (sueldo antes que las dos columnas de asignación familiar). */
export const PAYROLL_FIELDS: readonly PayrollField[] = ["name", "jobTitle", "dni", "hireDate", "endDate", "salary", "familyFlag", "familyAmount", "pension", "cuspp", "bank", "account"];

export const PAYROLL_FIELD_LABEL: Record<PayrollField, string> = {
  name: "Apellidos y nombres",
  jobTitle: "Cargo",
  dni: "DNI / carné de extranjería",
  hireDate: "Fecha de ingreso",
  endDate: "Fecha de cese",
  familyFlag: "Asignación familiar (SI/NO)",
  salary: "Sueldo",
  familyAmount: "Asignación familiar (monto)",
  pension: "Sistema de pensiones (AFP / ONP)",
  cuspp: "CUSPP",
  bank: "Entidad bancaria",
  account: "Cuenta",
};

/** Letras de la «PLANILLA MENSUAL SAT … OCTUBRE 2026» (hoja PLANILLA, encabezados en las filas 10 a 12). */
export const SAT_COLUMNS: Record<PayrollField, string> = {
  name: "C",
  jobTitle: "D",
  dni: "E",
  hireDate: "F",
  endDate: "G",
  familyFlag: "J",
  salary: "K",
  familyAmount: "L",
  pension: "AR",
  cuspp: "BG",
  bank: "BH",
  account: "BI",
};

/** Sin estas columnas la hoja no se puede importar. */
export const REQUIRED_FIELDS: readonly PayrollField[] = ["name", "jobTitle", "dni", "salary"];

/** A → 1, AR → 44. */
export function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

/** 1 → A, 44 → AR. */
export function colLetter(index: number): string {
  let s = "";
  for (let n = index; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/**
 * ¿Una de las filas del encabezado de la columna corresponde al campo? Se
 * compara el texto canónico (mayúsculas, sin tildes, signos como espacio).
 * «RETENCIONES A CARGO DEL TRABAJADOR» no es la columna CARGO, ni «SIST. NAC.
 * PENSIONES» (monto ONP) la del sistema de pensiones.
 */
const HEADER_MATCHERS: Record<PayrollField, (h: string) => boolean> = {
  name: (h) => /\bAPELLIDOS\b/.test(h) || h === "TRABAJADOR" || h === "NOMBRE COMPLETO",
  jobTitle: (h) => /^(CARGO|PUESTO|OCUPACION)( |$)/.test(h),
  dni: (h) => /\b(DNI|CARNET|DOCUMENTO DE IDENTIDAD|DOC IDENTIDAD|N DOC|NRO DOC)\b/.test(h),
  hireDate: (h) => /\bFECHA (DE )?INGRESO\b/.test(h),
  endDate: (h) => /\bFECHA (DE )?CESE\b/.test(h) || h === "CESE",
  familyFlag: (h) => /\bASIGNACION FAMILIAR\b/.test(h) || h === "ASIG FAM",
  salary: (h) => /^(SUELDO|SUELDO BASICO|REMUNERACION BASICA|BASICO|SUELDO S)$/.test(h),
  familyAmount: (h) => /\bASIGNACION FAMILIAR\b/.test(h) || h === "ASIG FAM",
  pension: (h) => /^(AFP|AFP ONP|ONP AFP|SISTEMA DE PENSIONES|SISTEMA PENSIONARIO|REGIMEN PENSIONARIO|SPP SNP)$/.test(h),
  cuspp: (h) => /\bCUSPP\b/.test(h),
  bank: (h) => /^(ENTIDAD BANCARIA|BANCO|ENTIDAD FINANCIERA)$/.test(h),
  account: (h) => /^(CUENTA|CUENTA CORRIENTE|CUENTA DE AHORROS|CUENTA SUELDO|N CUENTA|NRO CUENTA|NUMERO DE CUENTA|N DE CUENTA|CCI)$/.test(h),
};

export function headerMatches(field: PayrollField, texts: readonly (string | null)[] | undefined): boolean {
  return !!texts?.some((t) => t != null && HEADER_MATCHERS[field](headerText(t)));
}

export interface ResolvedColumn {
  col: number;
  letter: string;
  /** Textos del encabezado (filas del bloque, sin repetir) */
  header: string;
  /** ¿Está en la letra del formato SAT? */
  standard: boolean;
}

/**
 * Asigna cada campo a una columna: primero verifica la letra del formato SAT
 * contra el texto de su encabezado; si no coincide, busca la columna por el
 * texto. La asignación familiar SI/NO es la que va antes del sueldo y el monto,
 * la primera después.
 */
export function resolveColumns(headers: ReadonlyMap<number, readonly string[]>): { columns: Partial<Record<PayrollField, ResolvedColumn>>; missing: PayrollField[] } {
  const columns: Partial<Record<PayrollField, ResolvedColumn>> = {};
  const used = new Set<number>();
  const sorted = [...headers.keys()].sort((a, b) => a - b);
  const allowed = (f: PayrollField, col: number) => {
    if (used.has(col)) return false;
    const salary = columns.salary?.col;
    if (f === "familyFlag" && salary != null) return col < salary;
    if (f === "familyAmount" && salary != null) return col > salary;
    return true;
  };
  for (const f of PAYROLL_FIELDS) {
    const std = colIndex(SAT_COLUMNS[f]);
    let col: number | null = headerMatches(f, headers.get(std)) && allowed(f, std) ? std : null;
    if (col == null) col = sorted.find((c) => allowed(f, c) && headerMatches(f, headers.get(c))) ?? null;
    if (col == null) continue;
    used.add(col);
    columns[f] = { col, letter: colLetter(col), header: [...new Set(headers.get(col) ?? [])].join(" / "), standard: col === std };
  }
  return { columns, missing: PAYROLL_FIELDS.filter((f) => !columns[f]) };
}

// -----------------------------------------------------------------------------
//  DNI / carné de extranjería
// -----------------------------------------------------------------------------

export type DocKind = "DNI" | "CE";

/**
 * DNI = 8 dígitos. Si el Excel lo guardó como número y perdió los ceros de la
 * izquierda (5 a 7 dígitos), se completan. Carné de extranjería = 9 a 12
 * caracteres alfanuméricos (p. ej. 009900123). Se ignoran espacios, puntos y guiones.
 */
export function parseDocument(raw: string | null | undefined): { value: string | null; kind: DocKind | null; error?: string; warning?: string } {
  const text = cleanText(raw);
  if (!text) return { value: null, kind: null, error: "DNI vacío." };
  const v = text.toUpperCase().replace(/[\s.\-_/]/g, "");
  if (/^\d+$/.test(v)) {
    if (v.length === 8) return { value: v, kind: "DNI" };
    if (v.length >= 5 && v.length < 8) {
      const padded = v.padStart(8, "0");
      return { value: padded, kind: "DNI", warning: `DNI con ${v.length} dígitos: se completó con ceros a la izquierda (${padded}).` };
    }
    if (v.length >= 9 && v.length <= 12) return { value: v, kind: "CE", warning: `${v.length} dígitos: se registra como carné de extranjería.` };
  } else if (/^[A-Z0-9]{9,12}$/.test(v)) {
    return { value: v, kind: "CE" };
  }
  return { value: null, kind: null, error: `«${text}» no es un DNI (8 dígitos) ni un carné de extranjería (9 a 12 caracteres).` };
}

// -----------------------------------------------------------------------------
//  Apellidos y nombres
// -----------------------------------------------------------------------------

/** Partículas que forman parte del apellido siguiente (DE LA CRUZ, DEL ROSARIO, SAN MARTÍN…). */
const PARTICLES = new Set(["DE", "DEL", "LA", "LAS", "LOS", "SAN", "SANTA", "VAN", "VON", "DA", "DI", "MC", "MAC"]);
export const NAME_MAX = 80;

/**
 * Regla para partir «APELLIDOS Y NOMBRES» (formato RENIEC / planilla):
 *   1. Con coma («PÉREZ GARCÍA, JUAN CARLOS»): antes de la coma los apellidos.
 *   2. Sin coma: las dos primeras palabras son el apellido paterno y el materno;
 *      el resto, los nombres. Las partículas (DE, DEL, LA, LOS, SAN…) se unen a
 *      la palabra que sigue: «VALDIVIA DEL CASTILLO CARMEN MARÍA» → apellidos
 *      «VALDIVIA DEL CASTILLO», nombres «CARMEN MARÍA».
 *   3. Si solo quedan dos palabras, una es apellido y otra nombre.
 * Se conserva la escritura del archivo (mayúsculas de planilla).
 */
export function splitFullName(raw: string | null | undefined): { lastName: string; firstName: string } | { error: string } {
  const text = cleanText(raw);
  if (!text) return { error: "Apellidos y nombres vacíos." };
  let lastName: string;
  let firstName: string;
  if (text.includes(",")) {
    const [a, ...b] = text.split(",");
    lastName = cleanText(a) ?? "";
    firstName = cleanText(b.join(" ")) ?? "";
  } else {
    const words = text.split(" ");
    if (words.length < 2) return { error: `«${text}»: escriba apellidos y nombres.` };
    let i = 0;
    const takeSurname = () => {
      const start = i;
      while (i < words.length - 1 && PARTICLES.has(foldText(words[i]))) i++;
      i++;
      return start;
    };
    takeSurname();
    if (words.length - i >= 2) {
      // Segundo apellido solo si después quedan nombres
      const save = i;
      takeSurname();
      if (i >= words.length) i = save;
    }
    if (i >= words.length) i = 1;
    lastName = words.slice(0, i).join(" ");
    firstName = words.slice(i).join(" ");
  }
  if (lastName.length < 2 || firstName.length < 2) return { error: `«${text}»: no se distinguen apellidos y nombres.` };
  if (lastName.length > NAME_MAX || firstName.length > NAME_MAX) return { error: `«${text}»: apellidos o nombres de más de ${NAME_MAX} caracteres.` };
  return { lastName, firstName };
}

// -----------------------------------------------------------------------------
//  Fechas
// -----------------------------------------------------------------------------

const MIN_YEAR = 1950;
const MAX_YEAR = 2099;
/** Serial de Excel de 01/01/1950 y 31/12/2099 (sistema 1900). */
const MIN_SERIAL = 18264;
const MAX_SERIAL = 73050;
const EMPTY_MARKS = new Set(["-", "--", "—", "–", "N/A", "NA", "S/N", "NO", "NINGUNO", "NINGUNA", "0"]);

function isoOf(y: number, m: number, d: number): string | null {
  if (y < MIN_YEAR || y > MAX_YEAR || m < 1 || m > 12 || d < 1) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/** Serial de Excel (días desde 30/12/1899) → AAAA-MM-DD. */
export function excelSerialToIso(serial: number): string {
  return new Date(Math.round((Math.floor(serial) - 25569) * 86_400_000)).toISOString().slice(0, 10);
}

/**
 * Fecha de una celda: fecha de Excel (la lectura la entrega como AAAA-MM-DD),
 * ISO (AAAA-MM-DD, con hora opcional), DD/MM/AAAA (también con «-» o «.», y
 * año de 2 dígitos) o el número de serie de Excel. Vacía o «-» = sin fecha.
 */
export function parseDateCell(raw: string | null | undefined): { iso: string | null; error?: string } {
  const text = cleanText(raw);
  if (!text || EMPTY_MARKS.has(text.toUpperCase())) return { iso: null };
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ][\d:.]+Z?)?$/.exec(text);
  if (m) {
    const iso = isoOf(+m[1]!, +m[2]!, +m[3]!);
    return iso ? { iso } : { iso: null, error: `Fecha «${text}» fuera de rango.` };
  }
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(text);
  if (m) {
    let y = +m[3]!;
    if (m[3]!.length === 2) y += y < 70 ? 2000 : 1900;
    const iso = isoOf(y, +m[2]!, +m[1]!);
    return iso ? { iso } : { iso: null, error: `Fecha «${text}» inválida (use DD/MM/AAAA).` };
  }
  if (/^\d+(\.\d+)?$/.test(text)) {
    const n = Number(text);
    if (n >= MIN_SERIAL && n <= MAX_SERIAL) return { iso: excelSerialToIso(n) };
    return { iso: null, error: `Fecha «${text}» no reconocida: si es solo el año, escriba la fecha completa (DD/MM/AAAA).` };
  }
  return { iso: null, error: `Fecha «${text}» no reconocida (use DD/MM/AAAA).` };
}

// -----------------------------------------------------------------------------
//  Montos y asignación familiar
// -----------------------------------------------------------------------------

/** Monto en S/: null = vacío, NaN = no numérico. */
export function parseAmount(raw: string | null | undefined): number | null {
  const text = cleanText(raw);
  if (!text || ["-", "--", "—", "–"].includes(text)) return null;
  return parseCellNumber(text);
}

/** SI / NO (también S, N, X, 1, 0, ✓). Vacío = NO. */
export function parseYesNo(raw: string | null | undefined): { value: boolean; unknown?: string } {
  const f = foldText(raw);
  if (f === "" || ["NO", "N", "0", "FALSE", "FALSO", "-"].includes(f)) return { value: false };
  if (["SI", "S", "X", "1", "TRUE", "VERDADERO", "✓", "✔"].includes(f)) return { value: true };
  return { value: false, unknown: cleanText(raw) ?? "" };
}

// -----------------------------------------------------------------------------
//  Sistema de pensiones, CUSPP y banco
// -----------------------------------------------------------------------------

export type PensionSystemCode = "ONP" | "AFP_HABITAT" | "AFP_INTEGRA" | "AFP_PRIMA" | "AFP_PROFUTURO";
export type AfpCommissionCode = "FLUJO" | "MIXTA";

export const PENSION_LABEL: Record<PensionSystemCode, string> = {
  ONP: "ONP",
  AFP_HABITAT: "AFP Habitat",
  AFP_INTEGRA: "AFP Integra",
  AFP_PRIMA: "AFP Prima",
  AFP_PROFUTURO: "AFP Profuturo",
};
export const COMMISSION_LABEL: Record<AfpCommissionCode, string> = { FLUJO: "comisión flujo", MIXTA: "comisión mixta" };

export function pensionLabel(system: PensionSystemCode | null | undefined, commission: AfpCommissionCode | null | undefined): string {
  if (!system) return "—";
  return system === "ONP" || !commission ? PENSION_LABEL[system] : `${PENSION_LABEL[system]} (${COMMISSION_LABEL[commission]})`;
}

/**
 * «PRIMA», «INTEGRA MIXTA», «HABITAT MIXTA», «PROFUTURO», «ONP» / «SNP».
 * Sin la palabra MIXTA la comisión es sobre el flujo.
 */
export function parsePension(raw: string | null | undefined): { system: PensionSystemCode | null; commission: AfpCommissionCode | null; error?: string } {
  const f = foldText(raw).replace(/[^A-Z ]+/g, " ").replace(/\s+/g, " ").trim();
  if (f === "" || f === "NO" || f === "NINGUNO") return { system: null, commission: null };
  if (/\b(ONP|SNP)\b/.test(f) || f.includes("NACIONAL")) return { system: "ONP", commission: null };
  const afp: [RegExp, PensionSystemCode][] = [
    [/HABITAT/, "AFP_HABITAT"],
    [/INTEGRA/, "AFP_INTEGRA"],
    [/PROFUTURO/, "AFP_PROFUTURO"],
    [/PRIMA/, "AFP_PRIMA"],
  ];
  const hit = afp.find(([re]) => re.test(f));
  if (!hit) return { system: null, commission: null, error: `Sistema de pensiones «${cleanText(raw)}» no reconocido (AFP Habitat, Integra, Prima, Profuturo u ONP).` };
  return { system: hit[1], commission: /\bMIXTA\b/.test(f) ? "MIXTA" : "FLUJO" };
}

/** CUSPP: 12 caracteres alfanuméricos; «-» o vacío = sin CUSPP. */
export function parseCuspp(raw: string | null | undefined): { value: string | null; warning?: string } {
  const text = cleanText(raw);
  if (!text || EMPTY_MARKS.has(text.toUpperCase())) return { value: null };
  const v = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!v) return { value: null };
  if (v.length > 20) return { value: v.slice(0, 20), warning: `CUSPP «${text}» demasiado largo: se recorta a 20 caracteres.` };
  return v.length === 12 ? { value: v } : { value: v, warning: `CUSPP «${v}» con ${v.length} caracteres (normalmente son 12).` };
}

const BANKS: [RegExp, string][] = [
  [/\bBCP\b|CREDITO DEL PERU|BANCO DE CREDITO/, "BCP - Banco de Crédito del Perú"],
  [/INTERBANK/, "Interbank"],
  [/BBVA|CONTINENTAL/, "BBVA Perú"],
  [/SCOTIA/, "Scotiabank Perú"],
  [/BANCO DE LA NACION|\bBN\b/, "Banco de la Nación"],
  [/BANBIF|INTERAMERICANO/, "BanBif"],
  [/PICHINCHA/, "Banco Pichincha"],
];

/** Nombres uniformes de bancos (listas del formulario y de la plantilla). */
export const BANK_NAMES: readonly string[] = BANKS.map(([, name]) => name);

/** Entidad bancaria con nombre uniforme (BCP, Interbank, BBVA…); otras se guardan como vienen. */
export function normalizeBank(raw: string | null | undefined): string | null {
  const text = cleanText(raw);
  if (!text || EMPTY_MARKS.has(text.toUpperCase())) return null;
  const f = foldText(text);
  return (BANKS.find(([re]) => re.test(f))?.[1] ?? text).slice(0, 80);
}

/**
 * Cuenta de abono: se guardan solo los dígitos («191-12345678-0-11» →
 * 19112345678011). Una cuenta tiene de 10 a 20 dígitos (20 = CCI).
 */
export function parseAccount(raw: string | null | undefined): { value: string | null; error?: string; warning?: string } {
  const text = cleanText(raw);
  if (!text || EMPTY_MARKS.has(text.toUpperCase())) return { value: null };
  const digits = text.replace(/[\s\-.]/g, "");
  if (!/^\d+$/.test(digits)) return { value: null, error: `Cuenta «${text}» con caracteres no numéricos.` };
  if (digits.length > 30) return { value: null, error: `Cuenta «${text}» demasiado larga.` };
  if (digits.length < 10 || digits.length > 20) return { value: digits, warning: `Cuenta con ${digits.length} dígitos: verifíquela (una cuenta tiene de 10 a 20).` };
  return { value: digits };
}

// -----------------------------------------------------------------------------
//  Cargos
// -----------------------------------------------------------------------------

/** Llave de comparación de cargos: mayúsculas, sin tildes, signos como espacio («&» se conserva). */
export function cargoKey(raw: string | null | undefined): string {
  return foldText(raw)
    .replace(/[^A-Z0-9&]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Sinónimos frecuentes entre la planilla y el tarifario del APU. */
const CARGO_SYNONYMS: Record<string, string[]> = {
  CONDUCTOR: ["CHOFER"],
  CHOFER: ["CONDUCTOR"],
};

/**
 * Llave sin conectores («de», «y», «&», «para»…), para reconocer el mismo cargo
 * escrito distinto en otra planilla: «ASISTENTE DE INGENIERIA Y PROYECTOS» ≈
 * «ASISTENTE DE INGENIERIA DE PROYECTOS».
 */
export function cargoCoreKey(key: string): string {
  return key
    .split(" ")
    .filter((w) => w && !CONNECTORS.has(w))
    .join(" ");
}

export function cargoKeysFor(key: string): string[] {
  return [key, ...(CARGO_SYNONYMS[key] ?? [])];
}

/** Palabras que se escriben con tilde (la planilla viene en mayúsculas sin tildes). */
const ACCENTED: Record<string, string> = {
  TECNICO: "técnico",
  TECNICA: "técnica",
  TECNICOS: "técnicos",
  MECANICO: "mecánico",
  MECANICA: "mecánica",
  ELECTRICO: "eléctrico",
  ELECTRICA: "eléctrica",
  ELECTRONICO: "electrónico",
  ELECTRONICA: "electrónica",
  ELECTROMECANICO: "electromecánico",
  HIDRAULICO: "hidráulico",
  NEUMATICO: "neumático",
  INGENIERIA: "ingeniería",
  ALMACEN: "almacén",
  LOGISTICA: "logística",
  LOGISTICO: "logístico",
  INSTRUMENTACION: "instrumentación",
  ADMINISTRACION: "administración",
  PRODUCCION: "producción",
  CONSTRUCCION: "construcción",
  REFRIGERACION: "refrigeración",
  CLIMATIZACION: "climatización",
  AUTOMATIZACION: "automatización",
  OPERACION: "operación",
  TOPOGRAFO: "topógrafo",
  METROLOGIA: "metrología",
  ALBANIL: "albañil",
  PEON: "peón",
  DISENO: "diseño",
  GESTION: "gestión",
  INFORMATICA: "informática",
  QUIMICO: "químico",
  ESTRUCTURAS: "estructuras",
};
const ACRONYMS = new Set(["SSOMA", "SST", "HSE", "QA", "QC", "CAD", "PLC", "SCADA", "TI", "RRHH", "SIG", "HVAC", "II", "III"]);
const CONNECTORS = new Set(["DE", "DEL", "LA", "LAS", "LOS", "Y", "E", "EN", "A", "PARA", "&", "CON"]);

/** «TECNICO AIRE ACONDICIONADO» → «Técnico aire acondicionado»; «SUPERVISOR SSOMA» → «Supervisor SSOMA». */
export function cargoDisplayName(raw: string | null | undefined): string {
  const words = (cleanText(raw) ?? "").split(" ").filter(Boolean);
  return words
    .map((w, i) => {
      const f = foldText(w).replace(/[^A-Z0-9&]/g, "");
      if (ACRONYMS.has(f)) return f;
      const lower = ACCENTED[f] ?? (w === w.toUpperCase() ? w.toLowerCase() : w);
      return i === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
    })
    .join(" ")
    .slice(0, 80);
}

/** Código corto y único para un cargo nuevo: «TECNICO AIRE ACONDICIONADO» → TEC-AIR-ACO. */
export function cargoCode(raw: string | null | undefined, taken: ReadonlySet<string>): string {
  const words = cargoKey(raw)
    .split(" ")
    .filter((w) => w && !CONNECTORS.has(w));
  const base = (words.slice(0, 3).map((w) => w.slice(0, 3)).join("-") || "CARGO").slice(0, 16);
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n++) {
    const code = `${base}-${n}`;
    if (!taken.has(code)) return code;
  }
  return `${base}-${Date.now() % 1000}`;
}
