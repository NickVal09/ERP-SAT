/**
 * Reglas de la importación del inventario institucional (Excel «INVENTARIO
 * GENERAL OUTSOURCING»): normalización de textos, tabla de unidades, series,
 * categoría sugerida y llaves de coincidencia. Isomórfico: lo usan el parser
 * (servidor), la vista previa (navegador) y la confirmación (servidor).
 */
import { parseLocaleNumber } from "@/lib/utils";

export type ImportCategory = "MATERIAL" | "EQUIPO" | "OMITIR";
export const IMPORT_CATEGORIES: readonly ImportCategory[] = ["MATERIAL", "EQUIPO", "OMITIR"];
export const IMPORT_CATEGORY_LABEL: Record<ImportCategory, string> = { MATERIAL: "Material", EQUIPO: "Equipo", OMITIR: "Omitir" };

/** Límites de texto (columnas de Resource / Material / Equipment). */
export const MAX_NAME = 200;
export const MAX_SHORT = 100;

// -----------------------------------------------------------------------------
//  Textos
// -----------------------------------------------------------------------------

/** Texto para mostrar y guardar: sin espacios sobrantes (internos ni al final); vacío = null. */
export function cleanText(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const s = String(raw).replace(/[   ]/g, " ").replace(/\s+/g, " ").trim();
  return s === "" ? null : s;
}

