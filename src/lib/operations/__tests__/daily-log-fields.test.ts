import { describe, expect, it } from "vitest";
import {
  activitiesFromSummary,
  activitiesToSummary,
  assignmentCovers,
  canEditDailyLog,
  materialOverdraws,
  materialRemaining,
  measurementError,
  normalizeActivities,
  normalizeMeasurement,
  parseMeasureNumber,
  readActivities,
  readMeasurements,
} from "../daily-log-fields";

describe("Mediciones: número y error %", () => {
  it("interpreta coma o punto decimal y rechaza texto", () => {
    expect(parseMeasureNumber("12.5")).toBe(12.5);
    expect(parseMeasureNumber("12,5")).toBe(12.5);
    expect(parseMeasureNumber(" -3 ")).toBe(-3);
    expect(parseMeasureNumber("1,234")).toBe(1.234);
    expect(parseMeasureNumber("1.234,5")).toBe(1234.5);
    expect(parseMeasureNumber("1,234.5")).toBe(1234.5);
    expect(parseMeasureNumber("OK")).toBeNull();
    expect(parseMeasureNumber("")).toBeNull();
    expect(parseMeasureNumber("1.2.3")).toBeNull();
    expect(parseMeasureNumber("1,2,3")).toBeNull();
    expect(parseMeasureNumber("4-20")).toBeNull();
  });

  it("error = (medido − referencia) / referencia × 100, con 2 decimales", () => {
    expect(measurementError("48.5", "50")).toBe(-3);
    expect(measurementError("20,08", "20")).toBe(0.4);
    expect(measurementError("12.06", "12")).toBe(0.5);
    expect(measurementError("4.016", "4")).toBe(0.4);
    expect(measurementError("50", "50")).toBe(0);
    expect(Object.is(measurementError("50", "50"), -0)).toBe(false);
  });

  it("sin error cuando falta un número o la referencia es 0", () => {
    expect(measurementError("OK", "50")).toBeNull();
    expect(measurementError("48", null)).toBeNull();
    expect(measurementError("48", "")).toBeNull();
    expect(measurementError("5", "0")).toBeNull();
  });

  it("normaliza y recalcula el error (no confía en el del cliente)", () => {
    expect(normalizeMeasurement({ item: " Capacitancia C1 ", unit: "µF", value: " 48,5", reference: "50 " })).toEqual({ item: "Capacitancia C1", unit: "µF", value: "48,5", reference: "50", error: -3 });
    expect(normalizeMeasurement({ item: "Aislamiento", value: "OK", reference: "  " })).toEqual({ item: "Aislamiento", unit: "", value: "OK", reference: null, error: null });
  });

  it("lee el JSON guardado con tolerancia (partes antiguos o filas raras)", () => {
    expect(readMeasurements(null)).toEqual([]);
    expect(readMeasurements("x")).toEqual([]);
    expect(readMeasurements([{ item: "I fase R", unit: "A", value: 10.5, reference: 10, error: 99 }, { foo: 1 }, null])).toEqual([
      { item: "I fase R", unit: "A", value: "10.5", reference: "10", error: 5 },
    ]);
  });
});

describe("Actividades", () => {
  it("quita numeración manual y líneas vacías", () => {
    expect(normalizeActivities(["1. Bloqueo LOTO", "  ", "2) Medición de aislamiento", "- Limpieza", "• Pruebas"])).toEqual(["Bloqueo LOTO", "Medición de aislamiento", "Limpieza", "Pruebas"]);
  });

  it("mapea el resumen de los partes antiguos y genera el resumen numerado", () => {
    expect(activitiesFromSummary("Tendido de cable\n\n2. Montaje de tablero TD-02")).toEqual(["Tendido de cable", "Montaje de tablero TD-02"]);
    expect(activitiesFromSummary(null)).toEqual([]);
    expect(activitiesToSummary(["A", "B"])).toBe("1. A\n2. B");
    expect(activitiesToSummary([])).toBeNull();
    expect(readActivities(["  A ", 3, "", "B"])).toEqual(["A", "B"]);
    expect(readActivities(null)).toBeNull();
    expect(readActivities([])).toBeNull();
  });
});

