import { describe, expect, it } from "vitest";
import { equipmentHourlyRate, laborCost } from "@/lib/engine/apu-engine";
import { matchTier, priceResource, validateTiers, type TierInput } from "@/lib/masters/pricing";
import { describeIssue, resourceInputSchema } from "@/lib/validation/resources";

const MATERIAL_TIERS: TierInput[] = [
  { minCost: 0, maxCost: 100, factor: 1.3 },
  { minCost: 100, maxCost: 1000, factor: 1.2 },
  { minCost: 1000, maxCost: null, factor: 1.12 },
];

describe("matchTier", () => {
  it("usa min inclusivo y max exclusivo", () => {
    expect(matchTier(99.9999, MATERIAL_TIERS)?.factor).toBe(1.3);
    expect(matchTier(100, MATERIAL_TIERS)?.factor).toBe(1.2);
    expect(matchTier(1000, MATERIAL_TIERS)?.factor).toBe(1.12);
    expect(matchTier(1e8, MATERIAL_TIERS)?.factor).toBe(1.12);
  });
  it("no depende del orden y devuelve null sin tramos", () => {
    expect(matchTier(500, [...MATERIAL_TIERS].reverse())?.factor).toBe(1.2);
    expect(matchTier(500, [])).toBeNull();
  });
});

describe("priceResource", () => {
  it("material: precio de lista × factor del tramo (coincide con el seed)", () => {
    expect(priceResource({ category: "MATERIAL", listCost: 9.8, marginOverride: null }, MATERIAL_TIERS)).toMatchObject({
      baseCost: 9.8,
      factor: 1.3,
      factorSource: "TRAMO",
      unitPrice: 12.74,
    });
    expect(priceResource({ category: "MATERIAL", listCost: 3500, marginOverride: null }, MATERIAL_TIERS).unitPrice).toBe(3920);
  });

  it("material con factor propio ignora los tramos", () => {
    const p = priceResource({ category: "MATERIAL", listCost: 50, marginOverride: 1.05 }, MATERIAL_TIERS);
    expect(p).toMatchObject({ factor: 1.05, factorSource: "PROPIO", tier: null, unitPrice: 52.5 });
  });

  it("sin tramo aplicable el factor es 1", () => {
    expect(priceResource({ category: "MATERIAL", listCost: 50, marginOverride: null }, [])).toMatchObject({
      factor: 1,
      factorSource: "SIN_MARGEN",
      unitPrice: 50,
    });
  });

  it("mano de obra: costo hh del motor laboral", () => {
    const labor = { monthlySalary: 2600, sctrHealthRate: 0.0123, sctrPensionRate: 0.0117 };
    const p = priceResource({ category: "MANO_DE_OBRA", labor }, []);
    expect(p.baseCost).toBe(laborCost(labor).hourlyCost);
    expect(p.unitPrice).toBe(p.baseCost);
    expect(p.labor?.monthlyCost).toBeGreaterThan(2600);
  });

  it("equipo calculado (IMA) coincide con la tarifa del motor", () => {
    const equipment = { ownership: "PROPIO" as const, acquisitionValue: 380000, fuelGalPerHour: 3, fuelPricePerGal: 16, lubricantFactor: 0.1 };
    const p = priceResource({ category: "EQUIPO_HERRAMIENTA", rateMode: "CALCULADA", equipment, directCost: 999 }, []);
    expect(p.baseCost).toBe(equipmentHourlyRate(equipment).hourlyRate);
    expect(p.equipment).toBeDefined();
  });

  it("equipo con tarifa directa usa el costo ingresado (4 decimales)", () => {
    const p = priceResource(
      { category: "EQUIPO_HERRAMIENTA", rateMode: "DIRECTA", equipment: { ownership: "PROPIO", annualHours: 0 }, directCost: 6.123456 },
      [{ minCost: 0, maxCost: null, factor: 1.1 }],
    );
    // El precio unitario ya no se redondea a 4 decimales (paridad con APU.xlsx): 6.1235 × 1.1
    expect(p).toMatchObject({ baseCost: 6.1235, factor: 1.1, unitPrice: 6.73585 });
    expect(p.equipment).toBeUndefined();
  });

  it("equipo calculado con horas anuales en 0 lanza RangeError", () => {
    expect(() =>
      priceResource({ category: "EQUIPO_HERRAMIENTA", rateMode: "CALCULADA", equipment: { ownership: "PROPIO", annualHours: 0 }, directCost: 0 }, []),
    ).toThrow(RangeError);
  });

  it("subcontrato usa siempre su propio factor", () => {
    expect(priceResource({ category: "SUBCONTRATO", baseCost: 150, marginFactor: 1.1 }, MATERIAL_TIERS)).toMatchObject({
      factor: 1.1,
      factorSource: "PROPIO",
      unitPrice: 165,
    });
  });
});

