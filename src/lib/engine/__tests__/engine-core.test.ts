import { describe, expect, it } from "vitest";
import {
  allocateProportionally,
  approvalOutcome,
  approvalSignaturePayload,
  canSignStage,
  canTransition,
  computeApu,
  crewQuantity,
  d,
  effectiveHourlyCostForShift,
  equipmentHourlyRate,
  isQuoteEditable,
  laborCost,
  laborCostForHours,
  marginFactorFor,
  marginedPrice,
  networkDays,
  nextRevision,
  revisionIndex,
  revisionLabel,
  scheduleTask,
  splitOvertime,
  stableStringify,
  taskDurationDays,
  workday,
  dateKey,
  type ApuInput,
} from "../apu-engine";

const CABLE_APU: ApuInput = {
  dailyOutput: 100, // m/día
  dailyHours: 8,
  lines: [
    { id: "op", resourceId: "MO-OPE", category: "MANO_DE_OBRA", quantityMode: "CUADRILLA", crew: 1, unitPrice: 25 },
    { id: "ay", resourceId: "MO-AYU", category: "MANO_DE_OBRA", quantityMode: "CUADRILLA", crew: 2, unitPrice: 18.5 },
    { id: "hm", resourceId: "EQ-HM", category: "EQUIPO_HERRAMIENTA", quantityMode: "PORCENTAJE", percent: 0.03, percentBase: "MANO_DE_OBRA", unitPrice: 0 },
    { id: "cb", resourceId: "MT-NYY", category: "MATERIAL", quantityMode: "CANTIDAD_FIJA", quantity: 1, wastePct: 0.05, unitPrice: 12.4 },
    { id: "sc", resourceId: "SC-MEG", category: "SUBCONTRATO", quantityMode: "CANTIDAD_FIJA", quantity: 0.01, unitPrice: 150 },
  ],
};

describe("decimal", () => {
  it("evita errores de coma flotante", () => {
    expect(d(0.1).plus(0.2).toNumber()).toBe(0.3);
  });
  it("prorratea con suma exacta (mayor residuo)", () => {
    const parts = allocateProportionally(d(100), [d(1), d(1), d(1)], 2).map((p) => p.toNumber());
    expect(parts).toEqual([33.34, 33.33, 33.33]);
    expect(parts.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 10);
  });
});

describe("APU", () => {
  it("Cantidad = (Jornada / Rendimiento) × Cuadrilla", () => {
    expect(crewQuantity(8, 4, 1).toNumber()).toBe(2);
    expect(crewQuantity(8, 4, 0.5).toNumber()).toBe(1);
    expect(crewQuantity(8, 0, 1).toNumber()).toBe(0);
  });

  it("calcula parciales, % MO y costo unitario", () => {
    const r = computeApu(CABLE_APU);
    const byId = Object.fromEntries(r.lines.map((l) => [l.id, l]));
    expect(byId.op).toMatchObject({ quantity: 0.08, partial: 2 });
    expect(byId.ay).toMatchObject({ quantity: 0.16, partial: 2.96 });
    expect(byId.hm).toMatchObject({ quantity: 0.03, unitPrice: 4.96, partial: 0.15 });
    expect(byId.cb).toMatchObject({ quantity: 1.05, partial: 13.02 });
    expect(byId.sc).toMatchObject({ quantity: 0.01, partial: 1.5 });
    expect(r.byCategory).toEqual({ MANO_DE_OBRA: 4.96, MATERIAL: 13.02, EQUIPO_HERRAMIENTA: 0.15, SUBCONTRATO: 1.5 });
    expect(r.unitCost).toBe(19.63);
    expect(r.laborHoursPerUnit).toBe(0.24);
    expect(r.warnings).toEqual([]);
  });

  it("advierte rendimiento 0 y CUADRILLA en materiales", () => {
    const r = computeApu({
      dailyOutput: 0,
      dailyHours: 8,
      lines: [{ id: "x", resourceId: "M", category: "MATERIAL", quantityMode: "CUADRILLA", crew: 1, unitPrice: 1 }],
    });
    expect(r.unitCost).toBe(0);
    expect(r.warnings.length).toBe(2);
  });
});

