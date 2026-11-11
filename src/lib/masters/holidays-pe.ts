/**
 * Feriados nacionales del Perú (régimen laboral privado), según la normativa
 * vigente a 2026: D. Leg. 713 y leyes que agregaron el 7 de junio, 23 de julio,
 * 6 de agosto y 9 de diciembre. Jueves y Viernes Santo dependen de la Pascua.
 *
 * Los "días no laborables" que decreta el Ejecutivo (sector público, recuperables)
 * no son feriados: se agregan a mano en el calendario si la obra los respetará.
 * Verificar cada año contra El Peruano antes de cotizar.
 */
const FIXED: [month: number, day: number, name: string][] = [
  [1, 1, "Año Nuevo"],
  [5, 1, "Día del Trabajo"],
  [6, 7, "Batalla de Arica y Día de la Bandera"],
  [6, 29, "San Pedro y San Pablo"],
  [7, 23, "Día de la Fuerza Aérea del Perú"],
  [7, 28, "Fiestas Patrias"],
  [7, 29, "Fiestas Patrias"],
  [8, 6, "Batalla de Junín"],
  [8, 30, "Santa Rosa de Lima"],
  [10, 8, "Combate de Angamos"],
  [11, 1, "Todos los Santos"],
  [12, 8, "Inmaculada Concepción"],
  [12, 9, "Batalla de Ayacucho"],
  [12, 25, "Navidad"],
];

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Domingo de Pascua (algoritmo gregoriano anónimo de Meeus/Jones/Butcher). */
export function easterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

export const MIN_HOLIDAY_YEAR = 2000;
export const MAX_HOLIDAY_YEAR = 2100;

/** Feriados nacionales del año, ordenados por fecha ("YYYY-MM-DD"). */
export function peruNationalHolidays(year: number): { date: string; name: string }[] {
  if (!Number.isInteger(year) || year < MIN_HOLIDAY_YEAR || year > MAX_HOLIDAY_YEAR) {
    throw new RangeError(`Año fuera de rango (${MIN_HOLIDAY_YEAR}–${MAX_HOLIDAY_YEAR}).`);
  }
  const easter = easterSunday(year);
  const sunday = Date.UTC(year, easter.month - 1, easter.day);
  const shift = (days: number) => new Date(sunday + days * 86_400_000).toISOString().slice(0, 10);
  return [
    ...FIXED.map(([m, d, name]) => ({ date: iso(year, m, d), name })),
    { date: shift(-3), name: "Jueves Santo" },
    { date: shift(-2), name: "Viernes Santo" },
  ].sort((x, y) => x.date.localeCompare(y.date));
}
