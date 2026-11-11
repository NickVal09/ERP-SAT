/**
 * Estado del formulario de la ficha de recurso y su conversión al contrato de
 * la acción (`resourceInputSchema`). Puro: lo usa la ficha y lo prueban los tests.
 */
import type { ResourceCategory } from "@/lib/engine/types";
import type { PricingInput } from "@/lib/masters/pricing";
import type { ResourceFormInput } from "@/lib/validation/resources";
import type { ResourceEditorData } from "@/server/masters/resources.queries";

type FormOf<C extends ResourceCategory> = Extract<ResourceFormInput, { category: C }>;
export type LaborForm = FormOf<"MANO_DE_OBRA">["labor"];
export type EquipmentForm = FormOf<"EQUIPO_HERRAMIENTA">["equipment"];
export type MaterialForm = FormOf<"MATERIAL">["material"];
export type SubcontractForm = FormOf<"SUBCONTRATO">["subcontract"];
export type Discipline = ResourceFormInput["discipline"];
export type PriceSource = ResourceFormInput["priceSource"];

/** Lo mínimo de la ficha que necesita el formulario (subconjunto de ResourceEditorData). */
export type ResourceFormSource = {
  resource: Pick<ResourceEditorData["resource"], "id" | "code" | "name" | "category" | "unitId" | "discipline" | "updatedAt">;
  detail: ResourceEditorData["detail"];
};

export interface FormState {
  code: string;
  name: string;
  unitId: string;
  discipline: Discipline;
  labor: LaborForm | null;
  equipment: EquipmentForm | null;
  material: MaterialForm | null;
  subcontract: SubcontractForm | null;
  priceSource: PriceSource;
  priceReference: string;
}

export const DEFAULT_SOURCE: Record<ResourceCategory, PriceSource> = {
  MANO_DE_OBRA: "MANUAL",
  MATERIAL: "LISTA",
  EQUIPO_HERRAMIENTA: "MANUAL",
  SUBCONTRATO: "COTIZACION_PROVEEDOR",
};

/** Los textos opcionales llegan como null del servidor y se editan como "". */
export function initialState({ resource: r, detail: dt }: ResourceFormSource): FormState {
  return {
    code: r.code,
    name: r.name,
    unitId: r.unitId,
    discipline: r.discipline,
    labor: dt.labor,
    equipment: dt.equipment && { ...dt.equipment, capacity: dt.equipment.capacity ?? "", brand: dt.equipment.brand ?? "", model: dt.equipment.model ?? "" },
    material: dt.material && {
      ...dt.material,
      sku: dt.material.sku ?? "",
      brand: dt.material.brand ?? "",
      model: dt.material.model ?? "",
      specification: dt.material.specification ?? "",
    },
    subcontract: dt.subcontract,
    priceSource: DEFAULT_SOURCE[r.category],
    priceReference: "",
  };
}

export function buildPayload({ resource: r }: ResourceFormSource, s: FormState): ResourceFormInput {
  const common = {
    id: r.id,
    code: s.code,
    name: s.name,
    unitId: s.unitId,
    discipline: s.discipline,
    expectedUpdatedAt: r.updatedAt,
    priceSource: s.priceSource,
    priceReference: s.priceReference,
  };
  switch (r.category) {
    case "MANO_DE_OBRA":
      return { ...common, category: "MANO_DE_OBRA", labor: s.labor! };
    case "EQUIPO_HERRAMIENTA":
      return { ...common, category: "EQUIPO_HERRAMIENTA", equipment: s.equipment! };
    case "MATERIAL":
      return { ...common, category: "MATERIAL", material: s.material! };
    case "SUBCONTRATO":
      return { ...common, category: "SUBCONTRATO", subcontract: s.subcontract! };
  }
}

export function pricingInput(category: ResourceCategory, s: FormState): PricingInput {
  switch (category) {
    case "MANO_DE_OBRA":
      return { category, labor: s.labor! };
    case "EQUIPO_HERRAMIENTA":
      return { category, rateMode: s.equipment!.rateMode, equipment: s.equipment!, directCost: s.equipment!.directCost };
    case "MATERIAL":
      return { category, listCost: s.material!.listCost, marginOverride: s.material!.marginOverride };
    case "SUBCONTRATO":
      return { category, baseCost: s.subcontract!.baseCost, marginFactor: s.subcontract!.marginFactor };
  }
}

/** Lo que cambia el recurso (sin el origen del precio, que solo acompaña al cambio). */
export const fingerprint = (s: FormState) => JSON.stringify({ ...s, priceSource: null, priceReference: null });
