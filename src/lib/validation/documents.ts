import { z } from "zod";

/** Textos comerciales del FCC (se editan con la revisión en borrador). */
export const commercialTermsSchema = z.object({
  location: z.string().trim().max(200),
  /** Inicio previsto de la obra (AAAA-MM-DD); vacío → sin fecha. La fecha de término la calcula el servidor. */
  startDate: z
    .string()
    .trim()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Fecha inválida")
    .transform((s) => s || null),
  validityDays: z.coerce.number().int("Días enteros").min(1, "Mínimo 1 día").max(365, "Máximo 365 días"),
  /** Plazo de ejecución en días calendario (null → el del cronograma) */
  executionDays: z.number().int("Días enteros").min(1, "Mínimo 1 día").max(3650, "Máximo 3650 días").nullable(),
  scope: z.string().trim().max(8000),
  paymentTerms: z.string().trim().max(1000),
  deliveryTerms: z.string().trim().max(1000),
  warrantyTerms: z.string().trim().max(500),
  exclusions: z.string().trim().max(4000),
  notes: z.string().trim().max(4000),
});
export type CommercialTerms = z.infer<typeof commercialTermsSchema>;

/** Datos de la empresa que encabezan el FCC (CompanySetting "company.profile"). */
export const companyProfileSchema = z.object({
  legalName: z.string().trim().min(2, "Indique la razón social").max(120),
  ruc: z.string().trim().regex(/^(\d{11})?$/, "El RUC tiene 11 dígitos"),
  address: z.string().trim().max(200),
  phone: z.string().trim().max(60),
  email: z.union([z.literal(""), z.string().trim().email("Correo inválido").max(120)]),
  website: z.string().trim().max(120),
  area: z.string().trim().max(60),
  signatoryName: z.string().trim().max(120),
  signatoryTitle: z.string().trim().max(120),
});
export type CompanyProfile = z.infer<typeof companyProfileSchema>;

export const DEFAULT_COMPANY_PROFILE: CompanyProfile = {
  legalName: "SAT INDUSTRIALES S.A.C.",
  ruc: "20539249640",
  address: "",
  phone: "",
  email: "",
  website: "",
  area: "Área de Ingeniería",
  signatoryName: "",
  signatoryTitle: "",
};

export const COMPANY_PROFILE_KEY = "company.profile";