import { describe, expect, it } from "vitest";
import { calculateQuote, networkDays } from "@/lib/engine/apu-engine";
import { freezeCalendar, frozenHolidayDates, parseFrozenCalendar } from "@/server/quotes/frozen-calendar";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** BD mínima: solo lo que usa freezeCalendar. */
function fakeDb(holidays: string[], weekendMask = "0000001") {
  return {
    workCalendar: {
      findUnique: async () => ({
        id: "cal",
        name: "Obra Lun–Sáb (Perú)",
        weekendMask,
        isDefault: true,
        holidays: holidays.map((h, i) => ({ id: `h${i}`, calendarId: "cal", date: d(h), name: `F${i}`, isNational: true })),
      }),
    },
  } as unknown as Parameters<typeof freezeCalendar>[0];
}

describe("calendario congelado", () => {
  it("guarda la máscara y solo los feriados dentro del plazo", async () => {
    const f = await freezeCalendar(fakeDb(["2027-01-01", "2027-03-25", "2027-03-26", "2027-07-28"]), {
      calendarId: "cal",
      startDate: d("2027-03-01"),
      endDate: d("2027-04-30"),
    });
    expect(f).toEqual({
      name: "Obra Lun–Sáb (Perú)",
      weekendMask: "0000001",
      holidays: [
        { date: "2027-03-25", name: "F1" },
        { date: "2027-03-26", name: "F2" },
      ],
    });
  });

  it("los feriados fuera del plazo no cambian los días hábiles (por eso no se guardan)", async () => {
    const all = ["2027-01-01", "2027-03-25", "2027-03-26", "2027-07-28"];
    const f = await freezeCalendar(fakeDb(all), { calendarId: "cal", startDate: d("2027-03-01"), endDate: d("2027-04-30") });
    expect(networkDays("2027-03-01", "2027-04-30", f.weekendMask, frozenHolidayDates(f))).toBe(networkDays("2027-03-01", "2027-04-30", "0000001", all));
  });

  it("acepta un plazo invertido y uno sin fechas", async () => {
    const inverted = await freezeCalendar(fakeDb(["2027-03-25"]), { calendarId: "cal", startDate: d("2027-04-30"), endDate: d("2027-03-01") });
    expect(inverted.holidays).toHaveLength(1);
    const open = await freezeCalendar(fakeDb(["2027-03-25"]), { calendarId: "cal", startDate: null, endDate: null });
    expect(open.holidays).toEqual([]);
    const none = await freezeCalendar(fakeDb([]), { calendarId: null, startDate: d("2027-03-01"), endDate: d("2027-04-30") });
    expect(none).toEqual({ name: null, weekendMask: "0000001", holidays: [] });
  });

  it("lee el JSON guardado y descarta formas inválidas", () => {
    const ok = { name: "X", weekendMask: "0000011", holidays: [{ date: "2027-03-25", name: "Jueves Santo" }] };
    expect(parseFrozenCalendar(ok)).toEqual(ok);
    expect(parseFrozenCalendar(null)).toBeNull();
    expect(parseFrozenCalendar({ weekendMask: "000001", holidays: [] })).toBeNull();
    expect(parseFrozenCalendar({ weekendMask: "0000001", holidays: [{ date: "25/03/2027" }] })).toBeNull();
    expect(parseFrozenCalendar([1, 2])).toBeNull();
  });

  it("un feriado nuevo en el plazo cambia el resultado del motor: lo congelado lo evita", () => {
    const base = {
      startDate: "2027-03-01",
      endDate: "2027-04-30",
      dailyHours: 8,
      wbs: [],
      overheadItems: [],
      markup: { ggMode: "DESAGREGADO" as const, utilityPct: 0.1 },
      weekendMask: "0000001",
    };
    const frozen = calculateQuote({ ...base, holidays: ["2027-03-25", "2027-03-26"] });
    const withNewHoliday = calculateQuote({ ...base, holidays: ["2027-03-25", "2027-03-26", "2027-04-15"] });
    expect(withNewHoliday.workingDays).toBe(frozen.workingDays - 1);
  });
});
