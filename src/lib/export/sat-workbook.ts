/**
 * Libro maestro de cálculo SAT (réplica de APU.xlsx) con fórmulas nativas:
 *
 *   Cotización · Requerimiento · Personal · Materiales · Equipos · Subcontratos ·
 *   Índice APU · APU · Gastos Generales · Listas (oculta)
 *
 * Todo número calculado es una fórmula de Excel (no se pegan valores): el
 * libro se puede editar y recalcula igual que el original. El resultado en
 * caché de cada fórmula lo calcula `WorkbookEvaluator` (mismas fórmulas), y
 * los totales se contrastan con el motor del ERP (`checks`), que debe coincidir
 * al céntimo.
 *
 * Precio congelado: los APU de la cotización guardan el precio de cada recurso
 * al cotizar. Si la ficha del maestro da hoy el mismo precio, la celda del APU
 * se vincula a la hoja del recurso (Personal!Y, Materiales!I…); si no, se
 * escribe el precio congelado con una nota, para no cambiar la oferta.
 */
import ExcelJS from "exceljs";
import { WorkbookEvaluator } from "./formula-eval";

// --- Datos -------------------------------------------------------------------

export type SatCategory = "MANO_DE_OBRA" | "MATERIAL" | "EQUIPO_HERRAMIENTA" | "SUBCONTRATO";

export interface SatPersonRow {
  code: string;
  name: string;
  category: string;
  regime: "MYPE" | "REGIMEN_GENERAL";
  monthlySalary: number;
  familyAllowance: number;
  dailyHours: number;
  overtimeTier1Hours: number;
  overtimeTier1Factor: number;
  overtimeTier2Factor: number;
  gratificationBonusRate: number;
  essaludRate: number;
  sctrPensionRate: number;
  sctrHealthRate: number;
  lifeInsuranceRate: number;
  senatiRate: number;
  eppMonthly: number;
  eppSpecialMonthly: number;
  covidMonthly: number;
  medicalExamMonthly: number;
  /** Resultado del motor (S/): mensual, hora y día */
  monthlyCost: number;
  hourlyCost: number;
  dailyCost: number;
}

export interface SatMaterialRow {
  code: string;
  name: string;
  brand: string | null;
  model: string | null;
  discipline: string;
  category: string | null;
  unit: string;
  /** Precio de lista (S/ sin IGV) */
  baseCost: number;
  /** Factor aplicado (general, tramo o propio) */
  factor: number;
  /** true = usa el factor único de la empresa (celda B7) */
  general: boolean;
}

export interface SatEquipmentRow {
  code: string;
  name: string;
  type: string;
  discipline: string;
  unit: string;
  /** Precio APU (S/ por unidad) o fracción si es % de mano de obra */
  price: number;
  percent: boolean;
}

export interface SatSubcontractRow {
  code: string;
  name: string;
  supplier: string | null;
  discipline: string;
  unit: string;
  price: number;
}

export interface SatApuLine {
  code: string;
  name: string;
  unit: string;
  category: SatCategory;
  mode: "CUADRILLA" | "CANTIDAD_FIJA" | "PORCENTAJE";
  crew: number | null;
  quantity: number | null;
  wastePct: number;
  percent: number | null;
  percentBase: SatCategory | null;
  /** Precio congelado en la cotización (S/) */
  price: number;
}

export interface SatItem {
  /** Código WBS (01.01.01) */
  code: string;
  description: string;
  kind: "TITULO" | "PARTIDA";
  level: number;
  unit: string | null;
  quantity: number;
  apu: { dailyOutput: number; equipmentDailyOutput: number | null; dailyHours: number | null; lines: SatApuLine[] } | null;
  /** Costo unitario directo en S/ (partida sin APU) */
  directCost: number | null;
  /** Oferta del motor (moneda de la cotización) */
  expected: { price: number; total: number } | null;
}

export interface SatOverheadRow {
  id: string;
  nature: "FIJO" | "VARIABLE";
  groupLabel: string;
  description: string;
  unit: string;
  quantity: number;
  participation: number;
  basis: "DIAS_PLAZO" | "DIAS_HABILES" | "MESES" | "GLOBAL";
  /** TIEMPO calculado por el motor */
  duration: number;
  unitCost: number;
  laborCode: string | null;
  isSupervision: boolean;
}

export interface SatWorkbookData {
  company: { legalName: string; ruc: string; address: string; phone: string; email: string; website: string };
  logo: { data: Buffer | Uint8Array; extension: "png" | "jpeg"; width: number; height: number } | null;
  quote: {
    code: string;
    revision: string;
    title: string;
    clientName: string;
    clientRuc: string;
    contact: string | null;
    location: string | null;
    /** ISO yyyy-mm-dd */
    quoteDate: string;
    validityDays: number;
    currency: "PEN" | "USD";
    exchangeRate: number | null;
    executionDays: number;
    dailyHours: number;
    startDate: string | null;
    owner: { name: string; title: string | null } | null;
    terms: { scope: string | null; paymentTerms: string | null; deliveryTerms: string | null; warrantyTerms: string | null; exclusions: string | null; notes: string | null };
  };
  params: {
    materialMode: "FACTOR_UNICO" | "TRAMOS";
    materialFactor: number;
    remype: { rmv: number; familyAllowancePct: number; ctsFactor: number; gratificationFactor: number; holidayDaysPerYear: number; vacationDaysPerYear: number; ordinaryHours: number };
    utilityPct: number;
    ggMode: "DESAGREGADO" | "PORCENTAJE";
    ggPercent: number;
    ggRequiredPct: number | null;
    discountPct: number;
    applyIgv: boolean;
    igvRate: number;
  };
  personnel: SatPersonRow[];
  materials: SatMaterialRow[];
  equipment: SatEquipmentRow[];
  subcontracts: SatSubcontractRow[];
  items: SatItem[];
  overhead: SatOverheadRow[];
  requirement: {
    number: string;
    personnel: string[];
    materials: { code: string; stock: number }[];
    equipment: { code: string; type: string }[];
    subcontracts: { code: string; supplier: string | null }[];
    overhead: { overheadId: string; detail: string; responsible: string }[];
  };
  /** Resultado del motor del ERP: el libro debe dar lo mismo */
  expected: {
    directCost: number;
    overhead: number;
    utility: number;
    discount: number;
    subtotal: number;
    tax: number;
    total: number;
    factor: number;
    laborHours: Record<string, number>;
    materials: Record<string, number>;
    equipmentHours: Record<string, number>;
    subcontracts: Record<string, number>;
  };
  /** «SON: … CON 86/100 DÓLARES AMERICANOS» */
  amountInWords: string;
}

export interface SatWorkbookCheck {
  label: string;
  expected: number;
  actual: number | string | null;
  ok: boolean;
}

// --- Estilo corporativo --------------------------------------------------------

export const SAT_COLORS = { teal: "FF089091", brown: "FF7B5957", light: "FFE6F4F4", ink: "FF1F1F1F" } as const;
const WHITE = "FFFFFFFF";
const AMBER = "FFFCD189"; // celdas de parámetro (como en APU.xlsx)
const ZEBRA = "FFF3FAFA";
const INPUT = "FFFDEFD3"; // datos de partida / recurso
const MUTED = "FF595959";
const FONT = "Arial Narrow";

const S = {
  cot: "Cotización",
  req: "Requerimiento",
  per: "Personal",
  mat: "Materiales",
  eq: "Equipos",
  sub: "Subcontratos",
  idx: "Índice APU",
  apu: "APU",
  gg: "Gastos Generales",
  lst: "Listas",
} as const;
export const SAT_SHEETS = Object.values(S);

const q = (sheet: string) => `'${sheet}'!`;
const moneyFmt = (sym: string) => `_-"${sym}"* #,##0.00_-;"-${sym}"* #,##0.00_-;_-"${sym}"* -??_-;_-@_-`;
const SOL = moneyFmt("S/");
const QTY = "#,##0.00";
const PCT = "0.00%";

type Cell = ExcelJS.Cell;
interface Style {
  size?: number;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  fill?: string;
  fmt?: string;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle";
  wrap?: boolean;
  border?: "bottom" | "box" | "topbottom";
  indent?: number;
}

function style(c: Cell, s: Style) {
  c.font = { name: FONT, size: s.size ?? 9, bold: s.bold, italic: s.italic, color: { argb: s.color ?? SAT_COLORS.ink } };
  if (s.fill) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: s.fill } };
  if (s.fmt) c.numFmt = s.fmt;
  if (s.align || s.valign || s.wrap || s.indent) c.alignment = { horizontal: s.align, vertical: s.valign ?? "middle", wrapText: s.wrap, indent: s.indent };
  const thin = { style: "thin" as const, color: { argb: "FFBFD9D9" } };
  if (s.border === "bottom") c.border = { bottom: thin };
  else if (s.border === "box") c.border = { top: thin, bottom: thin, left: thin, right: thin };
  else if (s.border === "topbottom") c.border = { top: thin, bottom: thin };
}

type Value = string | number | Date | null | { f: string };

function put(ws: ExcelJS.Worksheet, addr: string, v: Value, s: Style = {}) {
  const c = ws.getCell(addr);
  if (v && typeof v === "object" && "f" in v) c.value = { formula: v.f } as ExcelJS.CellFormulaValue;
  else c.value = v ?? null;
  style(c, s);
  return c;
}

const HEAD: Style = { bold: true, color: WHITE, fill: SAT_COLORS.teal, align: "center", wrap: true };
const SUBHEAD: Style = { bold: true, fill: SAT_COLORS.light, align: "center", wrap: true };

function header(ws: ExcelJS.Worksheet, row: number, cols: [string, string][], s: Style = HEAD) {
  for (const [col, label] of cols) put(ws, `${col}${row}`, label, s);
  ws.getRow(row).height = 24;
}

function banner(ws: ExcelJS.Worksheet, range: string, text: string, fill: string = SAT_COLORS.teal) {
  ws.mergeCells(range);
  put(ws, range.split(":")[0]!, text, { bold: true, size: 10, color: WHITE, fill, indent: 1 });
}

function title(ws: ExcelJS.Worksheet, col: string, text: string, sub: string[], data: SatWorkbookData) {
  put(ws, `${col}1`, text, { bold: true, size: 17, color: SAT_COLORS.teal });
  sub.forEach((t, i) => put(ws, `${col}${3 + i}`, t, { size: 9, color: i === 0 ? SAT_COLORS.brown : MUTED, bold: i === 0 }));
  ws.views = [{ showGridLines: false }];
  void data;
}

