import { z } from "zod";
import { TDR_TOPICS, type TdrAnalysis } from "@/lib/quotes/tdr-parser";

/**
 * Validación del análisis del TDR (revisado por el usuario) y de la visita
 * técnica en campo. Compartida por el formulario (cliente) y las Server Actions.
 */

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));

export const tdrItemSchema = z.object({
  code: nullableText(20),
  description: z.string().trim().min(2, "Cada partida necesita su descripción.").max(500, "Descripción de partida demasiado larga (máx. 500)."),
  unit: nullableText(20),
  quantity: z.number().finite().min(0, "El metrado no puede ser negativo.").max(1e9).nullable(),
});

export const tdrTermSchema = z.object({
  days: z.number().int("El plazo va en días enteros.").min(1, "El plazo debe ser de al menos 1 día.").max(3650).nullable(),
  dayType: z.enum(["CALENDARIO", "HABILES"]).nullable(),
  text: z.string().trim().max(500),
});

export const tdrConditionSchema = z.object({
  topic: z.enum(TDR_TOPICS),
  text: z.string().trim().min(2, "Escriba la condición o quítela.").max(1000, "Condición demasiado larga (máx. 1000)."),
});

export const tdrAnalysisSchema = z.object({
  items: z.array(tdrItemSchema).max(500, "Máximo 500 partidas por TDR."),
  term: tdrTermSchema.nullable(),
  conditions: z.array(tdrConditionSchema).max(100, "Máximo 100 condiciones por TDR."),
});
export type TdrAnalysisInput = z.input<typeof tdrAnalysisSchema>;

/** Lo guardado en QuoteTdrDocument.analysis: la propuesta y, si se revisó, quién y cuándo. */
export interface StoredTdrAnalysis extends TdrAnalysis {
  reviewedAt: string | null;
  reviewedBy: string | null;
}

/** Lee el JSON de la BD con tolerancia (datos de versiones anteriores o incompletos). */
export function readTdrAnalysis(json: unknown): StoredTdrAnalysis | null {
  if (!json || typeof json !== "object") return null;
  const parsed = tdrAnalysisSchema.safeParse(json);
  const o = json as { reviewedAt?: unknown; reviewedBy?: unknown };
  const meta = {
    reviewedAt: typeof o.reviewedAt === "string" ? o.reviewedAt : null,
    reviewedBy: typeof o.reviewedBy === "string" ? o.reviewedBy : null,
  };
  if (parsed.success) return { ...parsed.data, ...meta };
  // Rescata lo que se pueda (cada parte por separado)
  const src = json as { items?: unknown; term?: unknown; conditions?: unknown };
  const items = Array.isArray(src.items) ? src.items.flatMap((i) => (tdrItemSchema.safeParse(i).success ? [tdrItemSchema.parse(i)] : [])) : [];
  const term = tdrTermSchema.safeParse(src.term);
  const conditions = Array.isArray(src.conditions) ? src.conditions.flatMap((c) => (tdrConditionSchema.safeParse(c).success ? [tdrConditionSchema.parse(c)] : [])) : [];
  return { items, term: term.success ? term.data : null, conditions, ...meta };
}

// -----------------------------------------------------------------------------
//  Visita técnica en campo
// -----------------------------------------------------------------------------

export const MAX_VISIT_PHOTOS = 6;
export const MIN_CAPTION = 5;

export const fieldVisitPhotoSchema = z
  .object({
    /** Foto ya guardada */
    id: z.string().min(1).max(64).optional(),
    /** Foto nueva: nombre del archivo en el FormData (foto1…foto6) */
    upload: z
      .string()
      .regex(/^foto[1-6]$/)
      .optional(),
    caption: z.string().trim().min(MIN_CAPTION, `Cada foto necesita su descripción (mín. ${MIN_CAPTION} caracteres).`).max(500),
  })
  .refine((p) => Boolean(p.id) !== Boolean(p.upload), "Foto inválida.");

export const fieldVisitSchema = z.object({
  id: z.string().min(1).max(64).nullable().optional(),
  quoteId: z.string().min(1),
  visitDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Indique la fecha de la inspección."),
  attendees: z
    .array(z.string().trim().min(2).max(120))
    .min(1, "Indique quién asistió por SAT.")
    .max(20, "Máximo 20 asistentes."),
  clientContact: nullableText(120),
  clientContactRole: nullableText(120),
  accessibility: nullableText(2000),
  interferences: nullableText(2000),
  needsScaffold: z.boolean(),
  needsManlift: z.boolean(),
  needsLoto: z.boolean(),
  needsPetar: z.boolean(),
  otherRequirements: nullableText(2000),
  notes: nullableText(4000),
  photos: z.array(fieldVisitPhotoSchema).max(MAX_VISIT_PHOTOS, `Máximo ${MAX_VISIT_PHOTOS} fotos por visita.`),
});
export type FieldVisitInput = z.input<typeof fieldVisitSchema>;
export type FieldVisitData = z.output<typeof fieldVisitSchema>;
