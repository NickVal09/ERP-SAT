import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createUserSchema, generatePassword, passwordProblem, updateUserSchema } from "@/lib/validation/users";

describe("política de contraseñas de usuarios", () => {
  it("exige 12 caracteres con letras y números", () => {
    expect(passwordProblem("corta1")).toMatch(/al menos 12/);
    expect(passwordProblem("soloLetrasLargas")).toMatch(/letras y números/);
    expect(passwordProblem("123456789012")).toMatch(/letras y números/);
    expect(passwordProblem("Mantenimiento2026")).toBeNull();
  });

  it("no acepta el usuario del correo dentro de la contraseña", () => {
    expect(passwordProblem("jperez-2026-sat", "jperez@sat.pe")).toMatch(/usuario del correo/);
    expect(passwordProblem("Planta-Norte-2026", "jperez@sat.pe")).toBeNull();
  });

  it("la contraseña generada cumple la política y no repite", () => {
    const rnd = (n: number) => new Uint8Array(randomBytes(n));
    const a = generatePassword(rnd);
    const b = generatePassword(rnd);
    expect(a).toHaveLength(16);
    expect(passwordProblem(a)).toBeNull();
    expect(a).not.toBe(b);
    expect(a).not.toMatch(/[0O1lI]/);
  });

  it("valida el alta y la edición", () => {
    const ok = createUserSchema.safeParse({ name: "Ana Torres", email: "  Ana.Torres@SAT.pe ", roles: ["rrhh"], password: "Planilla-Norte-26" });
    expect(ok.success && ok.data.email).toBe("ana.torres@sat.pe");
    expect(ok.success && ok.data.roles).toEqual(["RRHH"]);
    expect(createUserSchema.safeParse({ name: "Ana Torres", email: "ana@sat.pe", roles: [], password: "Planilla-Norte-26" }).success).toBe(false);
    expect(updateUserSchema.safeParse({ id: "u1", name: "Ana Torres", roles: ["ADMIN"], password: null }).success).toBe(true);
    expect(updateUserSchema.safeParse({ id: "u1", name: "Ana Torres", roles: ["ADMIN"], password: "corta" }).success).toBe(false);
  });
});