function widths(ws: ExcelJS.Worksheet, w: Record<string, number>) {
  for (const [k, v] of Object.entries(w)) ws.getColumn(k).width = v;
}

function note(c: Cell, text: string) {
  c.note = { texts: [{ text }] };
}

const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;

// --- Libro ----------------------------------------------------------------------

export async function buildSatWorkbook(data: SatWorkbookData): Promise<{ bytes: Buffer; checks: SatWorkbookCheck[] }> {
  const wb = new ExcelJS.Workbook();
  wb.creator = data.company.legalName;
  wb.created = new Date();
  wb.calcProperties = { fullCalcOnLoad: true };
  const ws = Object.fromEntries(Object.entries(S).map(([k, name]) => [k, wb.addWorksheet(name, { properties: { tabColor: { argb: SAT_COLORS.teal } } })])) as Record<
    keyof typeof S,
    ExcelJS.Worksheet
  >;
  ws.lst.state = "hidden";
  ws.apu.properties.tabColor = { argb: SAT_COLORS.brown };
  ws.gg.properties.tabColor = { argb: SAT_COLORS.brown };

  const usd = data.quote.currency === "USD";
  const OFFER = usd ? moneyFmt("US$") : SOL;
  const companyLine = `${data.company.legalName}  ·  RUC ${data.company.ruc}${data.company.address ? `  ·  ${data.company.address}` : ""}`;

  // Filas de la Cotización (se conocen antes de escribir el APU, que las referencia)
  const COT_FIRST = 20;
  const cotRow = new Map<SatItem, number>();
  data.items.forEach((it, i) => cotRow.set(it, COT_FIRST + i));
  const COT_LAST = COT_FIRST + Math.max(data.items.length, 1) - 1;
  const cotCd = COT_LAST + 2;
  const cotGg = cotCd + 1;
  const cotUt = cotGg + 1;
  const hasDiscount = data.params.discountPct > 0;
  const cotDisc = hasDiscount ? cotUt + 1 : null;
  const cotSub = (cotDisc ?? cotUt) + 1;
  const cotIgv = data.params.applyIgv ? cotSub + 1 : null;
  const cotTot = cotIgv ? cotIgv + 1 : cotSub;
  const K_FACTOR = `$K$${cotUt}`;
  const TC = `IF($I$4="Dólares",${q(S.gg)}$C$8,1)`;

  // =============================================================== Personal
  const per = ws.per;
  title(per, "E", "ANÁLISIS DE COSTO DE MANO DE OBRA – PERSONAL", [
    `${companyLine}  ·  Pequeña empresa REMYPE`,
    `Costos en S/  ·  RMV S/ ${data.params.remype.rmv}  ·  Recursos de mano de obra de la cotización ${data.quote.code} Rev ${data.quote.revision}`,
  ], data);
  const PER_FIRST = 10;
  const perRow = new Map<string, number>();
  data.personnel.forEach((p, i) => perRow.set(p.code, PER_FIRST + i));
  const PER_LAST = PER_FIRST + Math.max(data.personnel.length, 1) - 1;
  const prm = PER_LAST + 4; // bloque de parámetros
  const P = {
    rmv: `$D$${prm + 1}`,
    af: `$D$${prm + 2}`,
    cts: `$D$${prm + 3}`,
    grati: `$D$${prm + 4}`,
    bonif: `$D$${prm + 5}`,
    hol: `$D$${prm + 6}`,
    vac: `$D$${prm + 7}`,
    ord: `$D$${prm + 8}`,
  };
  const RD = { essalud: 0.09, sctrP: 0.0092, sctrS: 0.0077, vida: 0.005, senati: 0.0075, ot1: 0.25, ot2: 0.35, bonif: 0.09, emo: 254 };
  put(per, "A6", "DESCRIPCIÓN", HEAD);
  per.mergeCells("A6:B8");
  put(per, "C6", "CATEGORÍA", HEAD);
  per.mergeCells("C6:C8");
  put(per, "D6", "SALARIO MENSUAL", HEAD);
  per.mergeCells("D6:D8");
  put(per, "E6", "TOTAL DE HORAS DIARIAS", HEAD);
  per.mergeCells("E6:E8");
  put(per, "F6", "SOBRETIEMPO", { ...HEAD, fill: SAT_COLORS.brown });
  per.mergeCells("F6:I6");
  put(per, "J6", "BENEFICIOS", HEAD);
  per.mergeCells("J6:N6");
  put(per, "O6", "PÓLIZAS Y SEGUROS", { ...HEAD, fill: SAT_COLORS.brown });
  per.mergeCells("O6:S6");
  put(per, "T6", "EPP Y EXÁMENES", HEAD);
  per.mergeCells("T6:W6");
  put(per, "X6", "TOTAL", { ...HEAD, fill: SAT_COLORS.brown });
  per.mergeCells("X6:Z7");
  const brownHead: Style = { ...HEAD, fill: SAT_COLORS.brown };
  put(per, "F7", RD.ot1, { ...brownHead, fmt: "0%" });
  per.mergeCells("F7:G7");
  put(per, "H7", RD.ot2, { ...brownHead, fmt: "0%" });
  per.mergeCells("H7:I7");
  for (const [c, t] of [["J7", "ASIG. FAMILIAR"], ["K7", "FERIADO"], ["L7", "CTS"], ["M7", "GRATI"], ["N7", "VACACIONES"]] as const) put(per, c, t, HEAD);
  for (const [c, t] of [["O7", "ESSALUD"], ["P7", "SCTR P"], ["Q7", "SCTR S"], ["R7", "VIDA LEY"], ["S7", "SENATI"]] as const) put(per, c, t, brownHead);
  for (const [c, t] of [["T7", "EPP"], ["U7", "EPP ESP"], ["V7", "COVID"], ["W7", "EMO"]] as const) put(per, c, t, HEAD);
  for (const [c, t] of [["F8", "HORAS"], ["G8", "S/"], ["H8", "HORAS"], ["I8", "S/"]] as const) put(per, c, t, brownHead);
  put(per, "J8", { f: `${P.af}*${P.rmv}` }, { ...HEAD, fmt: '"S/ "#,##0.00' });
  put(per, "K8", { f: `${P.hol}/12` }, { ...HEAD, fmt: '0.00" d/mes"' });
  put(per, "L8", "", HEAD);
  put(per, "M8", "", HEAD);
  put(per, "N8", { f: P.vac }, { ...HEAD, fmt: '0" días"' });
  put(per, "O8", RD.essalud, { ...brownHead, fmt: "0%" });
  put(per, "P8", RD.sctrP, { ...brownHead, fmt: PCT });
  put(per, "Q8", RD.sctrS, { ...brownHead, fmt: PCT });
  put(per, "R8", RD.vida, { ...brownHead, fmt: PCT });
  put(per, "S8", RD.senati, { ...brownHead, fmt: PCT });
  put(per, "T8", "", HEAD);
  put(per, "U8", 0, { ...HEAD, fmt: '"S/ "#,##0.00' });
  put(per, "V8", 0, { ...HEAD, fmt: '"S/ "#,##0.00' });
  put(per, "W8", RD.emo, { ...HEAD, fmt: '"S/ "#,##0.00' });
  put(per, "X8", "MENSUAL", brownHead);
  put(per, "Y8", "HORARIO", brownHead);
  put(per, "Z8", "DIARIO", brownHead);
  const rate = (v: number, def: number, cell: string) => (same(v, def) ? cell : String(v));
  data.personnel.forEach((p, i) => {
    const r = PER_FIRST + i;
    const fill = i % 2 ? ZEBRA : undefined;
    const money: Style = { fmt: '"S/ "#,##0.00', fill };
    put(per, `A${r}`, p.code, { fill, bold: true });
    put(per, `B${r}`, p.name, { fill });
    put(per, `C${r}`, p.category, { fill });
    put(per, `D${r}`, p.monthlySalary, money);
    put(per, `E${r}`, p.dailyHours, { fill, align: "center" });
    if (p.regime !== "MYPE") {
      put(per, `X${r}`, p.monthlyCost, { ...money, fill: SAT_COLORS.light });
      put(per, `Y${r}`, p.hourlyCost, { ...money, fill: SAT_COLORS.light });
      put(per, `Z${r}`, p.dailyCost, { ...money, fill: SAT_COLORS.light });
      note(per.getCell(`X${r}`), "Régimen general: costo calculado por el ERP (no usa los parámetros REMYPE de esta hoja).");
      return;
    }
    const R = `(D${r}+J${r})`;
    const t1 = p.overtimeTier1Hours;
    put(per, `F${r}`, { f: `IF(AND(E${r}>${P.ord},E${r}<=${P.ord}+${t1}),E${r}-${P.ord},IF(E${r}>${P.ord}+${t1},${t1},0))` }, { fill, fmt: "0.00" });
    put(per, `G${r}`, { f: `${R}*(1+${rate(p.overtimeTier1Factor, RD.ot1, "$F$7")})*F${r}*30/(30*${P.ord})` }, money);
    put(per, `H${r}`, { f: `IF(E${r}>${P.ord}+${t1},E${r}-(${P.ord}+${t1}),0)` }, { fill, fmt: "0.00" });
    put(per, `I${r}`, { f: `${R}*(1+${rate(p.overtimeTier2Factor, RD.ot2, "$H$7")})*H${r}*30/(30*${P.ord})` }, money);
    const afDefault = same(p.familyAllowance, data.params.remype.rmv * data.params.remype.familyAllowancePct);
    put(per, `J${r}`, afDefault ? { f: "$J$8" } : p.familyAllowance, money);
    put(per, `K${r}`, { f: `$K$8*D${r}/30` }, money);
    put(per, `L${r}`, { f: `${P.cts}*(${R}+${P.grati}*${R}/6)/12` }, money);
    put(per, `M${r}`, { f: `${P.grati}*(${R}/6)*(1+${rate(p.gratificationBonusRate, RD.bonif, P.bonif)})` }, money);
    put(per, `N${r}`, { f: `${R}*$N$8/30/12` }, money);
    const base = `(D${r}+G${r}+I${r}+J${r}+K${r})`;
    put(per, `O${r}`, { f: `${rate(p.essaludRate, RD.essalud, "$O$8")}*(D${r}+G${r}+I${r}+J${r}+K${r}+N${r})` }, money);
    put(per, `P${r}`, { f: `${rate(p.sctrPensionRate, RD.sctrP, "$P$8")}*${base}` }, money);
    put(per, `Q${r}`, { f: `${rate(p.sctrHealthRate, RD.sctrS, "$Q$8")}*${base}` }, money);
    put(per, `R${r}`, { f: `${rate(p.lifeInsuranceRate, RD.vida, "$R$8")}*${base}` }, money);
    put(per, `S${r}`, { f: `${rate(p.senatiRate, RD.senati, "$S$8")}*${base}` }, money);
    put(per, `T${r}`, p.eppMonthly, money);
    put(per, `U${r}`, same(p.eppSpecialMonthly, 0) ? { f: "$U$8" } : p.eppSpecialMonthly, money);
    put(per, `V${r}`, same(p.covidMonthly, 0) ? { f: "$V$8" } : p.covidMonthly, money);
    put(per, `W${r}`, same(p.medicalExamMonthly, RD.emo / 2) ? { f: "$W$8/2" } : p.medicalExamMonthly, money);
    put(per, `X${r}`, { f: ["D", "G", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W"].map((c) => `${c}${r}`).join("+") }, { ...money, fill: SAT_COLORS.light });
    put(per, `Y${r}`, { f: `X${r}/(30*E${r})` }, { ...money, fill: SAT_COLORS.light, bold: true });
    put(per, `Z${r}`, { f: `X${r}/30` }, { ...money, fill: SAT_COLORS.light, bold: true });
  });
  if (!data.personnel.length) put(per, `A${PER_FIRST}`, "Sin mano de obra en esta cotización.", { italic: true, color: MUTED });
  banner(per, `A${prm}:Z${prm}`, `PARÁMETROS – ${data.company.legalName} – PEQUEÑA EMPRESA REMYPE`);
  const rp = data.params.remype;
  const params: [string, number, string, string][] = [
    ["RMV vigente (S/)", rp.rmv, '"S/ "#,##0.00', "Remuneración mínima vital."],
    ["Asignación familiar (% de RMV)", rp.familyAllowancePct, "0%", "Ley 25129: 10 % de la RMV (solo trabajadores con hijos)."],
    ["CTS (1 = general, 0.5 = pequeña, 0 = micro)", rp.ctsFactor, "0.0", "Pequeña empresa REMYPE: 15 remuneraciones diarias por año."],
    ["Gratificaciones (1 = general, 0.5 = pequeña, 0 = micro)", rp.gratificationFactor, "0.0", "Media remuneración en julio y diciembre."],
    ["Bonif. extraordinaria grati (Ley 30334)", RD.bonif, "0%", "9 % sobre la gratificación."],
    ["Feriados por año (días)", rp.holidayDaysPerYear, "0", "Se prorratean por mes (columna K)."],
    ["Vacaciones por año (días)", rp.vacationDaysPerYear, "0", "Pequeña empresa: 15 días."],
    ["Jornada ordinaria (h/día)", rp.ordinaryHours, "0.00", "Las horas por encima generan sobretiempo (+25 % las 2 primeras, +35 % las siguientes)."],
  ];
  params.forEach(([label, v, fmt, hint], i) => {
    const r = prm + 1 + i;
    put(per, `A${r}`, label, { bold: true });
    put(per, `D${r}`, v, { fill: AMBER, fmt, bold: true, align: "center" });
    put(per, `E${r}`, hint, { color: MUTED, italic: true });
  });
  widths(per, { A: 8, B: 26, C: 12, D: 11, E: 9, F: 7, G: 9, H: 7, I: 9, J: 10, K: 9, L: 9, M: 9, N: 10, O: 9, P: 8, Q: 8, R: 8, S: 8, T: 8, U: 8, V: 8, W: 8, X: 11, Y: 10, Z: 10 });
  per.views = [{ state: "frozen", xSplit: 3, ySplit: 8, showGridLines: false }];

  // =============================================================== Materiales
  const mat = ws.mat;
  title(mat, "D", "LISTA DE MATERIALES", [companyLine, "Precios en S/ sin IGV  ·  Precio marginado = precio unitario × factor de margen"], data);
  put(mat, "A7", "MARGEN", HEAD);
  put(mat, "B7", data.params.materialFactor, { fill: AMBER, fmt: '0.00" ×"', bold: true, align: "center" });
  put(mat, "C7", data.params.materialMode === "FACTOR_UNICO" ? `(${data.params.materialFactor.toFixed(2)} = +${Math.round((data.params.materialFactor - 1) * 100)}% sobre costo)` : "Modo por tramos: cada material usa el factor de su tramo", { color: MUTED, italic: true });
  header(mat, 8, [["A", "ITEM"], ["B", "DESCRIPCIÓN"], ["C", "MARCA"], ["D", "MODELO"], ["E", "DISCIPLINA"], ["F", "CATEGORÍA"], ["G", "UNIDAD"], ["H", "PRECIO UNITARIO"], ["I", "PRECIO MARGINADO"], ["J", "FACTOR"]]);
  const MAT_FIRST = 9;
  const matRow = new Map<string, number>();
  data.materials.forEach((m, i) => {
    const r = MAT_FIRST + i;
    matRow.set(m.code, r);
    const fill = i % 2 ? ZEBRA : undefined;
    put(mat, `A${r}`, m.code, { fill, bold: true });
    put(mat, `B${r}`, m.name, { fill, wrap: true });
    put(mat, `C${r}`, m.brand ?? "", { fill });
    put(mat, `D${r}`, m.model ?? "", { fill });
    put(mat, `E${r}`, m.discipline, { fill });
    put(mat, `F${r}`, m.category ?? "", { fill });
    put(mat, `G${r}`, m.unit, { fill, align: "center" });
    put(mat, `H${r}`, m.baseCost, { fill, fmt: SOL });
    put(mat, `I${r}`, { f: `IF(H${r}="","",H${r}*${m.general ? "$B$7" : `J${r}`})` }, { fill: SAT_COLORS.light, fmt: SOL, bold: true });
    put(mat, `J${r}`, m.general ? { f: "$B$7" } : m.factor, { fill, fmt: '0.00" ×"', align: "center" });
  });
  const MAT_LAST = MAT_FIRST + Math.max(data.materials.length, 1) - 1;
  widths(mat, { A: 10, B: 44, C: 12, D: 12, E: 13, F: 13, G: 8, H: 13, I: 14, J: 8 });
  mat.views = [{ state: "frozen", ySplit: 8, showGridLines: false }];

  // =============================================================== Equipos
  const eq = ws.eq;
  title(eq, "C", "EQUIPOS Y HERRAMIENTAS", [companyLine, "Precios en S/ sin IGV  ·  hm = hora-máquina  ·  %m.o. = porcentaje de la mano de obra"], data);
  header(eq, 8, [["A", "ITEM"], ["B", "DESCRIPCIÓN"], ["C", "TIPO"], ["D", "DISCIPLINA"], ["E", "UNIDAD"], ["F", "PRECIO UNITARIO"]]);
  const EQ_FIRST = 9;
  const eqRow = new Map<string, number>();
  data.equipment.forEach((e, i) => {
    const r = EQ_FIRST + i;
    eqRow.set(e.code, r);
    const fill = i % 2 ? ZEBRA : undefined;
    put(eq, `A${r}`, e.code, { fill, bold: true });
    put(eq, `B${r}`, e.name, { fill, wrap: true });
    put(eq, `C${r}`, e.type, { fill });
    put(eq, `D${r}`, e.discipline, { fill });
    put(eq, `E${r}`, e.percent ? "%m.o." : e.unit, { fill, align: "center" });
    put(eq, `F${r}`, e.price, { fill, fmt: e.percent ? PCT : SOL });
  });
  const EQ_LAST = EQ_FIRST + Math.max(data.equipment.length, 1) - 1;
  widths(eq, { A: 10, B: 44, C: 16, D: 14, E: 9, F: 14 });
  eq.views = [{ state: "frozen", ySplit: 8, showGridLines: false }];

  // =============================================================== Subcontratos
  const sub = ws.sub;
  title(sub, "C", "SUBCONTRATOS", [companyLine, "Servicios ejecutados por terceros (costo directo)  ·  Precios en S/ sin IGV"], data);
  header(sub, 8, [["A", "ITEM"], ["B", "DESCRIPCIÓN"], ["C", "PROVEEDOR"], ["D", "DISCIPLINA"], ["E", "UNIDAD"], ["F", "PRECIO UNITARIO"]]);
  const SUB_FIRST = 9;
  const subRow = new Map<string, number>();
  data.subcontracts.forEach((s, i) => {
    const r = SUB_FIRST + i;
    subRow.set(s.code, r);
    const fill = i % 2 ? ZEBRA : undefined;
    put(sub, `A${r}`, s.code, { fill, bold: true });
    put(sub, `B${r}`, s.name, { fill, wrap: true });
    put(sub, `C${r}`, s.supplier ?? "", { fill });
    put(sub, `D${r}`, s.discipline, { fill });
    put(sub, `E${r}`, s.unit, { fill, align: "center" });
    put(sub, `F${r}`, s.price, { fill, fmt: SOL });
  });
  const SUB_LAST = SUB_FIRST + Math.max(data.subcontracts.length, 1) - 1;
  widths(sub, { A: 10, B: 44, C: 26, D: 14, E: 9, F: 14 });
  sub.views = [{ state: "frozen", ySplit: 8, showGridLines: false }];

  // =============================================================== Listas (oculta)
  const lst = ws.lst;
  for (const [c, t] of [["A1", "Personal"], ["B1", "Materiales"], ["C1", "Equipos"], ["D1", "Subcontratos"], ["F1", "Unidades"], ["Q1", "Total en letras"]] as const) put(lst, c, t, { bold: true });
  data.personnel.forEach((p, i) => put(lst, `A${2 + i}`, p.name));
  data.materials.forEach((m, i) => put(lst, `B${2 + i}`, m.name));
  data.equipment.forEach((e, i) => put(lst, `C${2 + i}`, e.name));
  data.subcontracts.forEach((s, i) => put(lst, `D${2 + i}`, s.name));
  const units = [...new Set([...data.materials.map((m) => m.unit), ...data.equipment.map((e) => e.unit), ...data.subcontracts.map((s) => s.unit), "hh", "hm", "und", "glb", "día", "mes"])].filter(Boolean);
  units.forEach((u, i) => put(lst, `F${2 + i}`, u));
  put(lst, "Q2", { f: `ROUND(${q(S.cot)}J${cotSub},2)` });
  put(lst, "Q3", `SON: ${data.amountInWords}`);
  put(lst, "R3", "Monto en letras al exportar (total sin IGV).", { italic: true, color: MUTED });
  const listRange = (col: string, n: number) => `${S.lst}!$${col}$2:$${col}$${Math.max(2, n + 1)}`;
  const uniqueNames = (rows: { name: string }[]) => new Set(rows.map((r) => r.name)).size === rows.length;

  // =============================================================== APU
  const apu = ws.apu;
  title(apu, "D", "ANÁLISIS DE PRECIOS UNITARIOS (APU)", [companyLine, "Elija cada recurso en la lista desplegable de «Descripción de recursos»: el código, la unidad y el precio salen solos."], data);
  put(apu, "A7", "JORNADA", HEAD);
  apu.mergeCells("A7:B7");
  put(apu, "C7", data.quote.dailyHours, { fill: AMBER, fmt: '0" horas"', bold: true, align: "center" });
  put(apu, "D7", "Cantidad M.O./Equipo = Cuadrilla × Jornada ÷ Rendimiento  ·  Herramientas (%m.o.) = % × subtotal de mano de obra  ·  Materiales = precio marginado", {
    color: MUTED,
    italic: true,
  });
  put(apu, "I5", { f: `HYPERLINK("#'${S.idx}'!A1","↗ Índice de partidas")` }, { color: SAT_COLORS.teal, bold: true });
  const JORNADA = "$C$7";
  const sections: { cat: SatCategory; label: string; sheet: string; first: number; last: number; codeCol: string; priceCol: string; unitCol: string; list: string; unique: boolean }[] = [
    { cat: "MANO_DE_OBRA", label: "Mano de obra", sheet: S.per, first: PER_FIRST, last: PER_LAST, codeCol: "A", priceCol: "Y", unitCol: "", list: listRange("A", data.personnel.length), unique: uniqueNames(data.personnel) },
    { cat: "MATERIAL", label: "Materiales", sheet: S.mat, first: MAT_FIRST, last: MAT_LAST, codeCol: "A", priceCol: "I", unitCol: "G", list: listRange("B", data.materials.length), unique: uniqueNames(data.materials) },
    { cat: "EQUIPO_HERRAMIENTA", label: "Equipos", sheet: S.eq, first: EQ_FIRST, last: EQ_LAST, codeCol: "A", priceCol: "F", unitCol: "E", list: listRange("C", data.equipment.length), unique: uniqueNames(data.equipment) },
    { cat: "SUBCONTRATO", label: "Subcontratos", sheet: S.sub, first: SUB_FIRST, last: SUB_LAST, codeCol: "A", priceCol: "F", unitCol: "E", list: listRange("D", data.subcontracts.length), unique: uniqueNames(data.subcontracts) },
  ];
  const catalogPrice = (cat: SatCategory, code: string): { row: number; price: number; name: string } | null => {
    if (cat === "MANO_DE_OBRA") {
      const r = perRow.get(code);
      const p = data.personnel.find((x) => x.code === code);
      return r && p ? { row: r, price: p.hourlyCost, name: p.name } : null;
    }
    if (cat === "MATERIAL") {
      const r = matRow.get(code);
      const m = data.materials.find((x) => x.code === code);
      return r && m ? { row: r, price: m.baseCost * m.factor, name: m.name } : null;
    }
    if (cat === "EQUIPO_HERRAMIENTA") {
      const r = eqRow.get(code);
      const e = data.equipment.find((x) => x.code === code);
      return r && e ? { row: r, price: e.price, name: e.name } : null;
    }
    const r = subRow.get(code);
    const s = data.subcontracts.find((x) => x.code === code);
    return r && s ? { row: r, price: s.price, name: s.name } : null;
  };

  let row = 9;
  const blocks: { item: SatItem; apuCode: string; header: number }[] = [];
  let apuSeq = 0;
  for (const item of data.items) {
    if (item.kind !== "PARTIDA" || !item.apu) continue;
    const a = item.apu;
    const apuCode = `AP-${String(++apuSeq).padStart(3, "0")}`;
    const h = row;
    blocks.push({ item, apuCode, header: h });
    const qtyRef = `${q(S.cot)}$H$${cotRow.get(item)!}`;
    put(apu, `A${h}`, "Partida", HEAD);
    put(apu, `B${h}`, apuCode, { fill: INPUT, bold: true });
    apu.mergeCells(`C${h}:I${h}`);
    put(apu, `C${h}`, item.description, { fill: INPUT, bold: true, wrap: true });
    put(apu, `J${h}`, `Ítem ${item.code}`, { fill: INPUT, color: MUTED, align: "center" });
    put(apu, `K${h}`, "Costo directo", HEAD);
    apu.getRow(h).height = Math.min(48, 15 + Math.floor(item.description.length / 70) * 12);
    // Rendimientos y jornada del bloque
    const rr = h + 1;
    put(apu, `A${rr}`, "Rendimiento", { fill: SAT_COLORS.light, bold: true });
    put(apu, `B${rr}`, `${item.unit ?? "und"}/día`, { fill: INPUT, align: "center" });
    put(apu, `C${rr}`, "M.O.", { fill: SAT_COLORS.light, bold: true, align: "center" });
    put(apu, `D${rr}`, a.dailyOutput, { fill: INPUT, fmt: "0.00", align: "center" });
    put(apu, `E${rr}`, "E.Q.", { fill: SAT_COLORS.light, bold: true, align: "center" });
    put(apu, `F${rr}`, a.equipmentDailyOutput == null ? { f: `D${rr}` } : a.equipmentDailyOutput, { fill: INPUT, fmt: "0.00", align: "center" });
    put(apu, `G${rr}`, "Jornada", { fill: SAT_COLORS.light, bold: true, align: "center" });
    put(apu, `H${rr}`, a.dailyHours == null ? { f: JORNADA } : a.dailyHours, { fill: INPUT, fmt: '0.00" h"', align: "center" });
    put(apu, `J${rr}`, { f: `HYPERLINK("#'${S.idx}'!A1","↑ Índice")` }, { color: SAT_COLORS.teal, align: "center" });
    const cols = h + 2;
    header(apu, cols, [["A", "Código"], ["B", "Descripción de recursos"], ["G", "Unidad"], ["H", "Cuadrilla"], ["I", "Cantidad"], ["J", "Precio"], ["K", "Costo"], ["L", "Parcial"], ["Q", "Cant. total"]], SUBHEAD);
    apu.mergeCells(`B${cols}:F${cols}`);
    row = cols + 1;
    const subtotalCell = new Map<SatCategory, string>();
    const nonPctPartials = new Map<SatCategory, string[]>();
    const pending: { r: number; line: SatApuLine }[] = [];
    for (const sec of sections) {
      const lines = a.lines.filter((l) => l.category === sec.cat);
      if (!lines.length) continue;
      const hdr = row++;
      put(apu, `B${hdr}`, sec.label, { bold: true, color: SAT_COLORS.teal });
      subtotalCell.set(sec.cat, `L${hdr}`);
      const partials: string[] = [];
      const first = row;
      for (const line of lines) {
        const r = row++;
        apu.mergeCells(`B${r}:F${r}`);
        const desc = put(apu, `B${r}`, line.name, { fill: INPUT, wrap: true });
        const cat = catalogPrice(line.category, line.code);
        const range = (col: string) => `${q(sec.sheet)}$${col}$${sec.first}:$${col}$${sec.last}`;
        // Recurso elegido por nombre (lista desplegable): el código sale de la hoja del recurso
        if (cat && sec.unique && cat.name === line.name) {
          put(apu, `A${r}`, { f: `IFERROR(INDEX(${range(sec.codeCol)},MATCH(B${r},${range("B")},0)),"⚠")` }, { bold: true });
          desc.dataValidation = { type: "list", allowBlank: true, formulae: [sec.list] };
        } else {
          put(apu, `A${r}`, line.code, { bold: true });
        }
        // Unidad
        if (line.mode === "PORCENTAJE") put(apu, `G${r}`, line.percentBase && line.percentBase !== "MANO_DE_OBRA" ? `%${line.percentBase.slice(0, 3).toLowerCase()}` : "%m.o.", { align: "center" });
        else if (sec.cat === "MANO_DE_OBRA") put(apu, `G${r}`, { f: `IF(A${r}="","","hh")` }, { align: "center" });
        else if (cat && sec.unitCol) put(apu, `G${r}`, { f: `IF(A${r}="","",IFERROR(INDEX(${range(sec.unitCol)},MATCH(A${r},${range("A")},0))&"",""))` }, { align: "center" });
        else put(apu, `G${r}`, line.unit, { align: "center" });
        // Precio: vinculado a la hoja del recurso o congelado
        const priceStyle: Style = { fmt: line.mode === "PORCENTAJE" ? PCT : SOL };
        if (line.mode === "PORCENTAJE") {
          const pct = line.percent ?? 0;
          if (cat && same(cat.price, pct)) put(apu, `J${r}`, { f: `IF(A${r}="","",IFERROR(N(INDEX(${range(sec.priceCol)},MATCH(A${r},${range("A")},0))),0))` }, priceStyle);
          else put(apu, `J${r}`, pct, priceStyle);
        } else if (cat && same(cat.price, line.price)) {
          put(apu, `J${r}`, { f: `IF(A${r}="","",IFERROR(N(INDEX(${range(sec.priceCol)},MATCH(A${r},${range("A")},0))),0))` }, priceStyle);
        } else {
          const c = put(apu, `J${r}`, line.price, { ...priceStyle, color: SAT_COLORS.brown });
          note(c, cat ? `Precio congelado en la cotización (S/ ${line.price}). El maestro hoy da S/ ${r2(cat.price * 10000) / 10000}.` : "Precio congelado en la cotización.");
        }
        // Cantidad
        if (line.mode === "CUADRILLA") {
          put(apu, `H${r}`, line.crew ?? 0, { fill: INPUT, fmt: "0.00", align: "center" });
          const out = sec.cat === "EQUIPO_HERRAMIENTA" ? `$F$${rr}` : `$D$${rr}`;
          put(apu, `I${r}`, { f: `IF(N(${out})=0,0,N(H${r})*$H$${rr}/${out})` }, { fmt: "#,##0.0000" });
          put(apu, `K${r}`, { f: `N(H${r})*J${r}` }, { fmt: SOL });
        } else if (line.mode === "CANTIDAD_FIJA") {
          const qty = line.quantity ?? 0;
          put(apu, `I${r}`, line.wastePct ? { f: `${qty}*(1+${line.wastePct})` } : qty, { fill: INPUT, fmt: "#,##0.0000" });
          if (line.wastePct) note(apu.getCell(`I${r}`), `Incluye ${r2(line.wastePct * 10000) / 100} % de desperdicio.`);
        }
        if (line.mode === "PORCENTAJE") {
          pending.push({ r, line });
        } else {
          put(apu, `L${r}`, { f: `N(I${r})*N(J${r})` }, { fmt: SOL });
          put(apu, `Q${r}`, { f: `IF(A${r}="",0,N(I${r})*${qtyRef})` }, { fmt: "#,##0.00", color: MUTED });
          partials.push(`L${r}`);
        }
      }
      nonPctPartials.set(sec.cat, partials);
      put(apu, `L${hdr}`, { f: `SUM(L${first}:L${row - 1})` }, { fmt: SOL, bold: true, color: SAT_COLORS.teal });
    }
    // Porcentajes: % × suma de los parciales (no porcentuales) de la categoría base
    for (const { r, line } of pending) {
      const base = nonPctPartials.get(line.percentBase ?? "MANO_DE_OBRA") ?? [];
      put(apu, `L${r}`, { f: base.length ? `N(J${r})*(${base.join("+")})` : "0" }, { fmt: SOL });
    }
    put(apu, `L${h}`, { f: [...subtotalCell.values()].join("+") || "0" }, { ...HEAD, fmt: SOL, align: undefined });
    row += 1; // fila en blanco entre bloques
  }
  const APU_LAST = Math.max(row, 10);
  if (!blocks.length) put(apu, "A9", "La cotización no tiene partidas con APU (solo precios directos).", { italic: true, color: MUTED });
  widths(apu, { A: 10, B: 14, C: 9, D: 9, E: 9, F: 9, G: 9, H: 10, I: 11, J: 12, K: 12, L: 13, M: 2, N: 2, O: 2, P: 2, Q: 11 });
  apu.views = [{ state: "frozen", ySplit: 7, showGridLines: false }];

  // =============================================================== Índice APU
  const idx = ws.idx;
  put(idx, "A1", "ÍNDICE DE PARTIDAS – APU", { bold: true, size: 17, color: SAT_COLORS.teal });
  put(idx, "A2", `${data.company.legalName}  ·  Haga clic en «Ir ›» para saltar al análisis de cada partida.`, { color: MUTED });
  header(idx, 5, [["A", "N°"], ["B", "PARTIDA"], ["C", "DESCRIPCIÓN"], ["D", "COSTO DIRECTO"], ["E", "IR A"], ["F", "ÍTEM"], ["G", "UND."]]);
  const idxRow = new Map<SatItem, number>();
  blocks.forEach((b, i) => {
    const r = 6 + i;
    idxRow.set(b.item, r);
    const fill = i % 2 ? ZEBRA : undefined;
    put(idx, `A${r}`, i + 1, { fill, align: "center" });
    put(idx, `B${r}`, { f: `${q(S.apu)}B${b.header}` }, { fill, bold: true });
    put(idx, `C${r}`, { f: `${q(S.apu)}C${b.header}` }, { fill, wrap: true });
    put(idx, `D${r}`, { f: `${q(S.apu)}L${b.header}` }, { fill, fmt: SOL });
    put(idx, `E${r}`, { f: `HYPERLINK("#'${S.apu}'!A${b.header}","Ir ›")` }, { fill, color: SAT_COLORS.teal, bold: true, align: "center" });
    put(idx, `F${r}`, b.item.code, { fill, align: "center" });
    put(idx, `G${r}`, b.item.unit ?? "und", { fill, align: "center" });
  });
  widths(idx, { A: 6, B: 10, C: 60, D: 15, E: 8, F: 11, G: 7 });
  idx.views = [{ state: "frozen", ySplit: 5, showGridLines: false }];

  // =============================================================== Gastos Generales
  const gg = ws.gg;
  title(gg, "C", "GASTOS GENERALES", [companyLine, "Parcial = Cantidad × Incidencia × Tiempo × Precio unitario  ·  Precios en S/ sin IGV  ·  Celdas amarillas = parámetros"], data);
  put(gg, "A7", "PLAZO DE EJECUCIÓN (días)", HEAD);
  gg.mergeCells("A7:B7");
  put(gg, "C7", data.quote.executionDays, { fill: AMBER, fmt: '0" días"', bold: true, align: "center" });
  put(gg, "E7", "Se usa como TIEMPO en las partidas por día (viáticos, mobiliario, personal de obra).", { color: MUTED, italic: true });
  put(gg, "A8", "TIPO DE CAMBIO (S/ por US$)", HEAD);
  gg.mergeCells("A8:B8");
  put(gg, "C8", usd ? (data.quote.exchangeRate ?? 1) : 1, { fill: AMBER, fmt: "0.000", bold: true, align: "center" });
  put(gg, "E8", usd ? "Tipo de cambio de la cotización: los precios base están en soles." : "Cotización en soles (tipo de cambio 1).", { color: MUTED, italic: true });
  put(gg, "A9", "% GG EXIGIDO POR EL CLIENTE", HEAD);
  gg.mergeCells("A9:B9");
  put(gg, "C9", { f: `IF(${q(S.cot)}I${cotGg}="","(GG real)",${q(S.cot)}I${cotGg})` }, { fill: AMBER, fmt: PCT, bold: true, align: "center" });
  put(gg, "E9", "Se define en la hoja Cotización. Vacía = GG real; con un % la diferencia se reparte en los precios unitarios y el total no cambia.", {
    color: MUTED,
    italic: true,
  });
  header(gg, 10, [["A", "ITEM"], ["B", "DESCRIPCIÓN"], ["C", "UNIDAD"], ["D", "CANTIDAD"], ["E", "INCIDENCIA"], ["F", "TIEMPO"], ["G", ""], ["H", "PRECIO UNITARIO"], ["I", "PRECIO PARCIAL"], ["J", "OBSERVACIÓN"], ["K", "COD. PERSONAL"], ["L", "HH"]]);
  let gr = 11;
  const ggRowById = new Map<string, number>();
  const natureTotals: Record<"VARIABLE" | "FIJO", string | null> = { VARIABLE: null, FIJO: null };
  const timeUnit = (b: SatOverheadRow["basis"]) => (b === "MESES" ? "mes" : b === "GLOBAL" ? "glb" : "día");
  const writeNature = (nature: "VARIABLE" | "FIJO", n: number, label: string) => {
    const rows = data.params.ggMode === "PORCENTAJE" ? [] : data.overhead.filter((o) => o.nature === nature);
    banner(gg, `A${gr}:L${gr}`, `${n}.00   ${label}`, SAT_COLORS.brown);
    gr++;
    const groups = [...new Set(rows.map((o) => o.groupLabel))];
    const totals: string[] = [];
    groups.forEach((g, gi) => {
      const code = `${String(n).padStart(2, "0")}.${String(gi + 1).padStart(2, "0")}`;
      put(gg, `A${gr}`, `${code}.00`, { fill: SAT_COLORS.light, bold: true });
      gg.mergeCells(`B${gr}:L${gr}`);
      put(gg, `B${gr}`, g.toUpperCase(), { fill: SAT_COLORS.light, bold: true });
      gr++;
      const first = gr;
      rows
        .filter((o) => o.groupLabel === g)
        .forEach((o, i) => {
          const r = gr++;
          ggRowById.set(o.id, r);
          const fill = i % 2 ? ZEBRA : undefined;
          put(gg, `A${r}`, `${code}.${String(i + 1).padStart(2, "0")}`, { fill });
          put(gg, `B${r}`, o.description, { fill, wrap: true });
          put(gg, `C${r}`, o.unit, { fill, align: "center" });
          put(gg, `D${r}`, o.quantity, { fill, fmt: "0.00", align: "center" });
          put(gg, `E${r}`, o.participation, { fill, fmt: PCT, align: "center" });
          put(gg, `F${r}`, o.basis === "DIAS_PLAZO" ? { f: "$C$7" } : o.duration, { fill, fmt: "0.##", align: "center" });
          put(gg, `G${r}`, timeUnit(o.basis), { fill, align: "center" });
          const pr = o.laborCode ? perRow.get(o.laborCode) : undefined;
          const person = o.laborCode ? data.personnel.find((p) => p.code === o.laborCode) : undefined;
          if (pr && person && same(person.dailyCost, o.unitCost)) put(gg, `H${r}`, { f: `${q(S.per)}$Z$${pr}` }, { fill, fmt: SOL, color: SAT_COLORS.teal });
          else put(gg, `H${r}`, o.unitCost, { fill, fmt: SOL });
          put(gg, `I${r}`, { f: `D${r}*E${r}*F${r}*N(H${r})` }, { fill: SAT_COLORS.light, fmt: SOL });
          const obs = [o.isSupervision && "Supervisión", pr && `Costo diario desde hoja Personal (${o.laborCode})`].filter(Boolean).join(" · ");
          put(gg, `J${r}`, obs, { fill, color: MUTED });
          if (pr) {
            put(gg, `K${r}`, { f: `${q(S.per)}$A$${pr}` }, { color: MUTED });
            if (o.basis === "DIAS_PLAZO" || o.basis === "DIAS_HABILES") put(gg, `L${r}`, { f: `IF(K${r}="",0,D${r}*E${r}*N(F${r})*${q(S.apu)}${JORNADA})` }, { fmt: "#,##0.00", color: MUTED });
          }
        });
      const t = gr++;
      put(gg, `F${t}`, `TOTAL ${code}`, { bold: true, align: "right" });
      gg.mergeCells(`F${t}:H${t}`);
      put(gg, `I${t}`, { f: `SUM(I${first}:I${t - 1})` }, { ...HEAD, fmt: SOL });
      totals.push(`I${t}`);
      gr++;
    });
    if (data.params.ggMode === "PORCENTAJE" && nature === "VARIABLE") {
      const r = gr++;
      put(gg, `A${r}`, "01.01.01");
      put(gg, `B${r}`, "Gastos generales (% del costo directo)");
      put(gg, `C${r}`, "glb", { align: "center" });
      put(gg, `D${r}`, 1, { fmt: "0.00", align: "center" });
      put(gg, `E${r}`, data.params.ggPercent, { fmt: PCT, align: "center" });
      put(gg, `F${r}`, 1, { align: "center" });
      put(gg, `G${r}`, "glb", { align: "center" });
      put(gg, `H${r}`, { f: `${q(S.cot)}$K$${cotCd}` }, { fmt: SOL });
      put(gg, `I${r}`, { f: `D${r}*E${r}*F${r}*N(H${r})` }, { fill: SAT_COLORS.light, fmt: SOL });
      totals.push(`I${r}`);
      gr++;
    }
    const t = gr++;
    put(gg, `A${t}`, `TOTAL GASTOS GENERALES ${nature === "VARIABLE" ? "VARIABLES" : "FIJOS"}`, { bold: true });
    put(gg, `I${t}`, { f: totals.length ? totals.join("+") : "0" }, { bold: true, color: WHITE, fill: SAT_COLORS.brown, fmt: SOL });
    natureTotals[nature] = `I${t}`;
    gr++;
  };
  writeNature("VARIABLE", 1, "GASTOS GENERALES VARIABLES  (dependen del plazo de la obra)");
  writeNature("FIJO", 2, "GASTOS GENERALES FIJOS  (no dependen del plazo)");
  const ggTotal = gr;
  put(gg, `A${ggTotal}`, "TOTAL GASTOS GENERALES", { ...HEAD, align: "left" });
  gg.mergeCells(`A${ggTotal}:H${ggTotal}`);
  put(gg, `I${ggTotal}`, { f: `${natureTotals.VARIABLE}+${natureTotals.FIJO}` }, { ...HEAD, fmt: SOL });
  if (usd) put(gg, `J${ggTotal}`, { f: `I${ggTotal}/$C$8` }, { fmt: moneyFmt("US$"), bold: true });
  // Resumen del costo real
  const rs = ggTotal + 3;
  banner(gg, `A${rs}:J${rs}`, "RESUMEN DEL PRESUPUESTO (COSTO REAL EN SOLES)");
  const util = rs + 4;
  const summaryRows: [string, Value, string, Style?][] = [
    ["COSTO DIRECTO (metrado × APU, en soles)", { f: `${q(S.cot)}$K$${cotCd}` }, SOL, { fill: SAT_COLORS.light }],
    ["Gastos generales", { f: `I${ggTotal}` }, SOL],
    ["   % Gastos generales / CD", { f: `IFERROR(H${rs + 2}/H${rs + 1},0)` }, PCT],
    ["Utilidad (% del CD)", data.params.utilityPct, PCT, { fill: AMBER, bold: true }],
    ["Utilidad", { f: `H${rs + 1}*H${util}` }, SOL],
    ["TOTAL SIN IGV", { f: `H${rs + 1}+H${rs + 2}+H${rs + 5}` }, SOL, { fill: SAT_COLORS.light, bold: true }],
  ];
  summaryRows.forEach(([label, v, fmt, s], i) => {
    const r = rs + 1 + i;
    put(gg, `A${r}`, label, { bold: i === 5 });
    gg.mergeCells(`A${r}:G${r}`);
    put(gg, `H${r}`, v, { fmt, ...s });
  });
  if (usd) {
    put(gg, `A${rs + 7}`, "TOTAL SIN IGV (US$)");
    gg.mergeCells(`A${rs + 7}:G${rs + 7}`);
    put(gg, `H${rs + 7}`, { f: `H${rs + 6}/$C$8` }, { fmt: moneyFmt("US$"), fill: SAT_COLORS.light });
  }
  widths(gg, { A: 10, B: 40, C: 8, D: 10, E: 11, F: 8, G: 6, H: 14, I: 15, J: 30, K: 10, L: 9 });
  gg.views = [{ state: "frozen", ySplit: 10, showGridLines: false }];
  const GG_LAST = gr + 12;

  // =============================================================== Cotización
  const cot = ws.cot;
  put(cot, "D1", "COTIZACIÓN", { bold: true, size: 22, color: SAT_COLORS.teal });
  const kv = (r: number, label: string, v: Value, fmt?: string) => {
    put(cot, `H${r}`, label, { bold: true, size: 8, color: WHITE, fill: SAT_COLORS.teal, align: "right", border: "topbottom" });
    cot.mergeCells(`I${r}:J${r}`);
    put(cot, `I${r}`, v, { bold: true, size: 10, fill: SAT_COLORS.light, align: "center", fmt, border: "topbottom" });
  };
  kv(1, "N° COTIZACIÓN", `${data.quote.code} Rev ${data.quote.revision}`, "@");
  kv(2, "FECHA", new Date(`${data.quote.quoteDate}T00:00:00Z`), "dd/mm/yyyy");
  const validityRow = 0; // se fija abajo (condiciones comerciales)
  void validityRow;
  kv(4, "MONEDA", usd ? "Dólares" : "Soles");
  put(cot, "D3", companyLine, { bold: true, color: SAT_COLORS.brown });
  put(cot, "D4", [data.company.phone && `Cel. ${data.company.phone}`, data.company.email, data.company.website].filter(Boolean).join("  ·  "), { color: MUTED });
  const party: [string, string | null][] = [
    ["Señores", data.quote.clientName],
    ["RUC", data.quote.clientRuc],
    ["Atención", data.quote.contact],
    ["Proyecto / Obra", data.quote.title],
    ["Ubicación", data.quote.location],
    ["Referencia", `${data.quote.code} Rev ${data.quote.revision}`],
  ];
  party.forEach(([k, v], i) => {
    const r = 7 + i;
    put(cot, `A${r}`, k, { bold: true, color: SAT_COLORS.teal });
    cot.mergeCells(`C${r}:F${r}`);
    put(cot, `C${r}`, v ?? "", { bold: i === 0, border: "bottom", wrap: true });
  });
  put(cot, "H7", { f: `IF($I$4="Dólares","Tipo de cambio:","")` }, { bold: true, color: SAT_COLORS.teal, align: "right" });
  put(cot, "J7", { f: `IF($I$4="Dólares",${q(S.gg)}$C$8,"")` }, { fmt: '"S/ "0.000', bold: true });
  cot.mergeCells("A14:J15");
  put(
    cot,
    "A14",
    `De nuestra consideración:\nPor medio de la presente, ${data.company.legalName} tiene el agrado de presentarles nuestra propuesta económica para la ejecución de los trabajos indicados, de acuerdo con el siguiente detalle:`,
    { wrap: true, valign: "top" },
  );
  cot.getRow(14).height = 18;
  cot.getRow(15).height = 18;
  put(cot, "A17", { f: `"PRESUPUESTO – EXPRESADO EN "&IF($I$4="Dólares","DÓLARES AMERICANOS (US$)","SOLES (S/)")&" – NO INCLUYE IGV"` }, { bold: true, color: SAT_COLORS.brown });
  header(cot, 19, [["A", "ÍTEM"], ["B", "PARTIDA"], ["C", "DESCRIPCIÓN"], ["G", "UND."], ["H", "CANTIDAD"], ["I", "PRECIO UNITARIO"], ["J", "PARCIAL"]]);
  cot.mergeCells("C19:F19");
  put(cot, "K19", "Costo S/", { size: 8, italic: true, color: MUTED, align: "center" });
  put(cot, "L19", "C.U. S/", { size: 8, italic: true, color: MUTED, align: "center" });
  const blockByItem = new Map(blocks.map((b) => [b.item, b]));
  for (const item of data.items) {
    const r = cotRow.get(item)!;
    cot.mergeCells(`C${r}:F${r}`);
    if (item.kind === "TITULO") {
      put(cot, `A${r}`, item.code, { bold: true, color: SAT_COLORS.teal, fill: SAT_COLORS.light });
      put(cot, `B${r}`, "", { fill: SAT_COLORS.light });
      put(cot, `C${r}`, item.description.toUpperCase(), { bold: true, color: SAT_COLORS.teal, fill: SAT_COLORS.light, wrap: true });
      for (const c of ["G", "H", "I", "J"]) put(cot, `${c}${r}`, "", { fill: SAT_COLORS.light });
      continue;
    }
    const b = blockByItem.get(item);
    put(cot, `A${r}`, item.code, { align: "center" });
    put(cot, `B${r}`, b ? b.apuCode : "Directo", { align: "center", color: b ? SAT_COLORS.ink : MUTED, italic: !b });
    put(cot, `C${r}`, item.description, { wrap: true });
    put(cot, `G${r}`, item.unit ?? "", { align: "center" });
    put(cot, `H${r}`, item.quantity, { fmt: QTY, align: "center" });
    const ir = idxRow.get(item);
    put(cot, `L${r}`, ir ? { f: `${q(S.idx)}$D$${ir}` } : (item.directCost ?? 0), { size: 8, color: MUTED, fmt: "#,##0.0000" });
    put(cot, `I${r}`, { f: `IF(C${r}="","",ROUND(N(L${r})*${K_FACTOR}/${TC},2))` }, { fmt: OFFER, align: "center" });
    put(cot, `J${r}`, { f: `IF(C${r}="","",ROUND(N(H${r})*I${r},2))` }, { fmt: OFFER, bold: true, align: "center" });
    put(cot, `K${r}`, { f: `IF(C${r}="",0,N(H${r})*N(L${r}))` }, { size: 8, color: MUTED, fmt: SOL });
    cot.getRow(r).height = Math.min(48, 14 + Math.floor(item.description.length / 60) * 11);
  }
  const totalLine = (r: number, label: Value, j: Value, opts: { i?: Value; iFmt?: string; strong?: boolean } = {}) => {
    cot.mergeCells(`F${r}:H${r}`);
    put(cot, `F${r}`, label, opts.strong ? { bold: true, size: 11, color: WHITE, fill: SAT_COLORS.teal, align: "right" } : { bold: true, color: SAT_COLORS.teal, align: "right", border: "bottom" });
    if (opts.i !== undefined) put(cot, `I${r}`, opts.i, { italic: true, color: MUTED, fmt: opts.iFmt ?? PCT, align: "center", border: "bottom" });
    put(cot, `J${r}`, j, opts.strong ? { bold: true, size: 11, color: WHITE, fill: SAT_COLORS.teal, fmt: OFFER } : { bold: true, size: 10, fmt: OFFER, border: "bottom" });
  };
  totalLine(cotCd, "COSTO DIRECTO", { f: `ROUND(SUM(J${COT_FIRST}:J${COT_LAST}),2)` });
  put(cot, `K${cotCd}`, { f: `SUM(K${COT_FIRST}:K${COT_LAST})` }, { size: 8, color: MUTED, fmt: SOL });
  totalLine(
    cotGg,
    { f: `IF($I$${cotGg}="","GASTOS GENERALES ("&ROUND(IFERROR(K${cotGg}/K${cotCd},0)*100,2)&"%)","GASTOS GENERALES")` },
    { f: `IF(K${cotCd}=0,0,IF($I$${cotGg}="",ROUND(${q(S.gg)}$I$${ggTotal}/${TC},2),ROUND(J${cotCd}*$I$${cotGg},2)))` },
    { i: data.params.ggRequiredPct ?? null },
  );
  note(cot.getCell(`I${cotGg}`), "% GG exigido por el cliente. Vacío = se oferta el GG real; con un % la diferencia se reparte en los precios unitarios (factor k) y el total no cambia.");
  put(cot, `K${cotGg}`, { f: `${q(S.gg)}$I$${ggTotal}` }, { size: 8, color: MUTED, fmt: SOL });
  totalLine(cotUt, "UTILIDAD", { f: `ROUND(J${cotCd}*${q(S.gg)}$H$${util},2)` }, { i: { f: `${q(S.gg)}$H$${util}` } });
  put(cot, `K${cotUt}`, { f: `IF(OR($I$${cotGg}="",K${cotCd}=0),1,(K${cotCd}+K${cotGg}+K${cotCd}*${q(S.gg)}$H$${util})/((1+$I$${cotGg}+${q(S.gg)}$H$${util})*K${cotCd}))` }, {
    size: 8,
    color: MUTED,
    fmt: "0.000000",
  });
  note(cot.getCell(`K${cotUt}`), "Factor k = (CD + GG + CD·u) ÷ ((1 + % GG exigido + u) · CD). Multiplica el costo unitario de cada partida.");
  put(cot, `L${cotUt}`, "← factor k", { size: 8, italic: true, color: MUTED });
  if (cotDisc) totalLine(cotDisc, "DESCUENTO", { f: `-ROUND((J${cotCd}+J${cotGg}+J${cotUt})*$I$${cotDisc},2)` }, { i: data.params.discountPct });
  const parts = [`J${cotCd}`, `J${cotGg}`, `J${cotUt}`, ...(cotDisc ? [`J${cotDisc}`] : [])];
  totalLine(cotSub, "TOTAL (SIN IGV)", { f: `ROUND(${parts.join("+")},2)` }, { strong: !cotIgv });
  if (cotIgv) {
    totalLine(cotIgv, `IGV (${r2(data.params.igvRate * 100)}%)`, { f: `ROUND(J${cotSub}*$I$${cotIgv},2)` }, { i: data.params.igvRate });
    totalLine(cotTot, "TOTAL (INCLUIDO IGV)", { f: `ROUND(J${cotSub}+J${cotIgv},2)` }, { strong: true });
  }
  let cr = cotTot + 1;
  cot.mergeCells(`A${cr}:J${cr}`);
  put(cot, `A${cr}`, { f: `"Los precios no incluyen IGV (${r2(data.params.igvRate * 100)}%). Monto en "&IF($I$4="Dólares","dólares americanos","soles")&"."` }, { italic: true, color: MUTED });
  cr++;
  cot.mergeCells(`A${cr}:J${cr}`);
  put(cot, `A${cr}`, { f: `${S.lst}!$Q$3` }, { bold: true, color: SAT_COLORS.brown, fill: SAT_COLORS.light, indent: 1 });
  cr += 2;
  const textBlock = (label: string, text: string | null) => {
    if (!text?.trim()) return;
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    lines.forEach((l, i) => {
      if (i === 0) put(cot, `A${cr}`, label, { bold: true, color: SAT_COLORS.teal, valign: "top" });
      cot.mergeCells(`C${cr}:J${cr}`);
      put(cot, `C${cr}`, /^[•\-–]/.test(l) ? l : `•  ${l}`, { wrap: true });
      cot.getRow(cr).height = Math.min(45, 14 + Math.floor(l.length / 95) * 11);
      cr++;
    });
  };
  const t = data.quote.terms;
  if (t.scope?.trim() || t.exclusions?.trim()) {
    banner(cot, `A${cr}:J${cr}`, "ALCANCE DEL SERVICIO");
    cr++;
    textBlock("Incluye", t.scope);
    textBlock("No incluye", t.exclusions);
    cr++;
  }
  banner(cot, `A${cr}:J${cr}`, "CONDICIONES COMERCIALES");
  cr++;
  const cond = (label: string, v: Value, fmt?: string, tail?: string) => {
    put(cot, `A${cr}`, label, { bold: true, color: SAT_COLORS.teal, border: "bottom" });
    cot.mergeCells(`A${cr}:C${cr}`);
    if (tail != null) {
      put(cot, `D${cr}`, v, { fmt, border: "bottom", align: "left" });
      cot.mergeCells(`E${cr}:J${cr}`);
      put(cot, `E${cr}`, tail, { border: "bottom" });
    } else {
      cot.mergeCells(`D${cr}:J${cr}`);
      put(cot, `D${cr}`, v, { fmt, border: "bottom", wrap: true });
    }
    cr++;
  };
  if (t.paymentTerms?.trim()) cond("Forma de pago", t.paymentTerms);
  cond("Plazo de ejecución", { f: `${q(S.gg)}$C$7&" días calendario${t.deliveryTerms?.trim() ? `. ${t.deliveryTerms.replace(/"/g, "'")}` : ", contados desde la recepción de la orden de compra."}"` });
  cond("Lugar de trabajo", data.quote.location || "(indicar)");
  const validity = cr;
  const until = new Date(Date.parse(`${data.quote.quoteDate}T00:00:00Z`) + data.quote.validityDays * 86_400_000);
  cond("Validez de la oferta", data.quote.validityDays, '0" días"', ` calendario, hasta el ${until.toISOString().slice(8, 10)}/${until.toISOString().slice(5, 7)}/${until.toISOString().slice(0, 4)}.`);
  kv(3, "VÁLIDA HASTA", { f: `I2+N(D${validity})` }, "dd/mm/yyyy");
  if (t.warrantyTerms?.trim()) cond("Garantía", t.warrantyTerms);
  if (t.notes?.trim()) cond("Observaciones", t.notes);
  cr++;
  put(cot, `A${cr++}`, "Quedamos atentos a sus consultas.");
  put(cot, `A${cr++}`, "Atentamente,");
  cr++;
  if (data.quote.owner) {
    put(cot, `A${cr++}`, "CONTACTO COMERCIAL", { bold: true, color: SAT_COLORS.teal });
    const contact: [string, string][] = [
      ["Elaborado por", data.quote.owner.name],
      ["Cargo", data.quote.owner.title ?? ""],
      ["Celular", data.company.phone],
      ["Correo", data.company.email],
    ];
    for (const [k, v] of contact) {
      if (!v) continue;
      put(cot, `A${cr}`, k, { bold: true });
      put(cot, `C${cr}`, v);
      cr++;
    }
  }
  widths(cot, { A: 9, B: 9, C: 12, D: 12, E: 12, F: 12, G: 7, H: 10, I: 13, J: 14, K: 12, L: 11 });
  cot.views = [{ showGridLines: false }];
  cot.pageSetup = { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printArea: `A1:J${cr}`, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } };

  // =============================================================== Requerimiento
  const req = ws.req;
  put(req, "D1", "REQUERIMIENTO DE RECURSOS", { bold: true, size: 17, color: SAT_COLORS.teal });
  const rkv = (r: number, label: string, v: Value, fmt?: string) => {
    put(req, `H${r}`, label, { bold: true, size: 8, color: WHITE, fill: SAT_COLORS.teal, align: "right" });
    req.mergeCells(`I${r}:J${r}`);
    put(req, `I${r}`, v, { bold: true, fill: SAT_COLORS.light, align: "center", fmt });
  };
  rkv(1, "N° REQUERIMIENTO", data.requirement.number, "@");
  rkv(2, "FECHA", new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`), "dd/mm/yyyy");
  rkv(3, "FECHA REQUERIDA", data.quote.startDate ? new Date(`${data.quote.startDate}T00:00:00Z`) : "", "dd/mm/yyyy");
  rkv(4, "COTIZACIÓN", { f: `${q(S.cot)}I1` }, "@");
  put(req, "D3", companyLine, { bold: true, color: SAT_COLORS.brown });
  put(req, "D4", "Para: ALMACÉN / LOGÍSTICA", { color: MUTED });
  const info: [string, Value, string, Value][] = [
    ["Cliente", { f: `${q(S.cot)}C7` }, "Plazo de obra", { f: `${q(S.gg)}C7&" días"` }],
    ["Proyecto / Obra", { f: `${q(S.cot)}C10` }, "Jornada", { f: `${q(S.apu)}C7&" h/día"` }],
    ["Lugar de entrega", data.quote.location || "(indicar)", "Prioridad", "Normal"],
    ["Solicitado por", "(Nombre y cargo)", "Centro de costo", ""],
  ];
  info.forEach(([a, b, c, d], i) => {
    const r = 7 + i;
    put(req, `A${r}`, a, { bold: true, color: SAT_COLORS.teal });
    req.mergeCells(`C${r}:F${r}`);
    put(req, `C${r}`, b, { border: "bottom", wrap: true });
    put(req, `H${r}`, c, { bold: true, color: SAT_COLORS.teal });
    req.mergeCells(`I${r}:J${r}`);
    put(req, `I${r}`, d, { border: "bottom" });
  });
  req.mergeCells("A12:J12");
  put(req, "A12", "Cantidades automáticas: partidas de la Cotización × APU, más la supervisión y la logística de Gastos Generales (cantidad × plazo).", { italic: true, color: MUTED });
  const APU_Q = `${q(S.apu)}$Q$1:$Q$${APU_LAST}`;
  const APU_A = `${q(S.apu)}$A$1:$A$${APU_LAST}`;
  const GG_L = `${q(S.gg)}$L$1:$L$${GG_LAST}`;
  const GG_K = `${q(S.gg)}$K$1:$K$${GG_LAST}`;
  let rq = 14;
  const reqSection = (n: number, label: string, cols: [string, string][], fill: string = SAT_COLORS.teal) => {
    banner(req, `A${rq}:J${rq}`, `${n}. ${label}`, fill);
    rq++;
    header(req, rq, cols, SUBHEAD);
    req.mergeCells(`C${rq}:F${rq}`);
    rq++;
  };
  const reqRows = { labor: new Map<string, number>(), materials: new Map<string, number>(), equipment: new Map<string, number>(), subcontracts: new Map<string, number>() };
  const descRef = (sheet: string, r: number) => ({ f: `${q(sheet)}B${r}` });
  reqSection(1, "PERSONAL", [["A", "N°"], ["B", "CÓDIGO"], ["C", "CARGO"], ["G", "UND."], ["H", "HORAS-HOMBRE"], ["I", "DÍAS-HOMBRE"], ["J", "PERSONAS (aprox.)"]]);
  data.requirement.personnel.forEach((code, i) => {
    const r = rq++;
    reqRows.labor.set(code, r);
    const pr = perRow.get(code);
    put(req, `A${r}`, i + 1, { align: "center" });
    put(req, `B${r}`, code, { bold: true });
    req.mergeCells(`C${r}:F${r}`);
    put(req, `C${r}`, pr ? descRef(S.per, pr) : code, { wrap: true });
    put(req, `G${r}`, "hh", { align: "center" });
    put(req, `H${r}`, { f: `SUMIFS(${APU_Q},${APU_A},B${r})+SUMIFS(${GG_L},${GG_K},B${r})` }, { fmt: QTY });
    put(req, `I${r}`, { f: `H${r}/${q(S.apu)}$C$7` }, { fmt: "#,##0.0" });
    put(req, `J${r}`, { f: `ROUNDUP(I${r}/MAX(1,${q(S.gg)}$C$7),0)` }, { fmt: "0", align: "center" });
  });
  rq++;
  reqSection(2, "MATERIALES", [["A", "N°"], ["B", "CÓDIGO"], ["C", "DESCRIPCIÓN"], ["G", "UND."], ["H", "CANT. REQUERIDA"], ["I", "STOCK EN ALMACÉN"], ["J", "POR ATENDER / COMPRAR"]]);
  data.requirement.materials.forEach((m, i) => {
    const r = rq++;
    reqRows.materials.set(m.code, r);
    const mr = matRow.get(m.code);
    put(req, `A${r}`, i + 1, { align: "center" });
    put(req, `B${r}`, m.code, { bold: true });
    req.mergeCells(`C${r}:F${r}`);
    put(req, `C${r}`, mr ? descRef(S.mat, mr) : m.code, { wrap: true });
    put(req, `G${r}`, mr ? { f: `${q(S.mat)}G${mr}&""` } : "", { align: "center" });
    put(req, `H${r}`, { f: `SUMIFS(${APU_Q},${APU_A},B${r})` }, { fmt: QTY });
    put(req, `I${r}`, m.stock, { fmt: QTY, fill: INPUT });
    put(req, `J${r}`, { f: `MAX(0,H${r}-N(I${r}))` }, { fmt: QTY, bold: true });
  });
  rq++;
  reqSection(3, "EQUIPOS", [["A", "N°"], ["B", "CÓDIGO"], ["C", "DESCRIPCIÓN"], ["G", "UND."], ["H", "HORAS-MÁQUINA"], ["I", "DÍAS-EQUIPO"], ["J", "TIPO"]]);
  data.requirement.equipment.forEach((e, i) => {
    const r = rq++;
    reqRows.equipment.set(e.code, r);
    const er = eqRow.get(e.code);
    put(req, `A${r}`, i + 1, { align: "center" });
    put(req, `B${r}`, e.code, { bold: true });
    req.mergeCells(`C${r}:F${r}`);
    put(req, `C${r}`, er ? descRef(S.eq, er) : e.code, { wrap: true });
    put(req, `G${r}`, er ? { f: `${q(S.eq)}E${er}&""` } : "", { align: "center" });
    put(req, `H${r}`, { f: `SUMIFS(${APU_Q},${APU_A},B${r})` }, { fmt: QTY });
    put(req, `I${r}`, { f: `H${r}/${q(S.apu)}$C$7` }, { fmt: "#,##0.0" });
    put(req, `J${r}`, er ? { f: `${q(S.eq)}C${er}&""` } : e.type);
  });
  rq++;
  reqSection(4, "HERRAMIENTAS MANUALES  (las generales se cargan como % de mano de obra: liste aquí las que debe entregar almacén)", [["A", "N°"], ["B", "CÓDIGO"], ["C", "DESCRIPCIÓN (escriba)"], ["G", "UND."], ["H", "CANTIDAD"], ["I", "DEVOLUCIÓN"], ["J", "OBSERVACIÓN"]], SAT_COLORS.brown);
  for (let i = 0; i < 6; i++) {
    const r = rq++;
    req.mergeCells(`C${r}:F${r}`);
    for (const c of ["A", "B", "C", "G", "H", "I", "J"]) put(req, `${c}${r}`, null, { fill: INPUT, border: "bottom" });
  }
  rq++;
  reqSection(5, "SUBCONTRATOS / SERVICIOS DE TERCEROS", [["A", "N°"], ["B", "CÓDIGO"], ["C", "DESCRIPCIÓN"], ["G", "UND."], ["H", "CANTIDAD"], ["I", "PROVEEDOR"], ["J", "OBSERVACIÓN"]]);
  data.requirement.subcontracts.forEach((s, i) => {
    const r = rq++;
    reqRows.subcontracts.set(s.code, r);
    const sr = subRow.get(s.code);
    put(req, `A${r}`, i + 1, { align: "center" });
    put(req, `B${r}`, s.code, { bold: true });
    req.mergeCells(`C${r}:F${r}`);
    put(req, `C${r}`, sr ? descRef(S.sub, sr) : s.code, { wrap: true });
    put(req, `G${r}`, sr ? { f: `${q(S.sub)}E${sr}&""` } : "", { align: "center" });
    put(req, `H${r}`, { f: `SUMIFS(${APU_Q},${APU_A},B${r})` }, { fmt: QTY });
    put(req, `I${r}`, s.supplier ?? "");
  });
  rq++;
  reqSection(6, "LOGÍSTICA Y RECURSOS DE GASTOS GENERALES (viáticos, mobiliario, SSOMA, transporte, etc.)", [["A", "N°"], ["B", "ÍTEM GG"], ["C", "DESCRIPCIÓN"], ["G", "UND."], ["H", "CANTIDAD TOTAL"], ["I", "DETALLE (cant. × tiempo)"], ["J", "RESPONSABLE"]], SAT_COLORS.brown);
  data.requirement.overhead.forEach((o, i) => {
    const g = ggRowById.get(o.overheadId);
    if (!g) return;
    const r = rq++;
    put(req, `A${r}`, i + 1, { align: "center" });
    put(req, `B${r}`, { f: `${q(S.gg)}A${g}` });
    req.mergeCells(`C${r}:F${r}`);
    put(req, `C${r}`, { f: `${q(S.gg)}B${g}` }, { wrap: true });
    put(req, `G${r}`, { f: `${q(S.gg)}C${g}&""` }, { align: "center" });
    put(req, `H${r}`, { f: `${q(S.gg)}D${g}*${q(S.gg)}E${g}*${q(S.gg)}F${g}` }, { fmt: QTY });
    put(req, `I${r}`, o.detail);
    put(req, `J${r}`, o.responsible);
  });
  rq += 2;
  req.mergeCells(`A${rq}:B${rq}`);
  put(req, `A${rq}`, "Observaciones", { bold: true, color: SAT_COLORS.teal });
  req.mergeCells(`C${rq}:J${rq + 1}`);
  put(req, `C${rq}`, null, { border: "box" });
  rq += 4;
  const sign = [
    ["A", "C", "Solicitado por", "Responsable de obra"],
    ["E", "G", "Aprobado por", "Residente / Gerencia"],
    ["H", "J", "Recibido / Atendido", "Almacén"],
  ] as const;
  for (const [from, to, a, b] of sign) {
    req.mergeCells(`${from}${rq}:${to}${rq}`);
    put(req, `${from}${rq}`, a, { bold: true, align: "center", border: "topbottom" });
    req.mergeCells(`${from}${rq + 1}:${to}${rq + 1}`);
    put(req, `${from}${rq + 1}`, b, { align: "center", color: MUTED });
    req.mergeCells(`${from}${rq + 2}:${to}${rq + 2}`);
    put(req, `${from}${rq + 2}`, "Fecha: ____/____/______", { align: "center", color: MUTED });
  }
  widths(req, { A: 5, B: 10, C: 12, D: 12, E: 12, F: 12, G: 8, H: 13, I: 14, J: 16 });
  req.views = [{ showGridLines: false }];
  req.pageSetup = { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printArea: `A1:J${rq + 3}` };

  // Logo en las hojas de impresión
  if (data.logo) {
    const id = wb.addImage({ buffer: data.logo.data as never, extension: data.logo.extension });
    const h = 60;
    const w = Math.round((data.logo.width / Math.max(1, data.logo.height)) * h);
    for (const sheet of [cot, req]) sheet.addImage(id, { tl: { col: 0.1, row: 0.2 }, ext: { width: Math.min(w, 200), height: h } });
  }

  // --- Resultados en caché y contraste con el motor -------------------------------------------------
  const ev = new WorkbookEvaluator(wb);
  ev.fillResults();
  const num = (sheet: string, addr: string) => {
    const v = ev.value(sheet, addr);
    return typeof v === "number" ? v : typeof v === "string" ? v : null;
  };
  const checks: SatWorkbookCheck[] = [];
  const check = (label: string, expected: number, actual: number | string | null, tol = 0.005) =>
    checks.push({ label, expected, actual, ok: typeof actual === "number" && Math.abs(actual - expected) <= tol });
  for (const item of data.items) {
    if (item.kind !== "PARTIDA" || !item.expected) continue;
    const r = cotRow.get(item)!;
    check(`P.U. ${item.code}`, item.expected.price, num(S.cot, `I${r}`));
    check(`Parcial ${item.code}`, item.expected.total, num(S.cot, `J${r}`));
  }
  check("Costo directo", data.expected.directCost, num(S.cot, `J${cotCd}`));
  check("Gastos generales", data.expected.overhead, num(S.cot, `J${cotGg}`));
  check("Utilidad", data.expected.utility, num(S.cot, `J${cotUt}`));
  if (cotDisc) check("Descuento", -data.expected.discount, num(S.cot, `J${cotDisc}`));
  check("Total sin IGV", data.expected.subtotal, num(S.cot, `J${cotSub}`));
  if (cotIgv) {
    check("IGV", data.expected.tax, num(S.cot, `J${cotIgv}`));
    check("Total", data.expected.total, num(S.cot, `J${cotTot}`));
  }
  check("Factor k", data.expected.factor, num(S.cot, `K${cotUt}`), 1e-9);
  const qtyTol = 1e-6;
  for (const [code, r] of reqRows.labor) check(`HH ${code}`, data.expected.laborHours[code] ?? 0, num(S.req, `H${r}`), qtyTol);
  for (const [code, r] of reqRows.materials) check(`Material ${code}`, data.expected.materials[code] ?? 0, num(S.req, `H${r}`), qtyTol);
  for (const [code, r] of reqRows.equipment) check(`HM ${code}`, data.expected.equipmentHours[code] ?? 0, num(S.req, `H${r}`), qtyTol);
  for (const [code, r] of reqRows.subcontracts) check(`Subcontrato ${code}`, data.expected.subcontracts[code] ?? 0, num(S.req, `H${r}`), qtyTol);

  const bytes = Buffer.from(await wb.xlsx.writeBuffer());
  return { bytes, checks };
}
