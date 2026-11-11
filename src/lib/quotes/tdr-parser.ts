/**
 * Análisis asistido de los Términos de Referencia (TDR) del cliente.
 *
 * Funciones puras (sin Node ni BD): reciben el texto ya extraído del PDF, Word
 * o Excel y proponen
 *
 *   - partidas: ítem, descripción, unidad y metrado (tablas con encabezado
 *     Descripción / Unidad / Cantidad|Metrado, o líneas numeradas 1, 1.01,
 *     2.3.1 que terminan en unidad + cantidad);
 *   - plazo de ejecución («plazo de ejecución … 30 días calendario»);
 *   - condiciones comerciales que exige el cliente (forma de pago, adelanto,
 *     garantías, penalidades, validez, moneda, retenciones, seguros, horario…).
 *
 * Es una SUGERENCIA: el usuario la revisa y corrige en pantalla antes de usarla.
 */

export type TdrCell = string | number | null;

export interface TdrItem {
  /** Numeración del TDR (1.01, 2.3.1…) */
  code: string | null;
  description: string;
  /** Código de la tabla de unidades si se reconoce (und, m, m2, glb…); si no, el texto original */
  unit: string | null;
  quantity: number | null;
}

export type TdrDayType = "CALENDARIO" | "HABILES";

export interface TdrTerm {
  days: number | null;
  dayType: TdrDayType | null;
  /** Frase del TDR de donde se tomó */
  text: string;
}

export const TDR_TOPICS = ["PAGO", "ADELANTO", "GARANTIA", "PENALIDAD", "VALIDEZ", "MONEDA", "RETENCION", "SEGUROS", "HORARIO", "SSOMA", "OTRO"] as const;
export type TdrTopic = (typeof TDR_TOPICS)[number];

export const TDR_TOPIC_LABEL: Record<TdrTopic, string> = {
  PAGO: "Forma de pago",
  ADELANTO: "Adelanto",
  GARANTIA: "Garantías",
  PENALIDAD: "Penalidades",
  VALIDEZ: "Validez de la oferta",
  MONEDA: "Moneda",
  RETENCION: "Retenciones / detracción",
  SEGUROS: "Seguros (SCTR, pólizas)",
  HORARIO: "Horario de trabajo",
  SSOMA: "Requisitos SSOMA",
  OTRO: "Otra condición",
};

export interface TdrCondition {
  topic: TdrTopic;
  text: string;
}

export interface TdrAnalysis {
  items: TdrItem[];
  term: TdrTerm | null;
  conditions: TdrCondition[];
}

/** Unidades de la tabla maestra (prisma/seed.ts). */
export const DEFAULT_UNIT_CODES = ["hh", "hm", "und", "m", "m2", "m3", "kg", "gal", "glb", "dia", "mes", "%MO", "pto"] as const;

export const MAX_ITEMS = 500;
const MAX_CONDITIONS = 40;
const MAX_PER_TOPIC = 4;
const MAX_CONDITION_LENGTH = 400;
const MAX_DESCRIPTION_LENGTH = 300;

// -----------------------------------------------------------------------------
//  Texto
// -----------------------------------------------------------------------------

/**
 * Minúsculas sin tildes, conservando la longitud (cada carácter se reemplaza por
 * uno solo), para que las posiciones de una coincidencia sirvan en el original.
 */
export function fold(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    const c = ch.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    out += c.length === 1 ? c : ch;
  }
  return out;
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/**
 * Número escrito a la peruana o a la europea: «1,250.50», «1.250,50», «2,5»,
 * «1,250» (miles) → number; null si no es un número.
 */
