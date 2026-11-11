/**
 * Tipos de entrada/salida del motor. Son estructuras planas, independientes de
 * Prisma: los literales coinciden con los enums de schema.prisma, así que los
 * registros de Prisma son asignables directamente (los Decimal se aceptan vía
 * `Numeric`).
 */
import type { Numeric, RoundingPolicy } from "./decimal";

export const RESOURCE_CATEGORIES = ["MANO_DE_OBRA", "MATERIAL", "EQUIPO_HERRAMIENTA", "SUBCONTRATO"] as const;
export type ResourceCategory = (typeof RESOURCE_CATEGORIES)[number];

export type ApuQuantityMode = "CUADRILLA" | "CANTIDAD_FIJA" | "PORCENTAJE";
export type WbsItemType = "TITULO" | "PARTIDA";
export type GgMode = "PORCENTAJE" | "DESAGREGADO";
export type SupervisionAllocation = "GASTOS_GENERALES" | "PRORRATEO_PARTIDAS";
export type OverheadNature = "FIJO" | "VARIABLE";
/** DIAS_PLAZO = plazo de ejecución ofertado (días calendario), como "TIEMPO" en la hoja Gastos Generales */
export type OverheadBasis = "DIAS_HABILES" | "MESES" | "GLOBAL" | "DIAS_PLAZO";
/**
 * Método de cálculo de la revisión:
 *  - S10      convención S10/CAPECO (redondeo a 2 decimales en cada paso, supervisión prorrateable)
 *  - SAT_APU  reglas exactas del libro maestro APU.xlsx de SAT INDUSTRIALES: sin redondeo
 *             intermedio, rendimientos M.O./E.Q., GG por plazo, "% GG exigido por el cliente"
 *             (factor k sobre los precios unitarios) y oferta en la moneda de la cotización
 *             (precio unitario = ROUND(costo × k / TC, 2)).
 */
export type QuoteCalcMethod = "S10" | "SAT_APU";
export type QuoteCurrency = "PEN" | "USD";

export type QuoteStatus =
  | "BORRADOR"
  | "EN_REVISION"
  | "APROBADA"
  | "ENVIADA"
  | "ADJUDICADA"
  | "NO_ADJUDICADA"
  | "RECHAZADA"
  | "EN_EJECUCION"
  | "CERRADA"
  | "SUPERADA"
  | "FACTURADA";

export type CategoryAmounts = Record<ResourceCategory, number>;

export function emptyCategoryAmounts(): CategoryAmounts {
  return { MANO_DE_OBRA: 0, MATERIAL: 0, EQUIPO_HERRAMIENTA: 0, SUBCONTRATO: 0 };
}

// --- APU ---------------------------------------------------------------------

export interface ApuLineInput {
  id: string;
  resourceId: string;
  category: ResourceCategory;
  quantityMode: ApuQuantityMode;
  /** Cuadrilla (n° de recursos) — modo CUADRILLA */
  crew?: Numeric | null;
  /** Cantidad por unidad de partida — modo CANTIDAD_FIJA */
  quantity?: Numeric | null;
  /** Desperdicio (fracción) — modo CANTIDAD_FIJA */
  wastePct?: Numeric | null;
  /** Categoría base — modo PORCENTAJE (p. ej. MANO_DE_OBRA para herramientas 3 % MO) */
  percentBase?: ResourceCategory | null;
  /** Porcentaje (fracción) — modo PORCENTAJE */
  percent?: Numeric | null;
  unitPrice: Numeric;
}

export interface ApuInput {
  /** Rendimiento (unidades de partida por día) */
  dailyOutput: Numeric;
  /** Jornada (horas/día) */
  dailyHours: Numeric;
  /** Rendimiento de equipos (E.Q.); null → el de la mano de obra */
  equipmentDailyOutput?: Numeric | null;
  lines: ApuLineInput[];
}

export interface ApuLineResult {
  id: string;
  resourceId: string;
  category: ResourceCategory;
  quantityMode: ApuQuantityMode;
  /** Cantidad por unidad de partida (en PORCENTAJE: la fracción aplicada) */
  quantity: number;
  /** Precio unitario (en PORCENTAJE: la base sobre la que se aplica) */
  unitPrice: number;
  partial: number;
}

export interface ApuResult {
  lines: ApuLineResult[];
  byCategory: CategoryAmounts;
  unitCost: number;
  /** Horas-hombre por unidad de partida (Σ cantidades de MO) */
  laborHoursPerUnit: number;
  warnings: string[];
}

// --- WBS / presupuesto -------------------------------------------------------

export interface WbsNodeInput {
  id: string;
  parentId: string | null;
  code: string;
  itemType: WbsItemType;
  description: string;
  /** Metrado */
  quantity: Numeric;
  sortOrder?: number;
  /** Solo PARTIDA. `dailyHours` null → jornada de la cotización */
  apu?: (Omit<ApuInput, "dailyHours"> & { dailyHours?: Numeric | null }) | null;
  /**
   * Solo PARTIDA sin APU: precio unitario cotizado directamente (cotización
   * rápida). Si está presente, manda sobre el APU y la partida no aporta a las
   * categorías de recurso (MO, materiales…) ni a las horas-hombre.
   */
  directUnitPrice?: Numeric | null;
}

