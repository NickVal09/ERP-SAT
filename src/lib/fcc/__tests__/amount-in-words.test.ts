import { describe, expect, it } from "vitest";
import { amountInWords, countInWords, integerToWords } from "../amount-in-words";

describe("integerToWords", () => {
  it.each([
    [0, "cero"],
    [1, "uno"],
    [15, "quince"],
    [16, "dieciséis"],
    [21, "veintiuno"],
    [22, "veintidós"],
    [30, "treinta"],
    [31, "treinta y uno"],
    [99, "noventa y nueve"],
    [100, "cien"],
    [101, "ciento uno"],
    [115, "ciento quince"],
    [500, "quinientos"],
    [999, "novecientos noventa y nueve"],
    [1000, "mil"],
    [1001, "mil uno"],
    [1100, "mil cien"],
    [2000, "dos mil"],
    [21000, "veintiún mil"],
    [31000, "treinta y un mil"],
    [100000, "cien mil"],
    [101000, "ciento un mil"],
    [1_000_000, "un millón"],
    [2_000_000, "dos millones"],
    [21_000_000, "veintiún millones"],
    [1_234_567, "un millón doscientos treinta y cuatro mil quinientos sesenta y siete"],
    [1_000_000_000, "mil millones"],
  ])("%i → %s", (n, words) => {
    expect(integerToWords(n)).toBe(words);
  });

  it("rechaza negativos, decimales y montos fuera de rango", () => {
    expect(() => integerToWords(-1)).toThrow(RangeError);
    expect(() => integerToWords(1.5)).toThrow(RangeError);
    expect(() => integerToWords(1e12)).toThrow(RangeError);
  });
});

describe("amountInWords", () => {
  it("formato de comprobante en soles y dólares", () => {
    expect(amountInWords(38420.15, "PEN")).toBe("TREINTA Y OCHO MIL CUATROCIENTOS VEINTE CON 15/100 SOLES");
    expect(amountInWords(1, "USD")).toBe("UNO CON 00/100 DÓLARES AMERICANOS");
    expect(amountInWords(21000.5)).toBe("VEINTIÚN MIL CON 50/100 SOLES");
  });

  it("redondea céntimos sin errores binarios", () => {
    expect(amountInWords(0.285)).toBe("CERO CON 29/100 SOLES");
    expect(amountInWords(1234.999)).toBe("MIL DOSCIENTOS TREINTA Y CINCO CON 00/100 SOLES");
  });

  it("plazos: Quince (15)", () => {
    expect(countInWords(15)).toBe("Quince (15)");
    expect(countInWords(21)).toBe("Veintiuno (21)");
  });
});
