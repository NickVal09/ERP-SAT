import { z } from "zod";
import { MAX_MARGIN_FACTOR } from "@/lib/masters/pricing";

/**
 * Contratos de las acciones de Maestros. Los porcentajes viajan como fracción
 * (0.09 = 9 %); la pantalla los muestra en %.
 */
const money = (max = 1e9) => z.number({ invalid_type_error: "Ingrese un importe." }).finite().min(0, "No puede ser negativo.").max(max);
const rate = (max = 1) => z.number({ invalid_type_error: "Ingrese un porcentaje." }).finite().min(0, "No puede ser negativo.").max(max, "Porcentaje fuera de rango.");
const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => text(max).transform((s) => (s === "" ? null : s));

export const PRICE_SOURCES = ["LISTA", "COTIZACION_PROVEEDOR", "ORDEN_COMPRA", "MANUAL"] as const;

const common = {
  id: z.string().min(1).nullable(),
  /** Solo al crear; luego es inmutable (lo citan APU, SolPed y FCC) */
  code: text(20).toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]*$/, "Use letras, números y guiones (ej.: MT-0004)."),
  name: text(200).min(2, "Ingrese el nombre."),
  unitId: z.string().min(1, "Elija la unidad."),
  discipline: z.enum(["CIVIL", "MECANICA", "ELECTRICA", "INSTRUMENTACION", "GENERAL"]),
  /** Concurrencia optimista al editar */
  expectedUpdatedAt: z.string().nullable(),
  priceSource: z.enum(PRICE_SOURCES),
  priceReference: optionalText(120),
};

export const laborDetailSchema = z.object({
  laborCategory: z.enum(["OPERARIO", "OFICIAL", "AYUDANTE", "TECNICO", "SUPERVISOR", "INGENIERO", "ADMINISTRATIVO"]),
  monthlySalary: money(1e6),
  familyAllowance: money(1e5),
  dailyHours: z.number().finite().min(1, "La jornada debe ser de 1 a 24 h.").max(24, "La jornada debe ser de 1 a 24 h."),
  weeklyHours: z.number().finite().min(1, "Las horas semanales deben ser de 1 a 84.").max(84, "Las horas semanales deben ser de 1 a 84."),
  gratificationRate: rate(),
  gratificationBonusRate: rate(),
  ctsRate: rate(),
  vacationRate: rate(),
  essaludRate: rate(),
  sctrHealthRate: rate(),
  sctrPensionRate: rate(),
  lifeInsuranceRate: rate(),
  otherChargesRate: rate(),
  monthlyFixedAllowances: money(1e6),
  overtimeTier1Hours: z.number().finite().min(0).max(12),
  overtimeTier1Factor: rate(2),
  overtimeTier2Factor: rate(2),
  /** REGIMEN_GENERAL (cargas por tasa) o MYPE = pequeña empresa REMYPE (hoja Personal de APU.xlsx) */
  regime: z.enum(["REGIMEN_GENERAL", "MYPE"]).default("REGIMEN_GENERAL"),
  eppMonthly: money(1e5).default(0),
  eppSpecialMonthly: money(1e5).default(0),
  covidMonthly: money(1e5).default(0),
  medicalExamMonthly: money(1e5).default(0),
});

export const equipmentDetailSchema = z.object({
  ownership: z.enum(["PROPIO", "ALQUILADO", "HERRAMIENTA_MENOR"]),
  rateMode: z.enum(["CALCULADA", "DIRECTA"]),
  directCost: money(1e7),
  capacity: optionalText(60),
  brand: optionalText(60),
  model: optionalText(60),
  acquisitionValue: money(),
  residualValuePct: rate(),
  usefulLifeYears: z.number().finite().gt(0, "La vida útil debe ser mayor a 0.").max(50),
  annualHours: z.number().finite().gt(0, "Las horas por año deben ser mayores a 0.").max(8784),
  interestRate: rate(),
  insuranceRate: rate(),
  maintenanceFactor: rate(5),
  fuelGalPerHour: z.number().finite().min(0).max(1000),
  fuelPricePerGal: money(1e4),
  lubricantFactor: rate(),
  wearCostPerHour: money(1e6),
  rentalRatePerHour: money(1e7).nullable(),
});

export const materialDetailSchema = z.object({
  listCost: money(),
  marginOverride: z.number().finite().min(1, "El factor propio debe estar entre 1 y 5.").max(MAX_MARGIN_FACTOR, "El factor propio debe estar entre 1 y 5.").nullable(),
  sku: optionalText(60),
  brand: optionalText(60),
  model: optionalText(60),
  specification: optionalText(500),
  minStock: z.number().finite().min(0).max(1e9),
  leadTimeDays: z.number().int("Días enteros.").min(0).max(365),
  suggestedSupplierId: z.string().min(1).nullable(),
});

export const subcontractDetailSchema = z.object({
  scope: text(2000).min(3, "Describa el alcance del subcontrato."),
  supplierId: z.string().min(1).nullable(),
  baseCost: money(),
  marginFactor: z.number().finite().min(1, "El factor debe estar entre 1 y 5.").max(MAX_MARGIN_FACTOR, "El factor debe estar entre 1 y 5."),
});

export const resourceInputSchema = z.discriminatedUnion("category", [
  z.object({ ...common, category: z.literal("MANO_DE_OBRA"), labor: laborDetailSchema }),
  z.object({ ...common, category: z.literal("MATERIAL"), material: materialDetailSchema }),
  z.object({ ...common, category: z.literal("EQUIPO_HERRAMIENTA"), equipment: equipmentDetailSchema }),
  z.object({ ...common, category: z.literal("SUBCONTRATO"), subcontract: subcontractDetailSchema }),
]);

