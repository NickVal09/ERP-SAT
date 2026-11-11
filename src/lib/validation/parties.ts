import { z } from "zod";
import { normalizeRuc } from "@/lib/masters/ruc";

/**
 * Contratos de clientes, contactos y proveedores. El formato del RUC se valida
 * aquí; el dígito verificador lo valida el servicio solo cuando el RUC es nuevo
 * o cambia (así un dato antiguo mal digitado no impide editar lo demás).
 */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .transform((s) => (s === "" ? null : s));

const optionalEmail = z
  .string()
  .trim()
  .max(120, "Máximo 120 caracteres.")
  .refine((s) => s === "" || z.string().email().safeParse(s).success, "Correo no válido.")
  .transform((s) => (s === "" ? null : s.toLowerCase()));

const ruc = z
  .string()
  .transform(normalizeRuc)
  .refine((s) => /^\d{11}$/.test(s), "El RUC tiene 11 dígitos.");

const businessName = z.string().trim().min(2, "Ingrese la razón social.").max(200, "Máximo 200 caracteres.");

export const clientInputSchema = z.object({
  id: z.string().min(1).nullable(),
  ruc,
  businessName,
  tradeName: optionalText(120),
  address: optionalText(300),
  sector: optionalText(60),
  expectedUpdatedAt: z.string().nullable(),
});

export const contactInputSchema = z.object({
  id: z.string().min(1).nullable(),
  clientId: z.string().min(1),
  name: z.string().trim().min(2, "Ingrese el nombre del contacto.").max(120, "Máximo 120 caracteres."),
  position: optionalText(80),
  email: optionalEmail,
  phone: optionalText(40),
});

export const supplierInputSchema = z.object({
  id: z.string().min(1).nullable(),
  ruc,
  businessName,
  tradeName: optionalText(120),
  address: optionalText(300),
  contactName: optionalText(120),
  email: optionalEmail,
  phone: optionalText(40),
  paymentTerms: optionalText(80),
  rating: z.number().min(0, "La calificación va de 0 a 5.").max(5, "La calificación va de 0 a 5.").multipleOf(0.5, "Use pasos de 0.5.").nullable(),
  expectedUpdatedAt: z.string().nullable(),
});

export type ClientInput = z.infer<typeof clientInputSchema>;
export type ClientFormInput = z.input<typeof clientInputSchema>;
export type ContactInput = z.infer<typeof contactInputSchema>;
export type ContactFormInput = z.input<typeof contactInputSchema>;
export type SupplierInput = z.infer<typeof supplierInputSchema>;
export type SupplierFormInput = z.input<typeof supplierInputSchema>;