export function parseNumber(raw: TdrCell | undefined): number | null {
  if (raw == null) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  let s = raw.replace(/\s| /g, "").replace(/^(s\/|us\$|\$)/i, "");
  if (!/^-?[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    const decimal = lastDot > lastComma ? "." : ",";
    const thousands = decimal === "." ? "," : ".";
    s = s.split(thousands).join("").replace(decimal, ".");
  } else if (lastComma >= 0) {
    const parts = s.split(",");
    s = parts.length > 2 || parts[1]!.length === 3 ? parts.join("") : parts.join(".");
  } else if (lastDot >= 0 && s.split(".").length > 2) {
    s = s.split(".").join("");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// -----------------------------------------------------------------------------
//  Unidades
// -----------------------------------------------------------------------------

/** Sinónimos frecuentes en TDR y metrados → código de la tabla de unidades. */
const UNIT_SYNONYMS: Record<string, string> = {
  und: "und", unid: "und", unidad: "und", unidades: "und", u: "und", uni: "und", pza: "und", pzas: "und", pieza: "und", piezas: "und",
  m: "m", ml: "m", mt: "m", mts: "m", metro: "m", metros: "m", "metro lineal": "m", "metros lineales": "m",
  m2: "m2", "m²": "m2", mt2: "m2", "metro cuadrado": "m2", "metros cuadrados": "m2",
  m3: "m3", "m³": "m3", mt3: "m3", "metro cubico": "m3", "metros cubicos": "m3",
  kg: "kg", kgs: "kg", kilo: "kg", kilos: "kg", kilogramo: "kg", kilogramos: "kg",
  gal: "gal", gln: "gal", galon: "gal", galones: "gal",
  glb: "glb", gbl: "glb", gb: "glb", gl: "glb", global: "glb", est: "glb", estimado: "glb", sg: "glb", "suma global": "glb",
  dia: "dia", dias: "dia",
  mes: "mes", meses: "mes",
  hh: "hh", "h-h": "hh", "hora hombre": "hh", "horas hombre": "hh",
  hm: "hm", "h-m": "hm", "hora maquina": "hm", "horas maquina": "hm",
  pto: "pto", ptos: "pto", punto: "pto", puntos: "pto",
};

/** Texto de unidad → código de la tabla de unidades (`known`), o null si no se reconoce. */
export function normalizeUnit(raw: TdrCell | undefined, known: readonly string[] = DEFAULT_UNIT_CODES): string | null {
  if (raw == null || typeof raw === "number") return null;
  const key = fold(raw).replace(/\./g, "").replace(/\s+/g, " ").trim();
  if (!key) return null;
  const exact = known.find((k) => k.toLowerCase() === key);
  if (exact) return exact;
  const syn = UNIT_SYNONYMS[key];
  return syn && known.includes(syn) ? syn : null;
}

/** Unidad para mostrar/guardar: el código si se reconoce; si no, el texto original (corto). */
function unitOf(raw: TdrCell | undefined, known: readonly string[]): string | null {
  const code = normalizeUnit(raw, known);
  if (code) return code;
  if (raw == null || raw === "") return null;
  const text = clean(String(raw));
  return text ? text.slice(0, 20) : null;
}

// -----------------------------------------------------------------------------
//  Partidas desde tablas (Excel, tablas de Word)
// -----------------------------------------------------------------------------

type ColKey = "code" | "description" | "unit" | "quantity";

/** «Descripción» manda; los sinónimos solo si no hay columna Descripción. */
const DESCRIPTION_STRONG = /^descripcion\b/;
const DESCRIPTION_WEAK = /^(partida|actividad|concepto|detalle|trabajos?|servicio|alcance)\b/;
const HEADER_PATTERNS: Record<Exclude<ColKey, "description">, RegExp> = {
  code: /^(item|it|n|no|nro|num|numero|cod|codigo|partida n|partida)\b|^#$/,
  unit: /^(und|unid|unidad|unidades|u\s?m|um|unit|medida)\b/,
  quantity: /^(cant|cantidad|metrado|metrados|qty|volumen)\b/,
};

const headerText = (c: TdrCell) => (c == null ? "" : fold(String(c)).replace(/[°º.:]/g, " ").replace(/\s+/g, " ").trim());

export interface TableHeader {
  row: number;
  cols: Partial<Record<ColKey, number>> & { description: number };
}

/** Fila de encabezados: Descripción + (Unidad o Cantidad/Metrado), en las primeras 40 filas. */
export function findHeaderRow(rows: TdrCell[][], scanRows = 40): TableHeader | null {
  for (let r = 0; r < Math.min(rows.length, scanRows); r++) {
    const texts = (rows[r] ?? []).map((c) => {
      const t = headerText(c);
      return t.length > 40 ? "" : t;
    });
    const strong = texts.findIndex((t) => DESCRIPTION_STRONG.test(t));
    const description = strong >= 0 ? strong : texts.findIndex((t) => DESCRIPTION_WEAK.test(t));
    if (description < 0) continue;
    const cols: TableHeader["cols"] = { description };
    texts.forEach((t, i) => {
      if (!t || i === description) return;
      for (const key of ["unit", "quantity", "code"] as const) {
        if (cols[key] == null && HEADER_PATTERNS[key].test(t)) {
          cols[key] = i;
          break;
        }
      }
    });
    if (cols.unit != null || cols.quantity != null) return { row: r, cols };
  }
  return null;
}

const SUMMARY_ROW = /^(sub\s?total|total|costo directo|gastos generales|utilidad|igv|i\.g\.v|valor (referencial|venta)|monto)\b/;

const rowText = (row: TdrCell[]) =>
  row
    .filter((c) => c != null && c !== "")
    .map((c) => clean(String(c)))
    .join("  ");

/**
 * Tabla con encabezado reconocible → sus partidas y el resto de filas como
 * texto (notas antes o después de la tabla). Sin encabezado: sin partidas.
 */
export function splitTable(rows: TdrCell[][], known: readonly string[] = DEFAULT_UNIT_CODES): { items: TdrItem[]; textRows: string[] } {
  const header = findHeaderRow(rows);
  if (!header) return { items: [], textRows: rows.map(rowText).filter(Boolean) };
  const { cols } = header;
  const items: TdrItem[] = [];
  const textRows = rows.slice(0, header.row).map(rowText).filter(Boolean);
  for (const row of rows.slice(header.row + 1)) {
    const at = (k: ColKey) => (cols[k] == null ? null : (row[cols[k]!] ?? null));
    const descRaw = at("description");
    const description = descRaw == null ? "" : clean(String(descRaw));
    const quantity = parseNumber(at("quantity"));
    const unit = unitOf(at("unit"), known);
    // Totales, encabezados repetidos (tabla partida en varias páginas), títulos
    // de la tabla (sin unidad ni cantidad) y notas: quedan como texto
    const isItem =
      description.length >= 2 &&
      !SUMMARY_ROW.test(fold(description)) &&
      !DESCRIPTION_STRONG.test(headerText(descRaw)) &&
      (quantity != null || unit != null) &&
      items.length < MAX_ITEMS;
    if (!isItem) {
      const t = rowText(row);
      if (t) textRows.push(t);
      continue;
    }
    const codeRaw = at("code");
    const code = codeRaw == null || codeRaw === "" ? null : clean(String(codeRaw)).slice(0, 20) || null;
    items.push({ code, description: cut(description, MAX_DESCRIPTION_LENGTH), unit, quantity });
  }
  return { items, textRows };
}

/** Partidas de una tabla con encabezado reconocible; [] si no lo tiene. */
export function itemsFromTable(rows: TdrCell[][], known: readonly string[] = DEFAULT_UNIT_CODES): TdrItem[] {
  return splitTable(rows, known).items;
}

// -----------------------------------------------------------------------------
//  Partidas desde líneas numeradas (Word, PDF)
// -----------------------------------------------------------------------------

const NUMBERED = /^\s*(\d{1,2}(?:[.-]\d{1,3}){0,4})[.)-]?\s+(.+)$/;
const QTY = String.raw`(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)`;
const UNIT_TOKEN = String.raw`([A-Za-zÁÉÍÓÚáéíóúñÑ²³%][\wÁÉÍÓÚáéíóúñÑ²³.\-]{0,11})`;
/** Precio unitario y parcial que suelen seguir al metrado en un presupuesto referencial */
const PRICE = String.raw`(?:S\/\.?\s?)?(?:\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)`;
const TAIL_UNIT_QTY = new RegExp(String.raw`^(.+?)\s+${UNIT_TOKEN}\s+${QTY}(?:\s+${PRICE}){0,2}\s*$`);
const TAIL_QTY_UNIT = new RegExp(String.raw`^(.+?)\s+${QTY}\s+${UNIT_TOKEN}\s*$`);
/** Palabras que, antes de «30 días», indican una frase y no un metrado. */
const PHRASE_BEFORE_QTY = /\b(de|del|en|a|al|por|los|las|el|la|hasta|dentro|plazo|maximo|minimo|con|cada|sera|seran|mas|menos|unos|unas)$/;

/** «1.01 Desmontaje de motor eléctrico   und   2» → partida; null si la línea no lo parece. */
export function itemFromLine(line: string, known: readonly string[] = DEFAULT_UNIT_CODES): TdrItem | null {
  const text = clean(line.replace(/\t/g, "  "));
  const m = NUMBERED.exec(text);
  if (!m) return null;
  const code = m[1]!.replace(/-/g, ".");
  const rest = m[2]!;
  if (/\bplazo\b/.test(fold(rest))) return null;

  const tryParse = (desc: string, unitRaw: string, qtyRaw: string): TdrItem | null => {
    const unit = normalizeUnit(unitRaw, known);
    const quantity = parseNumber(qtyRaw);
    if (!unit || quantity == null) return null;
    const description = clean(desc).replace(/[\s.:;,-]+$/, "");
    if (description.length < 3 || description.length > MAX_DESCRIPTION_LENGTH) return null;
    return { code, description, unit, quantity };
  };

  const a = TAIL_UNIT_QTY.exec(rest);
  if (a) {
    const item = tryParse(a[1]!, a[2]!, a[3]!);
    if (item) return item;
  }
  const b = TAIL_QTY_UNIT.exec(rest);
  if (b && !PHRASE_BEFORE_QTY.test(fold(b[1]!.trim()))) {
    const item = tryParse(b[1]!, b[3]!, b[2]!);
    if (item) return item;
  }
  return null;
}

export function itemsFromLines(lines: string[], known: readonly string[] = DEFAULT_UNIT_CODES): TdrItem[] {
  const items: TdrItem[] = [];
  for (const line of lines) {
    const item = itemFromLine(line, known);
    if (item) items.push(item);
    if (items.length >= MAX_ITEMS) break;
  }
  return items;
}

// -----------------------------------------------------------------------------
//  Plazo de ejecución
// -----------------------------------------------------------------------------

const TERM_RE =
  /plazo\b([^.;\n]{0,140}?)\(?\b(\d{1,4})\b\)?\s*(?:\([^)]{1,40}\)\s*)?(dias?|semanas?|meses?)\b\s*(calendarios?|habiles|naturales|utiles|laborables)?/g;
const TERM_GOOD = /ejecucion|servicio|obra|trabajos?|entrega|contractual|mantenimiento|montaje|instalacion|parada/;
const TERM_BAD = /pago|factur|validez|vigencia|garantia|penalid|adelanto|cotizacion|consulta|oferta|propuesta|reclamo|subsanar|observacion|conformidad|absolucion/;

/** Plazo de ejecución propuesto por el TDR (el de «ejecución» manda sobre otros plazos). */
export function extractTerm(text: string): TdrTerm | null {
  const folded = fold(text);
  let best: { score: number; term: TdrTerm } | null = null;
  for (const m of folded.matchAll(TERM_RE)) {
    const gap = m[1] ?? "";
    let score = 0;
    if (/ejecucion/.test(gap)) score += 3;
    else if (TERM_GOOD.test(gap)) score += 2;
    if (TERM_BAD.test(gap)) score -= 10;
    if (score < 0) continue;
    const n = Number(m[2]);
    const unit = m[3]!;
    const days = unit.startsWith("sem") ? n * 7 : unit.startsWith("mes") ? n * 30 : n;
    const kind = m[4] ?? "";
    const dayType: TdrDayType | null = /calendario|natural/.test(kind) ? "CALENDARIO" : /habil|util|laborable/.test(kind) ? "HABILES" : null;
    // Frase original alrededor de la coincidencia
    const start = Math.max(0, Math.max(text.lastIndexOf("\n", m.index), text.lastIndexOf(". ", m.index) + 1));
    const endDot = text.indexOf(".", m.index + m[0].length);
    const endNl = text.indexOf("\n", m.index + m[0].length);
    const ends = [endDot, endNl].filter((x) => x >= 0);
    const end = ends.length ? Math.min(...ends) + 1 : text.length;
    const sentence = cut(clean(text.slice(start, end)), 300);
    if (!best || score > best.score) best = { score, term: { days: days > 0 && days <= 3650 ? days : null, dayType, text: sentence } };
  }
  return best?.term ?? null;
}

// -----------------------------------------------------------------------------
//  Condiciones comerciales
// -----------------------------------------------------------------------------

/** En orden de prioridad: una frase se asigna al primer tema que la reconoce. */
const TOPIC_PATTERNS: [TdrTopic, RegExp][] = [
  ["ADELANTO", /\b(adelanto|anticipo)s?\b/],
  ["RETENCION", /\b(retencion|retenciones|detraccion|detracciones|spot)\b|agente de retencion/],
  ["PENALIDAD", /\b(penalidad|penalidades|penalizacion|multa|multas)\b/],
  ["GARANTIA", /\b(garantia|garantias|carta fianza|fianza|fiel cumplimiento|fondo de garantia)\b/],
  ["VALIDEZ", /\b(validez|vigencia) de (la |las )?(oferta|propuesta|cotizacion)/],
  ["PAGO", /forma de pago|condicion(es)? de pago|modalidad de pago|\bpago(s)? (se (realizara|efectuara|hara)|sera|a \d+|contra|mediante)|\bcredito a \d+|factura(s)? (a|con) \d+ dias|\bvaloriza(cion|ciones|do)\b/],
  ["MONEDA", /\bmoneda\b|expresad[ao]s? en (nuevos )?(soles|dolares)|(cotizar|ofertar|presentar|propuesta|precios?) (en|expresados en) (nuevos )?(soles|dolares)/],
  ["SEGUROS", /\bsctr\b|seguro complementario|\bpoliza|seguro de (vida|responsabilidad|accidentes)|vida ley|\bseguros?\b/],
  ["HORARIO", /\bhorario|\bturnos? de (trabajo|\d+)|jornada (laboral|de trabajo|diaria)|\bguardia/],
  ["SSOMA", /\b(emo|examen(es)? medico|induccion|petar|iperc|ats|epp|ssoma|sst|seguridad y salud|permiso de trabajo|bloqueo|loto)\b/],
];

/** Une las líneas cortadas por el ancho de página (la siguiente empieza en minúscula). */
export function toParagraphs(lines: string[]): string[] {
  const out: string[] = [];
  for (const raw of lines) {
    const line = clean(raw);
    if (!line) continue;
    const prev = out[out.length - 1];
    if (prev && /^[a-záéíóúñ(]/.test(line) && !/[.:;]$/.test(prev)) out[out.length - 1] = `${prev} ${line}`;
    else out.push(line);
  }
  return out;
}

/** Frases del TDR con condiciones comerciales, agrupadas por tema (máx. 4 por tema). */
export function extractConditions(lines: string[]): TdrCondition[] {
  const out: TdrCondition[] = [];
  const seen = new Set<string>();
  const perTopic = new Map<TdrTopic, number>();
  for (const para of toParagraphs(lines)) {
    const sentences = para.split(/(?<=[.;])\s+(?=[A-ZÁÉÍÓÚÑ0-9•-])/);
    for (const s of sentences) {
      const text = clean(s.replace(/^[•\-–·*]\s*/, ""));
      if (text.length < 12) continue;
      const f = fold(text);
      const hit = TOPIC_PATTERNS.find(([, re]) => re.test(f));
      if (!hit) continue;
      const [topic] = hit;
      const key = f.slice(0, 120);
      if (seen.has(key) || (perTopic.get(topic) ?? 0) >= MAX_PER_TOPIC) continue;
      seen.add(key);
      perTopic.set(topic, (perTopic.get(topic) ?? 0) + 1);
      out.push({ topic, text: cut(text, MAX_CONDITION_LENGTH) });
      if (out.length >= MAX_CONDITIONS) return sortConditions(out);
    }
  }
  return sortConditions(out);
}

const sortConditions = (list: TdrCondition[]) => [...list].sort((a, b) => TDR_TOPICS.indexOf(a.topic) - TDR_TOPICS.indexOf(b.topic));

// -----------------------------------------------------------------------------
//  Análisis completo
// -----------------------------------------------------------------------------

const itemKey = (i: TdrItem) => `${i.code ?? ""}|${fold(i.description).slice(0, 80)}`;

/**
 * Análisis de un TDR: `lines` es el texto corrido (párrafos o líneas del PDF);
 * `tables` son las tablas (hojas de Excel, tablas de Word) celda por celda.
 * Las tablas con encabezado reconocible dan las partidas; las demás tablas y
 * el texto se leen línea a línea.
 */
export function analyzeTdr(input: { lines: string[]; tables?: TdrCell[][][] }, known: readonly string[] = DEFAULT_UNIT_CODES): TdrAnalysis {
  const items: TdrItem[] = [];
  const seen = new Set<string>();
  const add = (list: TdrItem[]) => {
    for (const i of list) {
      const k = itemKey(i);
      if (seen.has(k) || items.length >= MAX_ITEMS) continue;
      seen.add(k);
      items.push(i);
    }
  };
  const textRows: string[] = [];
  for (const table of input.tables ?? []) {
    const split = splitTable(table, known);
    add(split.items);
    textRows.push(...split.textRows);
  }
  const allLines = [...input.lines, ...textRows];
  add(itemsFromLines(allLines, known));

  return {
    items,
    term: extractTerm(allLines.join("\n")),
    conditions: extractConditions(allLines.filter((l) => !itemFromLine(l, known))),
  };
}
