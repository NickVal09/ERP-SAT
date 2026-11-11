/**
 * Plantilla de Gastos Generales de SAT INDUSTRIALES (hoja "Gastos Generales" de APU.xlsx).
 *   Parcial = Cantidad × Incidencia × Tiempo × Precio unitario
 * Las partidas variables por día usan el plazo de ejecución (base DIAS_PLAZO); el personal
 * de dirección se enlaza a la planilla (costo diario REMYPE). Las cantidades de obra vienen
 * en 0 para que cada cotización active solo lo que necesita; los GG fijos traen los valores del libro.
 */
import type { OverheadBasis, OverheadNature } from "@/lib/engine/types";

export type OverheadGroupCode =
  | "PERSONAL_TECNICO"
  | "PERSONAL_ADMINISTRATIVO"
  | "SSOMA"
  | "EQUIPOS_Y_MOVILIDAD"
  | "OFICINA_Y_CAMPAMENTO"
  | "SEGUROS_Y_FIANZAS"
  | "FINANCIEROS"
  | "OTROS";

export interface SatOverheadTemplateRow {
  item: string;
  section: string;
  group: OverheadGroupCode;
  nature: OverheadNature;
  description: string;
  unit: string;
  quantity: number;
  participation: number;
  basis: OverheadBasis;
  duration: number | null;
  unitCost: number;
  /** Cargo de la planilla (se enlaza al recurso de mano de obra del mismo nombre) */
  labor: string | null;
}

/** Títulos de sección del libro por naturaleza y grupo (hoja Gastos Generales). */
export const SAT_OVERHEAD_SECTIONS: { code: string; nature: OverheadNature; group: OverheadGroupCode; title: string }[] = [
  { code: "01.01.00", nature: "VARIABLE", group: "PERSONAL_TECNICO", title: "PERSONAL DE DIRECCIÓN Y SUPERVISIÓN DE OBRA" },
  { code: "01.02.00", nature: "VARIABLE", group: "SSOMA", title: "SEGURIDAD, SALUD Y CALIDAD" },
  { code: "01.03.00", nature: "VARIABLE", group: "OFICINA_Y_CAMPAMENTO", title: "VIÁTICOS" },
  { code: "01.04.00", nature: "VARIABLE", group: "EQUIPOS_Y_MOVILIDAD", title: "MOBILIARIO Y EQUIPOS DE OBRA" },
  { code: "01.05.00", nature: "VARIABLE", group: "OTROS", title: "OTROS GASTOS" },
  { code: "01.06.00", nature: "VARIABLE", group: "SEGUROS_Y_FIANZAS", title: "GASTOS FINANCIEROS Y SEGUROS" },
  { code: "02.01.00", nature: "FIJO", group: "PERSONAL_ADMINISTRATIVO", title: "GASTOS ADMINISTRATIVOS" },
  { code: "02.02.00", nature: "FIJO", group: "OFICINA_Y_CAMPAMENTO", title: "OFICINA PRINCIPAL (SERVICIOS)" },
  { code: "02.03.00", nature: "FIJO", group: "OTROS", title: "OTROS GASTOS" },
];

