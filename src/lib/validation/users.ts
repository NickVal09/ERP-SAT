import { z } from "zod";

export const MIN_PASSWORD = 12;

/** Motivo por el que una contraseña inicial no sirve, o null si cumple la política. */
export function passwordProblem(password: string, email?: string): string | null {
  if (password.length < MIN_PASSWORD) return `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`;
  if (password.length > 128) return "La contraseña es demasiado larga (máx. 128 caracteres).";
  if (!/[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(password) || !/\d/.test(password)) return "La contraseña debe combinar letras y números.";
  if (/^(.)\1+$/.test(password)) return "La contraseña no puede repetir un solo carácter.";
  const local = email?.split("@")[0]?.toLowerCase();
  if (local && local.length >= 4 && password.toLowerCase().includes(local)) return "La contraseña no puede contener el usuario del correo.";
  return null;
}

const email = z.string().trim().toLowerCase().email("Correo inválido.").max(120);
const name = z.string().trim().min(3, "Indique el nombre completo.").max(120);
const roles = z.array(z.string().trim().toUpperCase().min(1)).min(1, "Elija al menos un rol.").max(10);

export const createUserSchema = z
  .object({ name, email, roles, jobTitle: z.string().trim().max(80).nullable().optional(), password: z.string() })
  .superRefine((v, ctx) => {
    const p = passwordProblem(v.password, v.email);
    if (p) ctx.addIssue({ code: "custom", path: ["password"], message: p });
  });

export const updateUserSchema = z
  .object({ id: z.string().min(1).max(64), name, roles, jobTitle: z.string().trim().max(80).nullable().optional(), password: z.string().nullable().optional() })
  .superRefine((v, ctx) => {
    if (!v.password) return;
    const p = passwordProblem(v.password);
    if (p) ctx.addIssue({ code: "custom", path: ["password"], message: p });
  });

export type CreateUserInput = z.input<typeof createUserSchema>;
export type UpdateUserInput = z.input<typeof updateUserSchema>;

/** Contraseña aleatoria de 16 caracteres sin ambigüedades (sin 0/O, 1/l/I), con letras y números. */
export function generatePassword(random: (n: number) => Uint8Array): string {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz";
  const digits = "23456789";
  const all = letters + digits;
  for (;;) {
    const p = [...random(16)].map((b) => all[b % all.length]).join("");
    if (/\d/.test(p) && /[A-Za-z]/.test(p)) return p;
  }
}
