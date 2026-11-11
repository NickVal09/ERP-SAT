/**
 * Fuentes estándar de PDF (Helvetica, sin incrustar) con codificación
 * WinAnsi (cp1252): cubre español completo (á é í ó ú ñ ü ¿ ¡ ° × ² …).
 * Las métricas son las de los AFM de Adobe (unidades de 1/1000 em) y sirven
 * para medir, alinear a la derecha y partir líneas.
 *
 * Sin "server-only": lo usan los tests de Vitest. Solo corre en Node.
 */

export type FontKey = "regular" | "bold" | "italic";

export const FONT_RESOURCES: Record<FontKey, { id: string; baseFont: string }> = {
  regular: { id: "F1", baseFont: "Helvetica" },
  bold: { id: "F2", baseFont: "Helvetica-Bold" },
  italic: { id: "F3", baseFont: "Helvetica-Oblique" },
};

const DIGITS = Array<number>(10).fill(556);

// Códigos 32..126
const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, ...DIGITS,
  278, 278, 584, 584, 584, 556, 1015,
  667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611,
  278, 278, 278, 469, 556, 333,
  556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500,
  334, 260, 334, 584,
];

const HELVETICA_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, ...DIGITS,
  333, 333, 584, 584, 584, 611, 975,
  722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611,
  333, 278, 333, 584, 556, 333,
  556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500,
  389, 280, 389, 584,
];

// cp1252 128..255 que no se derivan de una letra base (las acentuadas toman el ancho de su letra base)
const EXT_REGULAR: Record<number, number> = {
  0x80: 556, 0x82: 222, 0x83: 556, 0x84: 333, 0x85: 1000, 0x86: 556, 0x87: 556, 0x88: 333, 0x89: 1000, 0x8a: 667, 0x8b: 333,
  0x8c: 1000, 0x8e: 611, 0x91: 222, 0x92: 222, 0x93: 333, 0x94: 333, 0x95: 350, 0x96: 556, 0x97: 1000, 0x98: 333, 0x99: 1000,
  0x9a: 500, 0x9b: 333, 0x9c: 944, 0x9e: 500, 0x9f: 667,
  0xa0: 278, 0xa1: 333, 0xa2: 556, 0xa3: 556, 0xa4: 556, 0xa5: 556, 0xa6: 260, 0xa7: 556, 0xa8: 333, 0xa9: 737, 0xaa: 370,
  0xab: 556, 0xac: 584, 0xad: 333, 0xae: 737, 0xaf: 333, 0xb0: 400, 0xb1: 584, 0xb2: 333, 0xb3: 333, 0xb4: 333, 0xb5: 556,
  0xb6: 537, 0xb7: 278, 0xb8: 333, 0xb9: 333, 0xba: 365, 0xbb: 556, 0xbc: 834, 0xbd: 834, 0xbe: 834, 0xbf: 611,
  0xc6: 1000, 0xd0: 722, 0xd7: 584, 0xd8: 778, 0xde: 667, 0xdf: 611, 0xe6: 889, 0xf0: 556, 0xf7: 584, 0xf8: 611, 0xfe: 556,
};

const EXT_BOLD: Record<number, number> = {
  ...EXT_REGULAR,
  0x82: 278, 0x84: 500, 0x91: 278, 0x92: 278, 0x93: 500, 0x94: 500, 0x9a: 556,
  0xa6: 280, 0xb5: 611, 0xb6: 556, 0xf0: 611, 0xfe: 611,
};

/** Unicode → byte cp1252 para los caracteres de 0x80–0x9F. */
const CP1252: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89,
  0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95,
  0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

/** Sustitutos legibles para lo que WinAnsi no tiene. */
const FALLBACK: Record<string, string> = {
  "≤": "<=", "≥": ">=", "→": "->", "←": "<-", "≈": "~", "≠": "<>", "Σ": "S", "Δ": "D", "Ω": "Ohm",
  "✓": "v", "✗": "x", "−": "-", "‐": "-", "‑": "-", "​": "", " ": " ", " ": " ", " ": " ",
};

const isWinAnsiByte = (c: number) => (c >= 32 && c <= 126) || (c >= 0xa0 && c <= 0xff);

/** Convierte texto a bytes WinAnsi (lo no representable → equivalente o "?"). */
export function toWinAnsi(text: string): number[] {
  const out: number[] = [];
  for (const ch of text.normalize("NFC")) {
    const cp = ch.codePointAt(0)!;
    if (cp === 9) out.push(32);
    else if (isWinAnsiByte(cp)) out.push(cp);
    else if (CP1252[cp]) out.push(CP1252[cp]!);
    else if (FALLBACK[ch] !== undefined) for (const c of FALLBACK[ch]!) out.push(c.charCodeAt(0));
    else if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) continue; // controles
    else {
      const base = ch.normalize("NFD").codePointAt(0)!;
      out.push(base !== cp && isWinAnsiByte(base) ? base : 63);
    }
  }
  return out;
}

function glyphWidth(code: number, bold: boolean): number {
  if (code >= 32 && code <= 126) return (bold ? HELVETICA_BOLD : HELVETICA)[code - 32]!;
  const ext = (bold ? EXT_BOLD : EXT_REGULAR)[code];
  if (ext) return ext;
  if (code >= 0xc0) {
    const base = String.fromCharCode(code).normalize("NFD").charCodeAt(0);
    if (base >= 32 && base <= 126) return glyphWidth(base, bold);
  }
  return 556;
}

/** Ancho en puntos de un texto ya codificado. */
export function bytesWidth(bytes: readonly number[], font: FontKey, size: number): number {
  const bold = font === "bold";
  let w = 0;
  for (const b of bytes) w += glyphWidth(b, bold);
  return (w / 1000) * size;
}

export function textWidth(text: string, font: FontKey, size: number): number {
  return bytesWidth(toWinAnsi(text), font, size);
}