export interface WbsNodeResult {
  id: string;
  parentId: string | null;
  code: string;
  description: string;
  itemType: WbsItemType;
  level: number;
  quantity: number;
  unitCost: number;
  total: number;
  byCategory: CategoryAmounts;
  laborHours: number;
  /** Supervisión prorrateada (si supervisionAllocation = PRORRATEO_PARTIDAS) */
  proratedSupervision: number;
  /** Precio unitario incluyendo el prorrateo de supervisión */
  unitCostWithSupervision: number;
  totalWithSupervision: number;
  apu: ApuResult | null;
  childIds: string[];
}

export interface OverheadItemInput {
  id: string;
  description: string;
  nature: OverheadNature;
  basis: OverheadBasis;
  quantity?: Numeric | null;
  participation?: Numeric | null;
  /** null → días hábiles / meses del cronograma */
  duration?: Numeric | null;
  unitCost: Numeric;
  isSupervision?: boolean;
  /** Recurso de mano de obra enlazado (personal de GG): sus horas-hombre entran al requerimiento */
  resourceId?: string | null;
}

export interface OverheadLineResult {
  id: string;
  description: string;
  nature: OverheadNature;
  duration: number;
  partial: number;
  isSupervision: boolean;
}

export interface OverheadResult {
  lines: OverheadLineResult[];
  fixed: number;
  variable: number;
  supervision: number;
  /** Parte de `supervision` de naturaleza FIJO */
  supervisionFixed: number;
  total: number;
}

export interface MarkupInput {
  ggMode: GgMode;
  /** Fracción sobre el costo directo (solo ggMode = PORCENTAJE) */
  ggPercent?: Numeric | null;
  utilityPct: Numeric;
  discountPct?: Numeric | null;
  igvRate?: Numeric | null;
  applyIgv?: boolean;
  /**
   * % GG exigido por el cliente (solo método SAT_APU). null → se oferta el GG real.
   * Con un valor, la diferencia con el GG real se reparte en los precios unitarios
   * (factor k) y el total de la oferta no cambia.
   */
  ggRequiredPct?: Numeric | null;
}

export interface BudgetSummary {
  laborCost: number;
  materialCost: number;
  equipmentCost: number;
  subcontractCost: number;
  /** Costo directo de partidas (sin prorrateo) */
  directCostBase: number;
  /** Supervisión trasladada al costo directo por prorrateo */
  proratedSupervision: number;
  /** Costo directo final (CD) */
  directCost: number;
  overhead: number;
  overheadFixed: number;
  overheadVariable: number;
  overheadPct: number;
  utility: number;
  utilityPct: number;
  subtotalBeforeDiscount: number;
  discount: number;
  /** Valor de venta (base imponible) */
  subtotal: number;
  tax: number;
  igvRate: number;
  total: number;
}

export interface QuoteCalcInput {
  dailyHours: Numeric;
  startDate?: Date | string | null;
  endDate?: Date | string | null;
  /** Máscara NETWORKDAYS.INTL (Lun→Dom, 1 = no laborable) */
  weekendMask?: string;
  holidays?: (Date | string)[];
  wbs: WbsNodeInput[];
  overheadItems: OverheadItemInput[];
  markup: MarkupInput;
  supervisionAllocation?: SupervisionAllocation;
  rounding?: RoundingPolicy;
  /** Método de cálculo (por defecto S10, el de las revisiones existentes) */
  method?: QuoteCalcMethod;
  /** Plazo de ejecución ofertado (días calendario) — base DIAS_PLAZO de los GG */
  executionDays?: Numeric | null;
  /** Moneda de la oferta; los precios base (recursos, APU, GG) están en soles */
  currency?: QuoteCurrency;
  /** Tipo de cambio S/ por US$ (oferta en dólares) */
  exchangeRate?: Numeric | null;
}

/**
 * Resultado de la oferta del método SAT_APU (hoja Cotización de APU.xlsx).
 * Costos "reales" en soles (moneda base); importes de oferta en la moneda de la cotización.
 */
export interface OfferResult {
  method: QuoteCalcMethod;
  currency: QuoteCurrency;
  /** TC aplicado (1 si la oferta es en soles) */
  exchangeRate: number;
  /** Costo directo real (S/) = Σ metrado × costo unitario APU   [K31] */
  realDirectCost: number;
  /** GG real (S/) = GG desagregado o % sobre el CD                [GG!I95] */
  realOverhead: number;
  realOverheadFixed: number;
  realOverheadVariable: number;
  realOverheadPct: number;
  /** Utilidad real (S/) = CD × % utilidad                         [GG!H103] */
  realUtility: number;
  /** CD + GG + U en soles (sin IGV)                                [GG!H104] */
  realSubtotal: number;
  /** % GG exigido por el cliente (null = GG real)                   [Cotización!I32] */
  ggRequiredPct: number | null;
  /** Factor de reparto k = (CD + GG + CD·u) / ((1 + r + u)·CD)       [Cotización!K33] */
  factor: number;
  /** Costo directo de la oferta = Σ metrado × precio unitario       [Cotización!J31] */
  directCost: number;
  /** Diferencia (GG real − GG exigido) incluida en los precios unitarios, en moneda de la oferta */
  compensation: number;
}

export interface QuoteCalcResult {
  rows: WbsNodeResult[];
  workingDays: number;
  months: number;
  /** Plazo de ejecución usado como TIEMPO de los GG por plazo */
  executionDays?: number;
  /** Solo método SAT_APU */
  offer?: OfferResult;
  overhead: OverheadResult;
  summary: BudgetSummary;
  warnings: string[];
}
