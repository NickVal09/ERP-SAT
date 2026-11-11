/**
 * Contrato de guardado del presupuesto (compartido cliente ↔ Server Action).
 * El servidor valida con este esquema y RECALCULA todo con el motor: los
 * totales del cliente nunca se persisten.
 */
import { z } from "zod";
import { RESOURCE_CATEGORIES } from "@/lib/engine/types";
import { DAILY_HOURS_MAX, DAILY_HOURS_MESSAGE, DAILY_HOURS_MIN } from "@/lib/engine/apu";

const num = z.number().finite();
const fraction = num.min(0).max(1);
const category = z.enum(RESOURCE_CATEGORIES);

export const apuLineSchema = z.object({
  id: z.string().min(1),
  resourceId: z.string().min(1),
  category,
  quantityMode: z.enum(["CUADRILLA", "CANTIDAD_FIJA", "PORCENTAJE"]),
  crew: num.nonnegative().nullable(),
  quantity: num.nonnegative().nullable(),
  wastePct: fraction,
  percent: fraction.nullable(),
  percentBase: category.nullable().optional(),
  unitPrice: num.nonnegative(),
});

export const wbsNodeSchema = z.object({
  id: z.string().min(1),
  parentId: z.string().min(1).nullable(),
  code: z.string().regex(/^\d{2}(\.\d{2})*$/, "Formato de código WBS inválido (ej. 01.02.03)"),
  itemType: z.enum(["TITULO", "PARTIDA"]),
  description: z.string().trim().min(1).max(500),
  unit: z.string().trim().max(10).nullable(),
  quantity: num.nonnegative(),
  sortOrder: z.number().int(),
  apu: z
    .object({
      dailyOutput: num.nonnegative(),
      /** Rendimiento de equipos (E.Q.); null → el de M.O. */
      equipmentDailyOutput: num.nonnegative().nullable().optional(),
      /** Jornada propia de la partida (h/día); null → la de la cotización */
      dailyHours: num.min(DAILY_HOURS_MIN, DAILY_HOURS_MESSAGE).max(DAILY_HOURS_MAX, DAILY_HOURS_MESSAGE).nullable(),
      templateId: z.string().nullable().optional(),
      lines: z.array(apuLineSchema).max(300),
    })
    .nullable(),
  /** Precio unitario directo (partida sin APU). Excluyente con `apu`. */
  directUnitPrice: num.nonnegative().max(1e12).nullable(),
});

export const overheadItemSchema = z.object({
  id: z.string().min(1),
  description: z.string().trim().min(1).max(300),
  nature: z.enum(["FIJO", "VARIABLE"]),
  basis: z.enum(["DIAS_HABILES", "MESES", "GLOBAL", "DIAS_PLAZO"]),
  quantity: num.nonnegative(),
  participation: num.min(0).max(1),
  duration: num.nonnegative().nullable(),
  unitCost: num.nonnegative(),
  isSupervision: z.boolean(),
  group: z
    .enum(["PERSONAL_TECNICO", "PERSONAL_ADMINISTRATIVO", "SSOMA", "EQUIPOS_Y_MOVILIDAD", "OFICINA_Y_CAMPAMENTO", "SEGUROS_Y_FIANZAS", "FINANCIEROS", "OTROS"])
    .optional(),
  /** Personal de GG enlazado a un recurso de mano de obra (costo diario × plazo; HH al requerimiento) */
  resourceId: z.string().min(1).nullable().optional(),
});

export const markupSchema = z.object({
  ggMode: z.enum(["PORCENTAJE", "DESAGREGADO"]),
  ggPercent: fraction,
  utilityPct: fraction,
  discountPct: fraction,
  igvRate: fraction,
  applyIgv: z.boolean(),
  /** % GG exigido por el cliente (método SAT_APU); null = GG real */
  ggRequiredPct: fraction.nullable().optional(),
});

export const saveBudgetSchema = z
  .object({
    quoteId: z.string().min(1),
    /** Control de concurrencia optimista: updatedAt de la cotización al cargar el editor */
    expectedUpdatedAt: z.string().datetime(),
    wbs: z.array(wbsNodeSchema).max(5000),
    overhead: z.array(overheadItemSchema).max(300),
    markup: markupSchema,
    supervisionAllocation: z.enum(["GASTOS_GENERALES", "PRORRATEO_PARTIDAS"]),
    /** Parámetros de cálculo de la cabecera (método, plazo y TC); se omiten al crear desde el formulario */
    params: z
      .object({
        calcMethod: z.enum(["S10", "SAT_APU"]),
        executionDays: z.number().int().min(1).max(3650).nullable(),
        exchangeRate: z.number().finite().positive().max(100).nullable(),
      })
      .optional(),
  })
  .superRefine((data, ctx) => {
    const ids = new Set<string>();
    const codes = new Set<string>();
    for (const n of data.wbs) {
      if (ids.has(n.id)) ctx.addIssue({ code: "custom", message: `ID duplicado: ${n.id}` });
      if (codes.has(n.code)) ctx.addIssue({ code: "custom", message: `Código WBS duplicado: ${n.code}` });
      ids.add(n.id);
      codes.add(n.code);
    }
    const byId = new Map(data.wbs.map((n) => [n.id, n] as const));
    for (const n of data.wbs) {
      const parent = n.parentId ? byId.get(n.parentId) : null;
      if (n.parentId && !parent) ctx.addIssue({ code: "custom", message: `Ítem ${n.code}: padre inexistente` });
      if (parent?.itemType === "PARTIDA") ctx.addIssue({ code: "custom", message: `Ítem ${n.code}: una partida no puede tener sub-ítems` });
      if (n.itemType === "PARTIDA" && !n.apu && n.directUnitPrice == null) {
        ctx.addIssue({ code: "custom", message: `Partida ${n.code} sin APU ni precio unitario` });
      }
      if (n.itemType === "PARTIDA" && n.apu && n.directUnitPrice != null) {
        ctx.addIssue({ code: "custom", message: `Partida ${n.code}: use APU o precio unitario directo, no ambos` });
      }
      if (n.itemType === "TITULO" && (n.apu || n.directUnitPrice != null)) {
        ctx.addIssue({ code: "custom", message: `Título ${n.code} no admite APU ni precio unitario` });
      }
    }
  });

export type SaveBudgetInput = z.infer<typeof saveBudgetSchema>;

export type SaveBudgetResult =
  | { ok: true; updatedAt: string; directCost: number; total: number; warnings: string[] }
  | { ok: false; error: string; issues?: string[] };

/** Mensaje de validación con la partida a la que se refiere («Partida 06: …»). */
export function issueText(issue: { path: PropertyKey[]; message: string }, raw: unknown): string {
  const [root, index] = issue.path;
  if (root !== "wbs" || typeof index !== "number") return issue.message;
  const node = (raw as { wbs?: unknown[] } | null)?.wbs?.[index] as { code?: unknown } | undefined;
  return typeof node?.code === "string" ? `Partida ${node.code}: ${issue.message}` : issue.message;
}
