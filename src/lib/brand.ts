/**
 * Identidad de SAT INDUSTRIALES S.A.C. — textos y logo compartidos por la interfaz
 * (barra lateral, cabecera, pie, login) y los documentos exportados (Word).
 * Los colores viven en `globals.css` (variables `--brand-*`) y, para los documentos,
 * en `BRAND_HEX`.
 */
export const COMPANY_NAME = "SAT INDUSTRIALES S.A.C.";
export const COMPANY_TAGLINE = "Soluciones en Automatización & Tecnología";

/** Logo en `public/` (PNG transparente, 356 × 170). */
export const COMPANY_LOGO = { src: "/logo-sat.png", width: 356, height: 170 } as const;

/** Paleta corporativa en hexadecimal (sin «#»), para documentos que no leen CSS. */
export const BRAND_HEX = {
  navy: "0A2540",
  navyDeep: "0F2A4A",
  blue: "0070F3",
  cyan: "00A3E0",
  page: "F8FAFC",
  text: "1E293B",
  subtle: "64748B",
  border: "CBD5E1",
  zebra: "F1F5F9",
} as const;