describe("Mano de obra", () => {
  it("costo empresa y costo hh (régimen general)", () => {
    const r = laborCost({ monthlySalary: 3000 });
    expect(r.legalHourlyWage).toBe(12.5);
    expect(r.monthlyCost).toBe(4379.166);
    expect(r.productiveHoursPerMonth).toBe(208);
    expect(r.hourlyCost).toBe(21.0537);
    expect(r.socialChargesFactor).toBe(0.459722);
  });

  it("divide sobretiempo en tramos 25 % / 35 %", () => {
    expect(splitOvertime(3)).toEqual({ tier1Hours: 2, tier2Hours: 1 });
    expect(splitOvertime(1.5)).toEqual({ tier1Hours: 1.5, tier2Hours: 0 });
    expect(splitOvertime(-1)).toEqual({ tier1Hours: 0, tier2Hours: 0 });
  });

  it("costo real de 8 h normales + 2 h al 25 %", () => {
    const r = laborCostForHours({ monthlySalary: 3000, normalHours: 8, overtime25Hours: 2 });
    expect(r.total).toBe(217.35);
    expect(r.hours).toBe(10);
  });

  it("costo hh efectivo de una jornada de 10 h", () => {
    expect(effectiveHourlyCostForShift({ monthlySalary: 3000, shiftHours: 10 })).toBe(21.7349);
    expect(effectiveHourlyCostForShift({ monthlySalary: 3000, shiftHours: 8 })).toBe(21.0537);
  });
});

describe("Equipos", () => {
  it("tarifa horaria por IMA", () => {
    const r = equipmentHourlyRate({ ownership: "PROPIO", acquisitionValue: 100000, residualValuePct: 0.2, usefulLifeYears: 5, annualHours: 2000 });
    expect(r).toMatchObject({ ima: 68000, depreciation: 8, interest: 4.08, insurance: 1.02, maintenance: 6.4, ownershipCost: 13.1, hourlyRate: 19.5 });
  });
  it("incluye combustible y lubricantes", () => {
    const r = equipmentHourlyRate({ ownership: "PROPIO", acquisitionValue: 100000, fuelGalPerHour: 2, fuelPricePerGal: 15, lubricantFactor: 0.1 });
    expect(r.hourlyRate).toBe(52.5);
  });
  it("equipo alquilado = alquiler + consumibles", () => {
    expect(equipmentHourlyRate({ ownership: "ALQUILADO", rentalRatePerHour: 120, fuelGalPerHour: 1, fuelPricePerGal: 16 }).hourlyRate).toBe(136);
  });
  it("factor de marginación por umbral", () => {
    const tiers = [
      { minCost: 0, maxCost: 100, factor: 1.3 },
      { minCost: 100, maxCost: 1000, factor: 1.2 },
      { minCost: 1000, maxCost: null, factor: 1.12 },
    ];
    expect(marginFactorFor(99.99, tiers)).toBe(1.3);
    expect(marginFactorFor(100, tiers)).toBe(1.2);
    expect(marginFactorFor(5000, tiers)).toBe(1.12);
    expect(marginFactorFor(5000, tiers, 1.05)).toBe(1.05);
    expect(marginedPrice(250, tiers)).toBe(300);
  });
});

describe("Calendario (NETWORKDAYS.INTL / WORKDAY.INTL)", () => {
  const feriados = ["2026-12-08", "2026-12-25"];
  it("cuenta días hábiles con feriados", () => {
    expect(networkDays("2026-12-01", "2026-12-31", "0000011", feriados)).toBe(21);
    expect(networkDays("2026-12-31", "2026-12-01", "0000011", feriados)).toBe(-21);
    expect(networkDays("2026-11-02", "2026-11-14", "0000001")).toBe(12);
  });
  it("avanza días hábiles", () => {
    expect(dateKey(workday("2026-11-06", 1, "0000001"))).toBe("2026-11-07");
    expect(dateKey(workday("2026-11-06", 2, "0000011"))).toBe("2026-11-10");
  });
  it("duración y programación de partidas", () => {
    expect(taskDurationDays(250, 100, 1)).toBe(3);
    expect(taskDurationDays(250, 100, 2)).toBe(2);
    expect(taskDurationDays(0, 100)).toBe(0);
    const s = scheduleTask("2026-11-08", 3, "0000001");
    expect([dateKey(s.start), dateKey(s.end)]).toEqual(["2026-11-09", "2026-11-11"]);
  });
});

