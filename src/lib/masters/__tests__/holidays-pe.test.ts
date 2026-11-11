import { describe, expect, it } from "vitest";
import { networkDays } from "@/lib/engine/calendar";
import { easterSunday, peruNationalHolidays } from "@/lib/masters/holidays-pe";
import { calendarInputSchema, holidayInputSchema } from "@/lib/validation/calendar";

describe("easterSunday", () => {
  it.each([
    [2024, 3, 31],
    [2025, 4, 20],
    [2026, 4, 5],
    [2027, 3, 28],
    [2028, 4, 16],
    [2038, 4, 25],
  ])("Pascua %i = %i/%i", (year, month, day) => {
    expect(easterSunday(year)).toEqual({ month, day });
  });
});

describe("peruNationalHolidays", () => {
  it("2026 coincide con el calendario cargado en el seed original", () => {
    expect(peruNationalHolidays(2026).map((h) => h.date)).toEqual([
      "2026-01-01", "2026-04-02", "2026-04-03", "2026-05-01", "2026-06-07", "2026-06-29", "2026-07-23", "2026-07-28",
      "2026-07-29", "2026-08-06", "2026-08-30", "2026-10-08", "2026-11-01", "2026-12-08", "2026-12-09", "2026-12-25",
    ]);
  });

  it("2027: Semana Santa el 25 y 26 de marzo, 16 feriados ordenados", () => {
    const list = peruNationalHolidays(2027);
    expect(list).toHaveLength(16);
    expect(list.find((h) => h.name === "Jueves Santo")?.date).toBe("2027-03-25");
    expect(list.find((h) => h.name === "Viernes Santo")?.date).toBe("2027-03-26");
    expect(list.map((h) => h.date)).toEqual([...list.map((h) => h.date)].sort());
  });

  it("días hábiles 2027 Lun–Sáb: 313 días laborables menos los feriados que no caen domingo", () => {
    const list = peruNationalHolidays(2027);
    const onSunday = list.filter((h) => new Date(`${h.date}T00:00:00Z`).getUTCDay() === 0).length;
    // 2027 tiene 52 domingos → 365 − 52 = 313 días Lun–Sáb
    expect(networkDays("2027-01-01", "2027-12-31", "0000001", [])).toBe(313);
    expect(networkDays("2027-01-01", "2027-12-31", "0000001", list.map((h) => h.date))).toBe(313 - (list.length - onSunday));
  });

  it("rechaza años fuera de rango", () => {
    expect(() => peruNationalHolidays(1999)).toThrow(RangeError);
    expect(() => peruNationalHolidays(2026.5)).toThrow(RangeError);
  });
});

describe("validación del calendario", () => {
  it("no acepta una semana sin días laborables ni fechas imposibles", () => {
    expect(calendarInputSchema.safeParse({ id: null, name: "Obra", weekendMask: "1111111", isDefault: false }).success).toBe(false);
    expect(calendarInputSchema.safeParse({ id: null, name: "Obra", weekendMask: "0000011", isDefault: false }).success).toBe(true);
    const holiday = { id: null, calendarId: "c", name: "Feriado", isNational: false };
    expect(holidayInputSchema.safeParse({ ...holiday, date: "2027-02-29" }).success).toBe(false);
    expect(holidayInputSchema.safeParse({ ...holiday, date: "2028-02-29" }).success).toBe(true);
  });
});
