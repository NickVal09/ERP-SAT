/**
 * Importes en letras (formato de comprobantes peruanos):
 *   38 420.15 PEN → "TREINTA Y OCHO MIL CUATROCIENTOS VEINTE CON 15/100 SOLES"
 * Isomórfico y sin dependencias.
 */

const UNITS = [
  "cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve",
  "diez", "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve",
  "veinte", "veintiuno", "veintidós", "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve",
];
const TENS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const HUNDREDS = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"];

/** 1..999. `apocope`: "uno" → "un" delante de "mil" / "millones". */
function below1000(n: number, apocope: boolean): string {
  if (n === 100) return "cien";
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(HUNDREDS[h]!);
  if (r) {
    let w = r < 30 ? UNITS[r]! : `${TENS[Math.floor(r / 10)]!}${r % 10 ? ` y ${UNITS[r % 10]!}` : ""}`;
    if (apocope) w = w.replace(/veintiuno$/, "veintiún").replace(/uno$/, "un");
    parts.push(w);
  }
  return parts.join(" ");
}

/** 1..999 999 */
function below1e6(n: number, apocope: boolean): string {
  const th = Math.floor(n / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (th) parts.push(th === 1 ? "mil" : `${below1000(th, true)} mil`);
  if (rest) parts.push(below1000(rest, apocope));
  return parts.join(" ");
}

/** Entero no negativo en letras (minúsculas), hasta 999 999 999 999. */
export function integerToWords(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`No se puede expresar en letras: ${n}`);
  if (n >= 1e12) throw new RangeError("Importe demasiado grande para expresarlo en letras");
  if (n === 0) return "cero";
  const millions = Math.floor(n / 1e6);
  const rest = n % 1e6;
  const parts: string[] = [];
  if (millions) parts.push(millions === 1 ? "un millón" : `${below1e6(millions, true)} millones`);
  if (rest) parts.push(below1e6(rest, false));
  return parts.join(" ");
}

export const CURRENCY_WORDS = { PEN: "SOLES", USD: "DÓLARES AMERICANOS" } as const;

/** "SON: … CON 15/100 SOLES" sin el prefijo "SON:". Redondea a céntimos (half-up). */
export function amountInWords(amount: number, currency: keyof typeof CURRENCY_WORDS = "PEN"): string {
  if (!Number.isFinite(amount)) throw new RangeError(`Importe inválido: ${amount}`);
  // Céntimos enteros sin errores binarios: 0.285 → 29
  const cents = Math.round(Number((Math.abs(amount) * 100).toFixed(6)));
  const integer = Math.floor(cents / 100);
  const words = `${integerToWords(integer)} con ${String(cents % 100).padStart(2, "0")}/100 ${CURRENCY_WORDS[currency]}`;
  return (amount < 0 ? `menos ${words}` : words).toUpperCase();
}

/** "Quince (15)" — para plazos y validez. */
export function countInWords(n: number): string {
  const w = integerToWords(n);
  return `${w.charAt(0).toUpperCase()}${w.slice(1)} (${n})`;
}
