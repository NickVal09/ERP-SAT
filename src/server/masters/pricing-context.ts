import "server-only";
import { parseRemypeParams } from "@/lib/engine/labor-remype";
import { MATERIAL_MARGIN_KEY, parseMaterialMargin, REMYPE_SETTING_KEY, type PricingContext } from "@/lib/masters/pricing";
import type { Db } from "./resources.data";

/** Parámetros de precio de la empresa: margen general de materiales y parámetros REMYPE. */
export async function loadPricingContext(db: Db) {
  const rows = await db.companySetting.findMany({ where: { key: { in: [MATERIAL_MARGIN_KEY, REMYPE_SETTING_KEY] } } });
  const byKey = new Map(rows.map((r) => [r.key, r.value] as const));
  const materialMargin = parseMaterialMargin(byKey.get(MATERIAL_MARGIN_KEY));
  const remype = parseRemypeParams(byKey.get(REMYPE_SETTING_KEY));
  const context: PricingContext = { materialFactor: materialMargin.mode === "FACTOR_UNICO" ? materialMargin.factor : null, remype };
  return { materialMargin, remype, context };
}
