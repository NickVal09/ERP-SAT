import { z } from "zod";
import { MAX_HOLIDAY_YEAR, MIN_HOLIDAY_YEAR } from "@/lib/masters/holidays-pe";

/** Contratos de las acciones del calendario laboral. */
const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Ingrese la fecha.")
  .refine((s) => {
    const [y, m, d] = s.split("-").map(Number) as [number, number, number];
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d && y >= MIN_HOLIDAY_YEAR && y <= MAX_HOLIDAY_YEAR;
  }, "Fecha no válida.");

export const calendarInputSchema = z.object({
  id: z.string().min(1).nullable(),
  name: z.string().trim().min(2, "Ingrese el nombre del calendario.").max(80, "Máximo 80 caracteres."),
  weekendMask: z
    .string()
    .regex(/^[01]{7}$/, "Máscara de días no válida.")
    .refine((m) => m !== "1111111", "Al menos un día de la semana debe ser laborable."),
  isDefault: z.boolean(),
});

export const holidayInputSchema = z.object({
  id: z.string().min(1).nullable(),
  calendarId: z.string().min(1),
  date: isoDay,
  name: z.string().trim().min(2, "Ingrese el nombre del feriado.").max(120, "Máximo 120 caracteres."),
  isNational: z.boolean(),
});

export const nationalHolidaysInputSchema = z.object({
  calendarId: z.string().min(1),
  year: z.number().int().min(MIN_HOLIDAY_YEAR).max(MAX_HOLIDAY_YEAR),
});

export type CalendarInput = z.infer<typeof calendarInputSchema>;
export type HolidayInput = z.infer<typeof holidayInputSchema>;