/** Sin tildes ni diéresis, en mayúsculas, con los espacios colapsados (Ñ → N). */
export function foldText(raw: string | null | undefined): string {
  return (cleanText(raw) ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase();
}

/**
 * Llave de comparación de descripciones, marcas, modelos y series: sin tildes,
 * mayúsculas, comillas de pulgada unificadas (¨ ″ “ ” '' → ") y espacios colapsados.
 */
export function matchText(raw: string | null | undefined): string {
  return foldText(String(raw ?? "").replace(/[¨″“”]|''/g, '"'))
    .replace(/\s*"\s*/g, '" ')
    .replace(/\s+/g, " ")
    .trim();
}

/** Encabezado canónico: sin tildes, mayúsculas, todo signo distinto de letra/número/# como espacio. */
export function headerText(raw: string | null | undefined): string {
  return foldText(raw)
    .replace(/[^A-Z0-9#]+/g, " ")
    .trim();
}

// -----------------------------------------------------------------------------
//  Encabezados del Excel
// -----------------------------------------------------------------------------

export type ImportField = "location" | "description" | "brand" | "model" | "serial" | "unit" | "stock" | "cost" | "notes" | "delivery";

export const FIELD_LABEL: Record<ImportField, string> = {
  location: "Ubicación",
  description: "Descripción",
  brand: "Marca",
  model: "Modelo",
  serial: "N° de serie",
  unit: "Unidad",
  stock: "Stock físico",
  cost: "Costo unitario",
  notes: "Observaciones",
  delivery: "Entrega / ubicación",
};

const COST_HEADERS = new Set([
  "COSTO", "COSTO UNIT", "COSTO UNITARIO", "C UNIT", "CU", "C U",
  "P UNIT", "P UNITARIO", "PU", "P U", "PRECIO", "PRECIO UNIT", "PRECIO UNITARIO",
  "VALOR UNIT", "VALOR UNITARIO", "COSTO PROMEDIO",
]);

/** Campo al que corresponde un encabezado (null = columna que no se usa). */
export function headerField(raw: string | null | undefined): ImportField | null {
  const h = headerText(raw);
  if (!h) return null;
  if (h === "UBICACION") return "location";
  if (h === "DESCRIPCION" || h.startsWith("DESCRIPCION DEL") || h.startsWith("DESCRIPCION DE ")) return "description";
  if (h === "MARCA") return "brand";
  if (h === "MODELO") return "model";
  if (/(^|\s)SERIE$/.test(h) || h === "SERIE" || h === "NRO DE SERIE" || h === "NUMERO DE SERIE") return "serial";
  if (["UND", "UNID", "UNIDAD", "UNIDADES", "UM", "U M", "UNIDAD DE MEDIDA"].includes(h)) return "unit";
  if (["STOCK FISICO", "STOCK", "CANTIDAD", "CANT", "CANTIDAD FISICA", "CONTEO"].includes(h)) return "stock";
  if (["OBSERVACIONES", "OBSERVACION", "OBS"].includes(h)) return "notes";
  if (h.startsWith("ENTREGA")) return "delivery";
  // "COSTO UNIT (S/)" → "COSTO UNIT S": se quita la moneda
  const cost = h.replace(/\s(S|SOLES|PEN|USD|US)$/, "");
  if (COST_HEADERS.has(cost)) return "cost";
  return null;
}

/** ¿Es la fila de encabezados? (contiene UBICACIÓN y DESCRIPCIÓN). */
export function isHeaderRow(cells: (string | null)[]): boolean {
  const fields = cells.map(headerField);
  return fields.includes("location") && fields.includes("description");
}

// -----------------------------------------------------------------------------
//  Unidades
// -----------------------------------------------------------------------------

export interface UnitRule {
  /** Código de UnitOfMeasure que se usa (o se crea si no existe) */
  code: string;
  name: string;
  /** Otros códigos ya existentes que significan lo mismo (se reutilizan) */
  aliases?: string[];
  /** Cantidad del archivo × factor = cantidad en `code` (ML → litros: 0,001) */
  factor?: number;
  /** Aclaración que se muestra en la vista previa */
  note?: string;
}

const U = (code: string, name: string, extra: Omit<UnitRule, "code" | "name"> = {}): UnitRule => ({ code, name, ...extra });
const UND = U("und", "Unidad");
const LITRO = U("lt", "Litro", { aliases: ["l", "lts"] });

/**
 * Unidad del Excel (sin tildes, mayúsculas, sin puntos ni espacios) → unidad del ERP.
 * Los códigos nuevos siguen los del importador de APU (kit, lt, rll, jgo, pza…).
 *  - EQUI: el ítem es un equipo; se cuenta por unidad.
 *  - ML: en este inventario son mililitros (jabón líquido 500 ML, pegamento PVC 50 ML):
 *    se convierte a litros para no crear «ml», que en los APU significa metro lineal.
 */
export const UNIT_TABLE: Record<string, UnitRule> = {
  UND, UNID: UND, UNIDAD: UND, UNIDADES: UND, UN: UND, U: UND, UNDS: UND,
  EQUI: { ...UND, note: "EQUI se cuenta por unidad" }, EQUIPO: { ...UND, note: "EQUI se cuenta por unidad" }, EQ: { ...UND, note: "EQUI se cuenta por unidad" },
  KIT: U("kit", "Kit"), KITS: U("kit", "Kit"),
  LT: LITRO, LTS: LITRO, L: LITRO, LITRO: LITRO, LITROS: LITRO,
  ML: { ...LITRO, factor: 0.001, note: "ML = mililitros: se convierte a litros (÷ 1000)" },
  GL: U("gal", "Galón"), GAL: U("gal", "Galón"), GLN: U("gal", "Galón"), GALON: U("gal", "Galón"), GALONES: U("gal", "Galón"),
  GR: U("g", "Gramo", { aliases: ["gr"] }), G: U("g", "Gramo", { aliases: ["gr"] }), GRS: U("g", "Gramo", { aliases: ["gr"] }), GRAMO: U("g", "Gramo", { aliases: ["gr"] }), GRAMOS: U("g", "Gramo", { aliases: ["gr"] }),
  KG: U("kg", "Kilogramo"), KGS: U("kg", "Kilogramo"), KILO: U("kg", "Kilogramo"), KILOS: U("kg", "Kilogramo"),
  MT: U("m", "Metro"), MTS: U("m", "Metro"), M: U("m", "Metro"), METRO: U("m", "Metro"), METROS: U("m", "Metro"),
  M2: U("m2", "Metro cuadrado"), M3: U("m3", "Metro cúbico"),
  PAR: U("par", "Par"), PARES: U("par", "Par"),
  ROLLO: U("rll", "Rollo"), ROLLOS: U("rll", "Rollo"), RLL: U("rll", "Rollo"), ROL: U("rll", "Rollo"),
  JGO: U("jgo", "Juego"), JUEGO: U("jgo", "Juego"), JUEGOS: U("jgo", "Juego"), JG: U("jgo", "Juego"),
  PZA: U("pza", "Pieza"), PZAS: U("pza", "Pieza"), PIEZA: U("pza", "Pieza"), PIEZAS: U("pza", "Pieza"),
  CJA: U("cja", "Caja"), CAJA: U("cja", "Caja"), CAJAS: U("cja", "Caja"),
  BLS: U("bls", "Bolsa"), BOLSA: U("bls", "Bolsa"), BOLSAS: U("bls", "Bolsa"),
  GLB: U("glb", "Global"), GLOBAL: U("glb", "Global"),
};

export interface UnitMapping extends UnitRule {
  /** Texto de la celda (null = vacía) */
  raw: string | null;
  factor: number;
  /** La celda estaba vacía: se asume und */
  blank: boolean;
  /** La unidad no está en la tabla: se crea con el código del archivo */
  unknown: boolean;
}

const unitKey = (raw: string) => foldText(raw).replace(/[.\s]/g, "");

/** Unidad del archivo → unidad del ERP (tabla UNIT_TABLE; vacía = und). */
export function mapUnit(raw: string | null | undefined): UnitMapping {
  const text = cleanText(raw);
  if (!text) return { ...UND, raw: null, factor: 1, blank: true, unknown: false };
  const rule = UNIT_TABLE[unitKey(text)];
  if (rule) return { ...rule, raw: text, factor: rule.factor ?? 1, blank: false, unknown: false };
  const code = text.toLowerCase().replace(/\s+/g, "").slice(0, 12);
  return { code, name: text.slice(0, 40), raw: text, factor: 1, blank: false, unknown: true };
}

/**
 * Código existente que corresponde a la unidad (sin distinguir mayúsculas,
 * aceptando alias), o null si hay que crearla.
 */
export function resolveUnitCode(unit: Pick<UnitRule, "code" | "aliases">, existing: readonly string[]): string | null {
  const byLower = new Map(existing.map((c) => [c.toLowerCase(), c] as const));
  for (const c of [unit.code, ...(unit.aliases ?? [])]) {
    const hit = byLower.get(c.toLowerCase());
    if (hit) return hit;
  }
  return null;
}

// -----------------------------------------------------------------------------
//  Series, números y categoría
// -----------------------------------------------------------------------------

/** Valores que significan «sin serie». */
const NO_SERIAL = new Set(["-", "--", "---", "—", "–", ".", "0", "N/A", "NA", "N A", "S/N", "SN", "S N", "SIN SERIE", "NO TIENE", "NINGUNO", "X"]);
/** Valores que dicen que la serie existe pero no se pudo leer. */
const UNREADABLE_SERIAL = new Set(["NO SE VE", "ILEGIBLE", "NO LEGIBLE", "BORRADO", "BORROSO", "NO VISIBLE"]);

/**
 * Serie de la celda: «-» y similares = sin serie; «NO SE VE» = sin serie
 * registrable, pero el ítem sí tiene placa (cuenta como equipo).
 */
export function cleanSerial(raw: string | null | undefined): { serial: string | null; unreadable: boolean } {
  const text = cleanText(raw);
  if (!text) return { serial: null, unreadable: false };
  const f = foldText(text);
  if (NO_SERIAL.has(f) || /^[-–—_.\s]+$/.test(text)) return { serial: null, unreadable: false };
  if (UNREADABLE_SERIAL.has(f)) return { serial: null, unreadable: true };
  return { serial: text, unreadable: false };
}

/** Número de una celda (texto del Excel): null = vacía; NaN = no es un número. */
export function parseCellNumber(raw: string | null | undefined): number | null {
  const text = cleanText(raw);
  if (!text) return null;
  const n = parseLocaleNumber(text);
  return n == null ? Number.NaN : n;
}

/**
 * Categoría sugerida: con serie (o serie ilegible) o unidad EQUI → Equipo; el
 * resto → Material. Los rótulos de pasillo/estante (solo descripción, sin
 * unidad, stock, marca, modelo ni serie) → Omitir.
 */
export function suggestCategory(r: { hasSerial: boolean; unitRaw: string | null; caption: boolean }): ImportCategory {
  if (r.caption) return "OMITIR";
  if (r.hasSerial) return "EQUIPO";
  if (r.unitRaw && ["EQUI", "EQUIPO", "EQ"].includes(unitKey(r.unitRaw))) return "EQUIPO";
  return "MATERIAL";
}

// -----------------------------------------------------------------------------
//  Llaves de coincidencia
// -----------------------------------------------------------------------------

/** Material: descripción + marca + modelo (normalizados). */
export function materialKey(name: string | null | undefined, brand: string | null | undefined, model: string | null | undefined): string {
  return [matchText(name), matchText(brand), matchText(model)].join("|");
}

/** Equipo: descripción + marca + modelo + serie (vacía solo coincide con vacía). */
export function equipmentKey(name: string | null | undefined, brand: string | null | undefined, model: string | null | undefined, serial: string | null | undefined): string {
  return [materialKey(name, brand, model), matchText(serial)].join("|");
}
