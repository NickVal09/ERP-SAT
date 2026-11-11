/**
 * RUC (Registro Único de Contribuyentes, SUNAT): 11 dígitos.
 *   10 persona natural con negocio · 15 / 16 / 17 casos especiales · 20 persona jurídica
 * El último dígito es verificador (módulo 11, pesos 5 4 3 2 7 6 5 4 3 2).
 */
export const RUC_PREFIXES = ["10", "15", "16", "17", "20"] as const;
const WEIGHTS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

/** Deja solo los dígitos ("20-12345678-9" → "20123456789"). */
export const normalizeRuc = (raw: string) => raw.replace(/\D/g, "");

export function rucCheckDigit(first10: string): number {
  const sum = [...first10].reduce((acc, c, i) => acc + Number(c) * WEIGHTS[i]!, 0);
  return (11 - (sum % 11)) % 10;
}

export type RucCheck = { ok: true; kind: "JURIDICA" | "NATURAL" | "OTRO" } | { ok: false; error: string };

export function checkRuc(raw: string): RucCheck {
  const ruc = normalizeRuc(raw);
  if (ruc.length !== 11) return { ok: false, error: "El RUC tiene 11 dígitos." };
  if (!(RUC_PREFIXES as readonly string[]).includes(ruc.slice(0, 2))) return { ok: false, error: "El RUC debe empezar con 10, 15, 16, 17 o 20." };
  if (rucCheckDigit(ruc.slice(0, 10)) !== Number(ruc[10])) return { ok: false, error: "RUC no válido: el dígito verificador no coincide." };
  return { ok: true, kind: ruc.startsWith("20") ? "JURIDICA" : ruc.startsWith("10") ? "NATURAL" : "OTRO" };
}

const RUC_KIND = { JURIDICA: "Persona jurídica", NATURAL: "Persona natural con negocio", OTRO: "Contribuyente especial" } as const;

/**
 * Estado del RUC mientras se escribe en una ficha. El dígito verificador solo se
 * exige si el RUC es nuevo o cambió (igual que el servidor); a uno ya guardado que
 * no cuadra solo se le avisa.
 */
export function rucStatus(value: string, saved: string | null): { error: string | null; hint: string | null } {
  const ruc = normalizeRuc(value);
  if (!ruc) return { error: null, hint: "11 dígitos, sin guiones." };
  if (ruc.length < 11) return { error: null, hint: `${ruc.length} de 11 dígitos.` };
  const check = checkRuc(ruc);
  if (ruc === saved) {
    return check.ok ? { error: null, hint: RUC_KIND[check.kind] } : { error: null, hint: "Registrado antes de validar el dígito verificador: confírmelo en SUNAT." };
  }
  return check.ok ? { error: null, hint: `${RUC_KIND[check.kind]} · dígito verificador correcto.` } : { error: check.error, hint: null };
}
