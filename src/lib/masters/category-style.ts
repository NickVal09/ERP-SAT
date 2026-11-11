import type { ResourceCategory } from "@/lib/engine/types";

/** Color de cada categoría (mismos tokens que el editor de presupuesto). */
export const CATEGORY_DOT: Record<ResourceCategory, string> = {
  MANO_DE_OBRA: "bg-labor",
  MATERIAL: "bg-material",
  EQUIPO_HERRAMIENTA: "bg-equipment",
  SUBCONTRATO: "bg-subcontract",
};

export const CATEGORY_SLUG: Record<ResourceCategory, string> = {
  MANO_DE_OBRA: "mano-de-obra",
  MATERIAL: "materiales",
  EQUIPO_HERRAMIENTA: "equipos",
  SUBCONTRATO: "subcontratos",
};

export function categoryFromSlug(slug: string | undefined | null): ResourceCategory | null {
  const hit = Object.entries(CATEGORY_SLUG).find(([, s]) => s === slug);
  return hit ? (hit[0] as ResourceCategory) : null;
}
