import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const money = new Intl.NumberFormat("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty4 = new Intl.NumberFormat("es-PE", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const pct = new Intl.NumberFormat("es-PE", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Zona horaria fija: servidor y navegador formatean igual (sin desajustes de hidratación)
const dateTime = new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima" });
// Fechas sin hora ("2026-11-08", columnas @db.Date): se leen en UTC para no correr un día
const dateOnly = new Intl.DateTimeFormat("es-PE", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

export const fmt = {
  money: (n: number) => money.format(n),
  qty: (n: number) => qty4.format(n),
  pct: (n: number) => pct.format(n),
  currency: (n: number, currency: "PEN" | "USD" = "PEN") => `${currency === "PEN" ? "S/" : "US$"} ${money.format(n)}`,
  dateTime: (iso: string | Date) => dateTime.format(typeof iso === "string" ? new Date(iso) : iso),
  date: (iso: string) => dateOnly.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`)),
};

/**
 * Interpreta lo que el usuario escribe en una celda: "1,234.56" (es-PE),
 * "1.234,56" (pegado desde Excel en otra configuración regional), "12,5" o "1234.56".
 */
export function parseLocaleNumber(raw: string): number | null {
  const s = raw.trim().replace(/\s|S\/|US\$|%/g, "");
  if (s === "") return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let normalized = s;
  if (lastComma > -1 && lastDot > -1) {
    normalized = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma > -1) {
    normalized = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

export function uid(prefix = "tmp") {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}
