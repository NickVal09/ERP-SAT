import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: { DEFAULT: "hsl(var(--primary))", foreground: "hsl(var(--primary-foreground))" },
        secondary: { DEFAULT: "hsl(var(--secondary))", foreground: "hsl(var(--secondary-foreground))" },
        muted: { DEFAULT: "hsl(var(--muted))", foreground: "hsl(var(--muted-foreground))" },
        accent: { DEFAULT: "hsl(var(--accent))", foreground: "hsl(var(--accent-foreground))" },
        destructive: { DEFAULT: "hsl(var(--destructive))", foreground: "hsl(var(--destructive-foreground))" },
        popover: { DEFAULT: "hsl(var(--popover))", foreground: "hsl(var(--popover-foreground))" },
        card: { DEFAULT: "hsl(var(--card))", foreground: "hsl(var(--card-foreground))" },
        // Identidad SAT INDUSTRIALES (ver globals.css)
        brand: {
          navy: "hsl(var(--brand-navy))",
          "navy-deep": "hsl(var(--brand-navy-deep))",
          blue: "hsl(var(--brand-blue))",
          cyan: "hsl(var(--brand-cyan))",
        },
        // Libro maestro APU.xlsx (cotización, requerimiento y exportación Excel)
        sat: { teal: "#089091", brown: "#7B5957", light: "#E6F4F4", ink: "#1F1F1F" },
        // Colores por tipo de recurso (consistentes en APU, explosión de insumos y reportes)
        labor: "hsl(var(--res-labor))",
        material: "hsl(var(--res-material))",
        equipment: "hsl(var(--res-equipment))",
        subcontract: "hsl(var(--res-subcontract))",
      },
      borderRadius: { lg: "var(--radius)", md: "calc(var(--radius) - 2px)", sm: "calc(var(--radius) - 4px)" },
      fontFamily: { mono: ["ui-monospace", "SFMono-Regular", "Consolas", "monospace"] },
      // Entrada de las ayudas emergentes (components/ui/tooltip.tsx)
      keyframes: {
        "hint-in": { from: { opacity: "0", transform: "translateY(2px) scale(0.98)" }, to: { opacity: "1", transform: "none" } },
      },
      animation: { "hint-in": "hint-in 150ms ease-out" },
    },
  },
  plugins: [],
};

export default config;