export const SAT_OVERHEAD_TEMPLATE: SatOverheadTemplateRow[] = [ { "item": "01.01.01", "section": "PERSONAL DE DIRECCIÓN Y SUPERVISIÓN DE OBRA", "group": "PERSONAL_TECNICO", "nature": "VARIABLE", "description": "Ingeniero residente", "unit": "día", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 0, "labor": "Ingeniero residente" },
 { "item": "01.01.02", "section": "PERSONAL DE DIRECCIÓN Y SUPERVISIÓN DE OBRA", "group": "PERSONAL_TECNICO", "nature": "VARIABLE", "description": "Supervisor mecánico", "unit": "día", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 0, "labor": "Supervisor mecánico" },
 { "item": "01.01.03", "section": "PERSONAL DE DIRECCIÓN Y SUPERVISIÓN DE OBRA", "group": "PERSONAL_TECNICO", "nature": "VARIABLE", "description": "Supervisor eléctrico", "unit": "día", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 0, "labor": "Supervisor eléctrico" },
 { "item": "01.01.04", "section": "PERSONAL DE DIRECCIÓN Y SUPERVISIÓN DE OBRA", "group": "PERSONAL_TECNICO", "nature": "VARIABLE", "description": "Supervisor instrumentista", "unit": "día", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 0, "labor": "Supervisor instrumentista" },
 { "item": "01.01.05", "section": "PERSONAL DE DIRECCIÓN Y SUPERVISIÓN DE OBRA", "group": "PERSONAL_TECNICO", "nature": "VARIABLE", "description": "Supervisor civil", "unit": "día", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 0, "labor": "Supervisor civil" },
 { "item": "01.01.06", "section": "PERSONAL DE DIRECCIÓN Y SUPERVISIÓN DE OBRA", "group": "PERSONAL_TECNICO", "nature": "VARIABLE", "description": "Supervisor SSOMA", "unit": "día", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 0, "labor": "Supervisor SSOMA" },
 { "item": "01.01.07", "section": "PERSONAL DE DIRECCIÓN Y SUPERVISIÓN DE OBRA", "group": "PERSONAL_TECNICO", "nature": "VARIABLE", "description": "Supervisor de calidad", "unit": "día", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 0, "labor": "Supervisor de calidad" },
 { "item": "01.01.08", "section": "PERSONAL DE DIRECCIÓN Y SUPERVISIÓN DE OBRA", "group": "PERSONAL_TECNICO", "nature": "VARIABLE", "description": "Control documentario", "unit": "día", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 0, "labor": "Control documentario" },
 { "item": "01.01.09", "section": "PERSONAL DE DIRECCIÓN Y SUPERVISIÓN DE OBRA", "group": "PERSONAL_TECNICO", "nature": "VARIABLE", "description": "Almacenista", "unit": "día", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 0, "labor": "Almacenista" },
 { "item": "01.01.10", "section": "PERSONAL DE DIRECCIÓN Y SUPERVISIÓN DE OBRA", "group": "PERSONAL_TECNICO", "nature": "VARIABLE", "description": "Chofer", "unit": "día", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 0, "labor": "Chofer" },
 { "item": "01.02.01", "section": "SEGURIDAD, SALUD Y CALIDAD", "group": "SSOMA", "nature": "VARIABLE", "description": "Plan SSOMA, IPERC, PETS y procedimientos", "unit": "glb", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "01.02.02", "section": "SEGURIDAD, SALUD Y CALIDAD", "group": "SSOMA", "nature": "VARIABLE", "description": "Señalización, cintas y conos de seguridad", "unit": "glb", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "01.02.03", "section": "SEGURIDAD, SALUD Y CALIDAD", "group": "SSOMA", "nature": "VARIABLE", "description": "Botiquín, camilla y extintores", "unit": "glb", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "01.02.04", "section": "SEGURIDAD, SALUD Y CALIDAD", "group": "SSOMA", "nature": "VARIABLE", "description": "Inducción / capacitación exigida por el cliente", "unit": "und", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "01.02.05", "section": "SEGURIDAD, SALUD Y CALIDAD", "group": "SSOMA", "nature": "VARIABLE", "description": "Pruebas, protocolos y certificados de calibración", "unit": "glb", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "01.02.06", "section": "SEGURIDAD, SALUD Y CALIDAD", "group": "SSOMA", "nature": "VARIABLE", "description": "Dossier de calidad y planos as-built", "unit": "glb", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "01.03.01", "section": "VIÁTICOS", "group": "OFICINA_Y_CAMPAMENTO", "nature": "VARIABLE", "description": "Movilización externa de personal", "unit": "psj", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 150, "labor": null },
 { "item": "01.03.02", "section": "VIÁTICOS", "group": "OFICINA_Y_CAMPAMENTO", "nature": "VARIABLE", "description": "Movilización interna de personal", "unit": "und", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 0, "labor": null },
 { "item": "01.03.03", "section": "VIÁTICOS", "group": "OFICINA_Y_CAMPAMENTO", "nature": "VARIABLE", "description": "Desayuno", "unit": "und", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 13, "labor": null },
 { "item": "01.03.04", "section": "VIÁTICOS", "group": "OFICINA_Y_CAMPAMENTO", "nature": "VARIABLE", "description": "Almuerzo", "unit": "und", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 13, "labor": null },
 { "item": "01.03.05", "section": "VIÁTICOS", "group": "OFICINA_Y_CAMPAMENTO", "nature": "VARIABLE", "description": "Cena", "unit": "und", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 13, "labor": null },
 { "item": "01.03.06", "section": "VIÁTICOS", "group": "OFICINA_Y_CAMPAMENTO", "nature": "VARIABLE", "description": "Hospedaje", "unit": "und", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 0, "unitCost": 60, "labor": null },
 { "item": "01.03.07", "section": "VIÁTICOS", "group": "OFICINA_Y_CAMPAMENTO", "nature": "VARIABLE", "description": "Agua", "unit": "und", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 0.8, "labor": null },
 { "item": "01.04.01", "section": "MOBILIARIO Y EQUIPOS DE OBRA", "group": "EQUIPOS_Y_MOVILIDAD", "nature": "VARIABLE", "description": "Caseta provisional de obra", "unit": "und", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 30, "labor": null },
 { "item": "01.04.02", "section": "MOBILIARIO Y EQUIPOS DE OBRA", "group": "EQUIPOS_Y_MOVILIDAD", "nature": "VARIABLE", "description": "Materiales y útiles de oficina", "unit": "und", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 5, "labor": null },
 { "item": "01.04.03", "section": "MOBILIARIO Y EQUIPOS DE OBRA", "group": "EQUIPOS_Y_MOVILIDAD", "nature": "VARIABLE", "description": "Equipos de oficina", "unit": "und", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 5, "labor": null },
 { "item": "01.04.04", "section": "MOBILIARIO Y EQUIPOS DE OBRA", "group": "EQUIPOS_Y_MOVILIDAD", "nature": "VARIABLE", "description": "Alquiler de baño", "unit": "día", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 32, "labor": null },
 { "item": "01.04.05", "section": "MOBILIARIO Y EQUIPOS DE OBRA", "group": "EQUIPOS_Y_MOVILIDAD", "nature": "VARIABLE", "description": "Combustible", "unit": "gal", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 20, "labor": null },
 { "item": "01.04.06", "section": "MOBILIARIO Y EQUIPOS DE OBRA", "group": "EQUIPOS_Y_MOVILIDAD", "nature": "VARIABLE", "description": "Alquiler de camioneta 4x4 con chofer", "unit": "día", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 0, "labor": null },
 { "item": "01.04.07", "section": "MOBILIARIO Y EQUIPOS DE OBRA", "group": "EQUIPOS_Y_MOVILIDAD", "nature": "VARIABLE", "description": "Comunicaciones (celular / radio)", "unit": "und", "quantity": 0, "participation": 1, "basis": "DIAS_PLAZO", "duration": null, "unitCost": 0, "labor": null },
 { "item": "01.05.01", "section": "OTROS GASTOS", "group": "OTROS", "nature": "VARIABLE", "description": "Transporte de materiales", "unit": "glb", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 1000, "labor": null },
 { "item": "01.05.02", "section": "OTROS GASTOS", "group": "OTROS", "nature": "VARIABLE", "description": "Gastos logísticos", "unit": "glb", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 400, "labor": null },
 { "item": "01.05.03", "section": "OTROS GASTOS", "group": "OTROS", "nature": "VARIABLE", "description": "Equipos de protección", "unit": "glb", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "01.05.04", "section": "OTROS GASTOS", "group": "OTROS", "nature": "VARIABLE", "description": "Limpieza final y desmovilización", "unit": "glb", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "01.06.01", "section": "GASTOS FINANCIEROS Y SEGUROS", "group": "SEGUROS_Y_FIANZAS", "nature": "VARIABLE", "description": "Carta fianza de fiel cumplimiento", "unit": "glb", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "01.06.02", "section": "GASTOS FINANCIEROS Y SEGUROS", "group": "SEGUROS_Y_FIANZAS", "nature": "VARIABLE", "description": "Póliza CAR / TREC (todo riesgo)", "unit": "glb", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "01.06.03", "section": "GASTOS FINANCIEROS Y SEGUROS", "group": "SEGUROS_Y_FIANZAS", "nature": "VARIABLE", "description": "Póliza de responsabilidad civil", "unit": "glb", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "02.01.01", "section": "GASTOS ADMINISTRATIVOS", "group": "PERSONAL_ADMINISTRATIVO", "nature": "FIJO", "description": "Staff de oficina central", "unit": "und", "quantity": 1, "participation": 0, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "02.01.02", "section": "GASTOS ADMINISTRATIVOS", "group": "PERSONAL_ADMINISTRATIVO", "nature": "FIJO", "description": "Elaboración de propuestas", "unit": "glb", "quantity": 1, "participation": 0.001, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "02.01.03", "section": "GASTOS ADMINISTRATIVOS", "group": "PERSONAL_ADMINISTRATIVO", "nature": "FIJO", "description": "Visitas técnicas", "unit": "glb", "quantity": 1, "participation": 0.01, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "02.02.01", "section": "OFICINA PRINCIPAL (SERVICIOS)", "group": "OFICINA_Y_CAMPAMENTO", "nature": "FIJO", "description": "Alquiler de local", "unit": "glb", "quantity": 0, "participation": 0, "basis": "GLOBAL", "duration": 0, "unitCost": 500, "labor": null },
 { "item": "02.02.02", "section": "OFICINA PRINCIPAL (SERVICIOS)", "group": "OFICINA_Y_CAMPAMENTO", "nature": "FIJO", "description": "Luz", "unit": "glb", "quantity": 1, "participation": 0, "basis": "GLOBAL", "duration": 0, "unitCost": 0, "labor": null },
 { "item": "02.02.03", "section": "OFICINA PRINCIPAL (SERVICIOS)", "group": "OFICINA_Y_CAMPAMENTO", "nature": "FIJO", "description": "Agua", "unit": "glb", "quantity": 1, "participation": 0, "basis": "GLOBAL", "duration": 0, "unitCost": 0, "labor": null },
 { "item": "02.02.04", "section": "OFICINA PRINCIPAL (SERVICIOS)", "group": "OFICINA_Y_CAMPAMENTO", "nature": "FIJO", "description": "Internet", "unit": "glb", "quantity": 1, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 69.9, "labor": null },
 { "item": "02.02.05", "section": "OFICINA PRINCIPAL (SERVICIOS)", "group": "OFICINA_Y_CAMPAMENTO", "nature": "FIJO", "description": "Materiales y útiles de oficina", "unit": "glb", "quantity": 1, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 50, "labor": null },
 { "item": "02.02.06", "section": "OFICINA PRINCIPAL (SERVICIOS)", "group": "OFICINA_Y_CAMPAMENTO", "nature": "FIJO", "description": "Equipos de oficina", "unit": "glb", "quantity": 1, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 150, "labor": null },
 { "item": "02.03.01", "section": "OTROS GASTOS", "group": "OTROS", "nature": "FIJO", "description": "Gastos legales y notariales", "unit": "glb", "quantity": 1, "participation": 0, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "02.03.02", "section": "OTROS GASTOS", "group": "OTROS", "nature": "FIJO", "description": "Seguros", "unit": "glb", "quantity": 1, "participation": 0, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "02.03.03", "section": "OTROS GASTOS", "group": "OTROS", "nature": "FIJO", "description": "Homologaciones", "unit": "glb", "quantity": 1, "participation": 0, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "02.03.04", "section": "OTROS GASTOS", "group": "OTROS", "nature": "FIJO", "description": "Consultores y asesores", "unit": "glb", "quantity": 1, "participation": 0, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null },
 { "item": "02.03.05", "section": "OTROS GASTOS", "group": "OTROS", "nature": "FIJO", "description": "Contabilidad y software", "unit": "glb", "quantity": 0, "participation": 1, "basis": "GLOBAL", "duration": 1, "unitCost": 0, "labor": null } ];
