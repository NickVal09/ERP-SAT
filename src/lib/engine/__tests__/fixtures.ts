import type { ApuInput, OverheadItemInput, WbsNodeInput } from "../apu-engine";

/** Tendido de cable NYY 3×10 mm² — 100 m/día, CU = 19.63 */
export const CABLE_APU: Omit<ApuInput, "dailyHours"> = {
  dailyOutput: 100,
  lines: [
    { id: "op", resourceId: "MO-OPE", category: "MANO_DE_OBRA", quantityMode: "CUADRILLA", crew: 1, unitPrice: 25 },
    { id: "ay", resourceId: "MO-AYU", category: "MANO_DE_OBRA", quantityMode: "CUADRILLA", crew: 2, unitPrice: 18.5 },
    { id: "hm", resourceId: "EQ-HM", category: "EQUIPO_HERRAMIENTA", quantityMode: "PORCENTAJE", percent: 0.03, percentBase: "MANO_DE_OBRA", unitPrice: 0 },
    { id: "cb", resourceId: "MT-NYY", category: "MATERIAL", quantityMode: "CANTIDAD_FIJA", quantity: 1, wastePct: 0.05, unitPrice: 12.4 },
    { id: "sc", resourceId: "SC-MEG", category: "SUBCONTRATO", quantityMode: "CANTIDAD_FIJA", quantity: 0.01, unitPrice: 150 },
  ],
};

/** Montaje de tablero — 1 und/día, cuadrilla 2 operarios, CU = 3900 */
export const TABLERO_APU: Omit<ApuInput, "dailyHours"> = {
  dailyOutput: 1,
  lines: [
    { id: "op2", resourceId: "MO-OPE", category: "MANO_DE_OBRA", quantityMode: "CUADRILLA", crew: 2, unitPrice: 25 },
    { id: "tb", resourceId: "MT-TAB", category: "MATERIAL", quantityMode: "CANTIDAD_FIJA", quantity: 1, unitPrice: 3500 },
  ],
};

export const WBS: WbsNodeInput[] = [
  { id: "t1", parentId: null, code: "01.00.00", itemType: "TITULO", description: "Instalaciones eléctricas", quantity: 0 },
  { id: "p2", parentId: "t1", code: "01.02.00", itemType: "PARTIDA", description: "Montaje de tablero", quantity: 2, sortOrder: 2, apu: TABLERO_APU },
  { id: "p1", parentId: "t1", code: "01.01.00", itemType: "PARTIDA", description: "Tendido de cable", quantity: 250, sortOrder: 1, apu: CABLE_APU },
];

/** Cronograma 2026-11-09 (lun) → 2026-11-21 (sáb), Lun–Sáb = 12 días hábiles */
export const OVERHEAD: OverheadItemInput[] = [
  { id: "g1", description: "Ingeniero Residente", nature: "VARIABLE", basis: "DIAS_HABILES", participation: 0.5, unitCost: 350, isSupervision: true },
  { id: "g2", description: "Supervisor SSOMA", nature: "VARIABLE", basis: "DIAS_HABILES", unitCost: 250, isSupervision: true },
  { id: "g3", description: "Carta fianza", nature: "FIJO", basis: "GLOBAL", unitCost: 500 },
];