export type ResourceInput = z.infer<typeof resourceInputSchema>;
export type ResourceFormInput = z.input<typeof resourceInputSchema>;
export type LaborDetail = z.infer<typeof laborDetailSchema>;
export type EquipmentDetail = z.infer<typeof equipmentDetailSchema>;
export type MaterialDetail = z.infer<typeof materialDetailSchema>;
export type SubcontractDetail = z.infer<typeof subcontractDetailSchema>;

export const marginTiersInputSchema = z.object({
  category: z.enum(["MANO_DE_OBRA", "MATERIAL", "EQUIPO_HERRAMIENTA", "SUBCONTRATO"]),
  tiers: z
    .array(
      z.object({
        minCost: z.number().finite().min(0),
        maxCost: z.number().finite().nullable(),
        factor: z.number().finite(),
      }),
    )
    .max(20, "Use como máximo 20 tramos."),
});

/** Margen de materiales (Materiales!B7 de APU.xlsx). */
export const materialMarginInputSchema = z.object({
  mode: z.enum(["FACTOR_UNICO", "TRAMOS"]),
  factor: z.number().finite().min(1, "El factor de materiales no puede ser menor a 1.").max(5, "El factor de materiales no puede pasar de 5."),
});

/** Parámetros REMYPE de la planilla (hoja Personal de APU.xlsx). */
export const remypeParamsInputSchema = z.object({
  rmv: z.number().finite().positive("Ingrese la RMV.").max(100_000),
  familyAllowancePct: z.number().finite().min(0).max(1),
  ctsFactor: z.number().finite().min(0).max(2),
  gratificationFactor: z.number().finite().min(0).max(2),
  holidayDaysPerYear: z.number().finite().min(0).max(60),
  vacationDaysPerYear: z.number().finite().min(0).max(60),
  ordinaryHours: z.number().finite().min(1).max(24),
});

/** Nombre de cada campo, para que el error diga dónde está el problema. */
const FIELD_LABEL: Record<string, string> = {
  code: "Código", name: "Nombre", unitId: "Unidad", discipline: "Especialidad", priceReference: "Referencia del precio",
  laborCategory: "Categoría", monthlySalary: "Sueldo básico", familyAllowance: "Asignación familiar", dailyHours: "Jornada diaria",
  weeklyHours: "Horas semanales", gratificationRate: "Gratificación", gratificationBonusRate: "Bonificación extraordinaria", ctsRate: "CTS",
  vacationRate: "Vacaciones", essaludRate: "EsSalud", sctrHealthRate: "SCTR salud", sctrPensionRate: "SCTR pensión", lifeInsuranceRate: "Vida Ley",
  otherChargesRate: "Otros aportes", monthlyFixedAllowances: "Asignaciones fijas", overtimeTier1Hours: "Horas extra del primer tramo",
  overtimeTier1Factor: "Sobretasa del primer tramo", overtimeTier2Factor: "Sobretasa del segundo tramo",
  regime: "Régimen laboral", eppMonthly: "EPP", eppSpecialMonthly: "EPP especial", covidMonthly: "COVID", medicalExamMonthly: "Exámenes médicos (EMO)",
  ownership: "Tipo de equipo", rateMode: "Modo de tarifa", directCost: "Costo horario", capacity: "Capacidad", brand: "Marca", model: "Modelo",
  acquisitionValue: "Valor de adquisición", residualValuePct: "Valor residual", usefulLifeYears: "Vida útil", annualHours: "Horas por año",
  interestRate: "Tasa de interés", insuranceRate: "Seguros e impuestos", maintenanceFactor: "Mantenimiento", fuelGalPerHour: "Consumo de combustible",
  fuelPricePerGal: "Precio del combustible", lubricantFactor: "Lubricantes", wearCostPerHour: "Desgaste", rentalRatePerHour: "Tarifa de alquiler",
  listCost: "Precio de lista", marginOverride: "Factor propio", sku: "N° de parte", specification: "Especificación", minStock: "Stock mínimo",
  leadTimeDays: "Plazo de entrega", suggestedSupplierId: "Proveedor sugerido", scope: "Alcance", supplierId: "Proveedor",
  baseCost: "Costo del subcontrato", marginFactor: "Factor", minCost: "Inicio del tramo", maxCost: "Tope del tramo", factor: "Factor",
  // Clientes y proveedores
  ruc: "RUC", businessName: "Razón social", tradeName: "Nombre comercial", address: "Dirección", sector: "Sector", position: "Cargo",
  email: "Correo", phone: "Teléfono", contactName: "Contacto", paymentTerms: "Condición de pago", rating: "Calificación",
};

/** Mensaje en español con el campo afectado ("Vida útil: La vida útil debe ser mayor a 0."). */
export function describeIssue(issue: z.ZodIssue): string {
  const key = [...issue.path].reverse().find((p): p is string => typeof p === "string");
  const label = key ? FIELD_LABEL[key] : undefined;
  let msg = issue.message;
  // Mensajes por defecto de zod (en inglés) → español
  if (/^(Number|String|Expected|Invalid|Required|Array)/.test(msg)) {
    if (issue.code === "too_big") msg = issue.type === "string" ? `Máximo ${issue.maximum} caracteres.` : `El máximo es ${issue.maximum}.`;
    else if (issue.code === "too_small") msg = issue.type === "string" ? `Mínimo ${issue.minimum} caracteres.` : `El mínimo es ${issue.minimum}.`;
    else msg = "Valor no válido.";
  }
  return label && !msg.toLowerCase().includes(label.toLowerCase()) ? `${label}: ${msg}` : msg;
}
