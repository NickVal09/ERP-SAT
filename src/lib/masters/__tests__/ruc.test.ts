import { describe, expect, it } from "vitest";
import { checkRuc, normalizeRuc, rucCheckDigit, rucStatus } from "../ruc";

describe("rucCheckDigit (módulo 11, pesos 5 4 3 2 7 6 5 4 3 2)", () => {
  it("coincide con RUC reales publicados", () => {
    expect(rucCheckDigit("2013131295")).toBe(5); // SUNAT 20131312955
    expect(rucCheckDigit("2010004721")).toBe(8); // BCP 20100047218
  });

  it("residuo 0 → 11 → 1 y residuo 1 → 10 → 0", () => {
    expect(rucCheckDigit("1003000000")).toBe(1); // suma 11
    expect(rucCheckDigit("1000100000")).toBe(0); // suma 12
  });
});

describe("checkRuc", () => {
  it("acepta RUC válidos y reconoce el tipo de contribuyente", () => {
    expect(checkRuc("20131312955")).toEqual({ ok: true, kind: "JURIDICA" });
    expect(checkRuc("10123456781")).toEqual({ ok: true, kind: "NATURAL" });
    expect(checkRuc("15000000008")).toEqual({ ok: true, kind: "OTRO" });
  });

  it("ignora guiones y espacios", () => {
    expect(normalizeRuc(" 20-13131295-5 ")).toBe("20131312955");
    expect(checkRuc("20-13131295-5").ok).toBe(true);
  });

  it("rechaza largo, prefijo y dígito verificador incorrectos", () => {
    expect(checkRuc("2013131295")).toEqual({ ok: false, error: "El RUC tiene 11 dígitos." });
    expect(checkRuc("30131312955")).toEqual({ ok: false, error: "El RUC debe empezar con 10, 15, 16, 17 o 20." });
    expect(checkRuc("20131312956")).toEqual({ ok: false, error: "RUC no válido: el dígito verificador no coincide." });
    // El cliente demo del seed (dígito correcto: 9)
    expect(checkRuc("20100000001").ok).toBe(false);
    expect(checkRuc("20100000009").ok).toBe(true);
  });
});

describe("rucStatus (ficha)", () => {
  it("guía mientras se escribe", () => {
    expect(rucStatus("", null)).toEqual({ error: null, hint: "11 dígitos, sin guiones." });
    expect(rucStatus("20131", null)).toEqual({ error: null, hint: "5 de 11 dígitos." });
  });

  it("exige el dígito verificador a un RUC nuevo o cambiado", () => {
    expect(rucStatus("20131312956", null).error).toMatch(/dígito verificador/);
    expect(rucStatus("20131312956", "20131312955").error).toMatch(/dígito verificador/);
    expect(rucStatus("20131312955", null)).toEqual({ error: null, hint: "Persona jurídica · dígito verificador correcto." });
  });

  it("solo avisa si el RUC guardado no cuadra (dato antiguo)", () => {
    const s = rucStatus("20100000001", "20100000001");
    expect(s.error).toBeNull();
    expect(s.hint).toMatch(/SUNAT/);
  });
});