describe("Revisiones y workflow", () => {
  it("etiquetas de revisión estilo Excel", () => {
    expect([0, 1, 25, 26, 27, 701, 702].map(revisionLabel)).toEqual(["A", "B", "Z", "AA", "AB", "ZZ", "AAA"]);
    expect(revisionIndex("AB")).toBe(27);
    expect(nextRevision({ revisionNumber: 0 })).toEqual({ revision: "B", revisionNumber: 1 });
  });
  it("bloqueo y transiciones", () => {
    expect(isQuoteEditable({ status: "BORRADOR", isLocked: false })).toBe(true);
    expect(isQuoteEditable({ status: "ENVIADA", isLocked: true })).toBe(false);
    expect(canTransition("BORRADOR", "EN_REVISION")).toBe(true);
    expect(canTransition("ENVIADA", "BORRADOR")).toBe(false);
  });
  it("aprobación secuencial", () => {
    expect(approvalOutcome([])).toEqual({ outcome: "PENDIENTE", nextStage: "COMERCIAL" });
    expect(approvalOutcome([{ stage: "COMERCIAL", decision: "APROBADO" }])).toEqual({ outcome: "PENDIENTE", nextStage: "GERENCIA_TECNICA" });
    expect(
      approvalOutcome([
        { stage: "COMERCIAL", decision: "APROBADO" },
        { stage: "GERENCIA_TECNICA", decision: "APROBADO" },
        { stage: "FINANZAS", decision: "APROBADO" },
      ]),
    ).toEqual({ outcome: "APROBADA" });
    expect(approvalOutcome([{ stage: "FINANZAS", decision: "RECHAZADO" }])).toEqual({ outcome: "RECHAZADA" });
  });
  it("JSON canónico para firmar", () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });
  it("en aprobación no se edita, aunque no esté bloqueada", () => {
    expect(isQuoteEditable({ status: "EN_REVISION", isLocked: false })).toBe(false);
    expect(isQuoteEditable({ status: "RECHAZADA", isLocked: false })).toBe(true);
  });
  it("quién puede firmar cada etapa", () => {
    const pending = (["COMERCIAL", "GERENCIA_TECNICA", "FINANZAS"] as const).map((stage) => ({ stage, decision: "PENDIENTE" as const, approverId: null }));
    const comercial = { id: "u1", roles: ["COMERCIAL"] };
    const gerente = { id: "u2", roles: ["GERENTE_TECNICO"] };
    const admin = { id: "u9", roles: ["ADMIN"] };

    expect(canSignStage(comercial, "COMERCIAL", pending)).toEqual({ ok: true });
    // fuera de turno
    expect(canSignStage(gerente, "GERENCIA_TECNICA", pending).ok).toBe(false);
    // rol equivocado
    expect(canSignStage(gerente, "COMERCIAL", pending).ok).toBe(false);
    // ADMIN suple el rol…
    expect(canSignStage(admin, "COMERCIAL", pending)).toEqual({ ok: true });
    // …pero no puede firmar dos etapas de la misma ronda
    const afterAdmin = pending.map((a) => (a.stage === "COMERCIAL" ? { ...a, decision: "APROBADO" as const, approverId: "u9" } : a));
    expect(canSignStage(admin, "GERENCIA_TECNICA", afterAdmin).ok).toBe(false);
    expect(canSignStage(gerente, "GERENCIA_TECNICA", afterAdmin)).toEqual({ ok: true });
  });
  it("texto firmado: canónico y compatible con firmas sin hash de contenido", () => {
    const base = {
      quoteId: "q1", code: "SAT-26-PE-0001", revision: "B", stage: "COMERCIAL" as const, decision: "APROBADO" as const,
      userId: "u1", total: 48381.75, decidedAt: new Date("2026-11-08T12:00:00.000Z"),
    };
    // Firma antigua (sin contentHash) = mismo texto que antes de agregar el campo
    expect(approvalSignaturePayload({ ...base, contentHash: null })).toBe(stableStringify(base));
    expect(approvalSignaturePayload({ ...base, contentHash: "ab".repeat(32) })).toContain('"contentHash":"abab');
    expect(approvalSignaturePayload({ ...base, total: 48381.76 })).not.toBe(approvalSignaturePayload(base));
  });
});