describe("Recursos de la OT", () => {
  it("la asignación a la cuadrilla cubre la fecha del parte", () => {
    const p = { start: "2026-11-02", end: "2026-11-20", releasedOn: null };
    expect(assignmentCovers(p, "2026-11-01")).toBe(false);
    expect(assignmentCovers(p, "2026-11-02")).toBe(true);
    expect(assignmentCovers(p, "2026-11-20")).toBe(true);
    expect(assignmentCovers(p, "2026-11-21")).toBe(false);
    expect(assignmentCovers({ start: "2026-11-02", end: null, releasedOn: null }, "2027-01-15")).toBe(true);
    // Liberado el 10: sigue valiendo para partes anteriores, no posteriores
    expect(assignmentCovers({ start: "2026-11-02", end: "2026-11-30", releasedOn: "2026-11-10" }, "2026-11-09")).toBe(true);
    expect(assignmentCovers({ start: "2026-11-02", end: "2026-11-30", releasedOn: "2026-11-10" }, "2026-11-11")).toBe(false);
  });

  it("saldo de material despachado sin consumir", () => {
    expect(materialRemaining(100, 60)).toBe(40);
    expect(materialRemaining(10, 12)).toBe(0);
    expect(materialRemaining(0.3, 0.1)).toBe(0.2);
  });

  it("detecta consumos que superan el saldo (sumando filas del mismo material)", () => {
    const balance = new Map([
      ["cable", { issued: 100, consumedElsewhere: 60 }],
      ["borne", { issued: 20, consumedElsewhere: 0 }],
    ]);
    expect(materialOverdraws([{ resourceId: "cable", quantity: 40 }, { resourceId: "borne", quantity: 20 }], balance)).toEqual([]);
    expect(materialOverdraws([{ resourceId: "cable", quantity: 25 }, { resourceId: "cable", quantity: 20 }], balance)).toEqual([{ resourceId: "cable", requested: 45, remaining: 40 }]);
    // Nunca despachado a la OT
    expect(materialOverdraws([{ resourceId: "cinta", quantity: 1 }], balance)).toEqual([{ resourceId: "cinta", requested: 1, remaining: 0 }]);
    // Cantidades en cero no cuentan
    expect(materialOverdraws([{ resourceId: "cinta", quantity: 0 }], balance)).toEqual([]);
    // Redondeo decimal (0,1 + 0,2)
    expect(materialOverdraws([{ resourceId: "x", quantity: 0.1 }, { resourceId: "x", quantity: 0.2 }], new Map([["x", { issued: 0.3, consumedElsewhere: 0 }]]))).toEqual([]);
  });
});

describe("Quién modifica el parte", () => {
  const wo = { supervisorId: "sup", residentId: "res" };
  const user = (id: string, roles: string[] = ["SUPERVISOR"]) => ({ id, roles });
  it("autor, supervisor o residente de la OT y administrador; nunca aprobado", () => {
    for (const status of ["BORRADOR", "OBSERVADO", "ENVIADO"]) {
      expect(canEditDailyLog(user("autor"), { status, reportedById: "autor" }, wo)).toBe(true);
      expect(canEditDailyLog(user("sup"), { status, reportedById: "otro" }, wo)).toBe(true);
      expect(canEditDailyLog(user("res", ["RESIDENTE"]), { status, reportedById: "otro" }, wo)).toBe(true);
      expect(canEditDailyLog(user("adm", ["ADMIN"]), { status, reportedById: "otro" }, wo)).toBe(true);
      expect(canEditDailyLog(user("ajeno", ["RESIDENTE"]), { status, reportedById: "otro" }, wo)).toBe(false);
    }
    expect(canEditDailyLog(user("autor"), { status: "APROBADO", reportedById: "autor" }, wo)).toBe(false);
    expect(canEditDailyLog(user("adm", ["ADMIN"]), { status: "APROBADO", reportedById: "otro" }, wo)).toBe(false);
  });
});