describe("validateTiers", () => {
  it("acepta tramos contiguos desordenados y los devuelve ordenados", () => {
    const r = validateTiers([...MATERIAL_TIERS].reverse());
    expect(r).toEqual({ ok: true, tiers: MATERIAL_TIERS });
  });
  it("lista vacía = sin margen", () => {
    expect(validateTiers([])).toEqual({ ok: true, tiers: [] });
  });
  it.each([
    ["no empieza en 0", [{ minCost: 10, maxCost: null, factor: 1.1 }], /empezar en 0/],
    ["hueco entre tramos", [{ minCost: 0, maxCost: 100, factor: 1.3 }, { minCost: 150, maxCost: null, factor: 1.2 }], /contiguos/],
    ["último con tope", [{ minCost: 0, maxCost: 100, factor: 1.3 }], /sin tope/],
    ["tramo intermedio abierto", [{ minCost: 0, maxCost: null, factor: 1.3 }, { minCost: 100, maxCost: null, factor: 1.2 }], /ingrese el tope/],
    ["factor menor que 1", [{ minCost: 0, maxCost: null, factor: 0.9 }], /entre 1/],
    ["factor mayor que 5", [{ minCost: 0, maxCost: null, factor: 6 }], /entre 1/],
    ["tope no mayor que el inicio", [{ minCost: 0, maxCost: 0, factor: 1.1 }, { minCost: 0, maxCost: null, factor: 1 }], /mayor que el inicio/],
    ["importe incompleto", [{ minCost: 0, maxCost: 100, factor: 1.3 }, { minCost: Number.NaN, maxCost: null, factor: 1.2 }], /complete/],
  ])("rechaza: %s", (_name, tiers, message) => {
    const r = validateTiers(tiers as TierInput[]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(message);
  });
});

describe("mensajes de validación de la ficha", () => {
  const base = {
    id: null,
    code: "EQ-0009",
    name: "Grupo electrógeno",
    unitId: "u1",
    discipline: "ELECTRICA",
    expectedUpdatedAt: null,
    priceSource: "MANUAL",
    priceReference: "",
    category: "EQUIPO_HERRAMIENTA",
  };
  const equipment = {
    ownership: "PROPIO", rateMode: "CALCULADA", directCost: 0, capacity: "", brand: "", model: "", acquisitionValue: 1000, residualValuePct: 0.2,
    usefulLifeYears: 5, annualHours: 2000, interestRate: 0.12, insuranceRate: 0.03, maintenanceFactor: 0.8, fuelGalPerHour: 0, fuelPricePerGal: 0,
    lubricantFactor: 0, wearCostPerHour: 0, rentalRatePerHour: null,
  };

  it("acepta una ficha válida y convierte textos vacíos en null", () => {
    const r = resourceInputSchema.safeParse({ ...base, equipment });
    expect(r.success).toBe(true);
    if (r.success && r.data.category === "EQUIPO_HERRAMIENTA") {
      expect(r.data.equipment.brand).toBeNull();
      expect(r.data.priceReference).toBeNull();
    }
  });

  it("nombra el campo y traduce los mensajes por defecto", () => {
    const issue = (patch: object) => {
      const r = resourceInputSchema.safeParse({ ...base, equipment: { ...equipment, ...patch } });
      expect(r.success).toBe(false);
      return r.success ? "" : describeIssue(r.error.issues[0]!);
    };
    expect(issue({ interestRate: 1.5 })).toBe("Tasa de interés: Porcentaje fuera de rango.");
    expect(issue({ usefulLifeYears: 0 })).toBe("La vida útil debe ser mayor a 0.");
    expect(issue({ fuelGalPerHour: 5000 })).toBe("Consumo de combustible: El máximo es 1000.");
  });
});
