import { z } from "zod";
import { normalizeRuc } from "@/lib/masters/ruc";

/**
 * Contrato del formulario «Nueva cotización». El servidor valida con este
 * esquema, renumera los ítems (lib/quotes/new-quote.ts) y recalcula los totales
 * con el motor: los montos que muestra el formulario nunca se guardan.
 */

const num = z.number({ invalid_type_error: "Ingrese un número." }).finite();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .transform((s) => (s === "" ? null : s));

/** SAT-26-PE-0001 u otro código interno (mayúsculas, dígitos y guiones). */
export const QUOTE_CODE_RE = /^[A-Z0-9][A-Z0-9-]{2,29}$/;

export const draftRowSchema = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(["TITULO", "SUBTITULO", "PARTIDA"]),
  description: z.string().trim().min(1, "Ingrese la descripción.").max(500, "Máximo 500 caracteres."),
  unit: z.string().trim().max(10).nullable(),
  quantity: num.nonnegative("La cantidad no puede ser negativa.").max(1e9),
  unitPrice: num.nonnegative("El precio unitario no puede ser negativo.").max(1e12),
});

export const newQuoteSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(QUOTE_CODE_RE, "Use mayúsculas, dígitos y guiones (ej. SAT-26-PE-0001)."),
    title: z.string().trim().min(3, "Ingrese el nombre del proyecto.").max(300, "Máximo 300 caracteres."),
    client: z.discriminatedUnion("mode", [
      z.object({ mode: z.literal("existing"), id: z.string().min(1, "Seleccione el cliente.") }),
      z.object({
        mode: z.literal("new"),
        ruc: z
          .string()
          .transform(normalizeRuc)
          .refine((s) => /^\d{11}$/.test(s), "El RUC tiene 11 dígitos."),
        businessName: z.string().trim().min(2, "Ingrese la razón social.").max(200, "Máximo 200 caracteres."),
      }),
    ]),
    contactId: z.string().min(1).nullable(),
    location: optionalText(200),
    discipline: z.enum(["CIVIL", "MECANICA", "ELECTRICA", "INSTRUMENTACION", "GENERAL"]),
    quoteDate: isoDate,
    validityDays: z.number().int("Días enteros.").min(1, "Mínimo 1 día.").max(365, "Máximo 365 días."),
    currency: z.enum(["PEN", "USD"]),
    /** Soles por dólar (referencial); solo con USD */
    exchangeRate: num.positive("El tipo de cambio debe ser mayor a 0.").max(100).nullable(),
    executionDays: z.number().int("Días enteros.").min(1, "Mínimo 1 día.").max(3650, "Máximo 3650 días.").nullable(),
    startDate: isoDate.nullable(),
    ownerId: z.string().min(1).nullable(),
    applyIgv: z.boolean(),
    igvRate: num.min(0, "El IGV no puede ser negativo.").max(1, "El IGV es una fracción (0.18 = 18 %)."),
    items: z.array(draftRowSchema).min(1, "Agregue al menos una partida.").max(2000, "Máximo 2000 ítems."),
    scope: optionalText(8000),
    paymentTerms: optionalText(1000),
    exclusions: optionalText(4000),
    notes: optionalText(4000),
  })
  .superRefine((q, ctx) => {
    const ids = new Set<string>();
    q.items.forEach((r, i) => {
      if (ids.has(r.id)) ctx.addIssue({ code: "custom", path: ["items", i, "id"], message: "Ítem duplicado." });
      ids.add(r.id);
      if (r.kind === "PARTIDA" && !r.unit) ctx.addIssue({ code: "custom", path: ["items", i, "unit"], message: `Ítem ${i + 1}: elija la unidad.` });
    });
    if (!q.items.some((r) => r.kind === "PARTIDA")) {
      ctx.addIssue({ code: "custom", path: ["items"], message: "Agregue al menos una partida (los títulos solo agrupan)." });
    }
    if (q.client.mode === "new" && q.contactId) {
      ctx.addIssue({ code: "custom", path: ["contactId"], message: "Un cliente nuevo aún no tiene contactos." });
    }
    if (q.currency === "PEN" && q.exchangeRate != null) {
      ctx.addIssue({ code: "custom", path: ["exchangeRate"], message: "El tipo de cambio solo aplica a cotizaciones en dólares." });
    }
    if (q.currency === "USD" && q.exchangeRate == null) {
      ctx.addIssue({ code: "custom", path: ["exchangeRate"], message: "Ingrese el tipo de cambio: los costos se guardan en soles y la oferta se convierte a dólares." });
    }
    if (q.startDate && !q.executionDays) {
      ctx.addIssue({ code: "custom", path: ["executionDays"], message: "Indique el plazo para calcular la fecha de término." });
    }
  });

export type NewQuoteInput = z.input<typeof newQuoteSchema>;
export type NewQuoteData = z.output<typeof newQuoteSchema>;

/** Nombre de cada campo para los mensajes de error. */
export const NEW_QUOTE_FIELD: Record<string, string> = {
  code: "Código",
  title: "Proyecto",
  client: "Cliente",
  id: "Cliente",
  ruc: "RUC",
  businessName: "Razón social",
  contactId: "Contacto",
  location: "Lugar de ejecución",
  discipline: "Disciplina",
  quoteDate: "Fecha de emisión",
  validityDays: "Validez",
  currency: "Moneda",
  exchangeRate: "Tipo de cambio",
  executionDays: "Plazo de ejecución",
  startDate: "Fecha de inicio",
  ownerId: "Responsable",
  igvRate: "IGV",
  items: "Ítems",
  scope: "Alcance",
  paymentTerms: "Condiciones de pago",
  exclusions: "Exclusiones",
  notes: "Notas",
};

/** Mensaje en español con el campo afectado ("Proyecto: Ingrese el nombre del proyecto."). */
export function describeNewQuoteIssue(issue: z.ZodIssue): string {
  const itemIndex = issue.path[0] === "items" && typeof issue.path[1] === "number" ? issue.path[1] : null;
  const key = [...issue.path].reverse().find((p): p is string => typeof p === "string");
  const label = itemIndex != null ? `Ítem ${itemIndex + 1}` : key ? NEW_QUOTE_FIELD[key] : undefined;
  let msg = issue.message;
  if (/^(Number|String|Expected|Invalid|Required|Array)/.test(msg)) {
    if (issue.code === "too_big") msg = issue.type === "string" ? `Máximo ${issue.maximum} caracteres.` : `El máximo es ${issue.maximum}.`;
    else if (issue.code === "too_small") msg = issue.type === "string" ? `Mínimo ${issue.minimum} caracteres.` : `El mínimo es ${issue.minimum}.`;
    else msg = "Valor no válido.";
  }
  return label && !msg.toLowerCase().startsWith(label.toLowerCase()) ? `${label}: ${msg}` : msg;
}
