import { describe, expect, it } from "vitest";
import { buildPayload, fingerprint, initialState, pricingInput, type ResourceFormSource } from "@/components/masters/resource-form";
import { priceResource } from "@/lib/masters/pricing";
import { describeIssue, resourceInputSchema } from "@/lib/validation/resources";

/** Fichas tal como las entrega loadResourceEditor (textos opcionales en null). */
const base = { name: "Recurso", unitId: "unit_1", discipline: "ELECTRICA" as const, updatedAt: "2026-11-08T13:17:36.353Z" };
const empty = { labor: null, equipment: null, material: null, subcontract: null };

const crane: ResourceFormSource = {
  resource: { ...base, id: "r_eq", code: "EQ-0003", category: "EQUIPO_HERRAMIENTA" },
  detail: {
    ...empty,
    equipment: {
      ownership: "PROPIO", rateMode: "DIRECTA", directCost: 126.9, capacity: null, brand: null, model: null, acquisitionValue: 0, residualValuePct: 0.2,
      usefulLifeYears: 5, annualHours: 2000, interestRate: 0.12, insuranceRate: 0.03, maintenanceFactor: 0.8, fuelGalPerHour: 0, fuelPricePerGal: 0,
      lubricantFactor: 0, wearCostPerHour: 0, rentalRatePerHour: null,
    },
  },
};

const cable: ResourceFormSource = {
  resource: { ...base, id: "r_mt", code: "MT-0001", category: "MATERIAL" },
  detail: {
    ...empty,
    material: { listCost: 9.8, marginOverride: null, sku: null, brand: null, model: null, specification: null, minStock: 0, leadTimeDays: 0, suggestedSupplierId: null },
  },
};

const newLabor: ResourceFormSource = {
  resource: { ...base, id: null, code: "MO-0012", name: "", category: "MANO_DE_OBRA", updatedAt: null },
  detail: {
    ...empty,
    labor: {
      laborCategory: "OPERARIO", monthlySalary: 0, familyAllowance: 0, dailyHours: 8, weeklyHours: 48, gratificationRate: 0.166667,
      gratificationBonusRate: 0.09, ctsRate: 0.097222, vacationRate: 0.083333, essaludRate: 0.09, sctrHealthRate: 0.0123, sctrPensionRate: 0.0117,
      lifeInsuranceRate: 0, otherChargesRate: 0, monthlyFixedAllowances: 0, overtimeTier1Hours: 2, overtimeTier1Factor: 0.25, overtimeTier2Factor: 0.35,
      regime: "REGIMEN_GENERAL", eppMonthly: 0, eppSpecialMonthly: 0, covidMonthly: 0, medicalExamMonthly: 0,
    },
  },
};

const tests: ResourceFormSource = {
  resource: { ...base, id: "r_sc", code: "SC-0001", category: "SUBCONTRATO" },
  detail: { ...empty, subcontract: { scope: "Megado y protocolos de pruebas", supplierId: null, baseCost: 150, marginFactor: 1 } },
};

describe("formulario de la ficha → contrato de la acción", () => {
  it.each([
    ["equipo existente", crane],
    ["material existente", cable],
    ["subcontrato existente", tests],
  ])("%s: la ficha sin cambios pasa la validación del servidor", (_name, src) => {
    const parsed = resourceInputSchema.safeParse(buildPayload(src, initialState(src)));
    expect(parsed.success ? "ok" : describeIssue(parsed.error.issues[0]!)).toBe("ok");
  });

  it("los textos vacíos vuelven como null y se conserva la versión", () => {
    const parsed = resourceInputSchema.parse(buildPayload(cable, initialState(cable)));
    expect(parsed).toMatchObject({ id: "r_mt", expectedUpdatedAt: base.updatedAt, priceSource: "LISTA", priceReference: null });
    if (parsed.category === "MATERIAL") expect(parsed.material).toMatchObject({ sku: null, brand: null, specification: null });
  });

  it("alta de MO: pide nombre; con nombre y sueldo pasa y el precio es el costo hh", () => {
    const s = initialState(newLabor);
    const missing = resourceInputSchema.safeParse(buildPayload(newLabor, s));
    expect(missing.success).toBe(false);
    if (!missing.success) expect(describeIssue(missing.error.issues[0]!)).toBe("Ingrese el nombre.");

    // Mismo sueldo y tasas que MO-0001 del seed (S/ 3,000 → S/ 21.3998 por hh)
    const filled = { ...s, name: "Operario mecánico", labor: { ...s.labor!, monthlySalary: 3000 } };
    const parsed = resourceInputSchema.safeParse(buildPayload(newLabor, filled));
    expect(parsed.success).toBe(true);
    const p = priceResource(pricingInput("MANO_DE_OBRA", filled), []);
    expect(p.baseCost).toBeCloseTo(21.3998, 4);
  });

  it("el origen del precio no marca la ficha como modificada", () => {
    const s = initialState(crane);
    expect(fingerprint({ ...s, priceSource: "ORDEN_COMPRA", priceReference: "OC-1" })).toBe(fingerprint(s));
    expect(fingerprint({ ...s, name: "Otra" })).not.toBe(fingerprint(s));
  });

  it("equipo: pasar a tarifa calculada con los datos del seed mantiene S/ 126.90", () => {
    const s = initialState(crane);
    const calc = {
      ...s,
      equipment: { ...s.equipment!, rateMode: "CALCULADA" as const, acquisitionValue: 380000, fuelGalPerHour: 3, fuelPricePerGal: 16, lubricantFactor: 0.1 },
    };
    expect(priceResource(pricingInput("EQUIPO_HERRAMIENTA", calc), []).unitPrice).toBe(126.9);
    expect(resourceInputSchema.safeParse(buildPayload(crane, calc)).success).toBe(true);
  });
});
