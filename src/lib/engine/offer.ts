/**
 * Oferta del método SAT_APU (hoja "Cotización" de APU.xlsx).
 *
 *   CD real (S/)    K31 = Σ metrado × costo unitario APU
 *   GG real (S/)    I95 = Σ GG desagregados  (o CD × % GG)
 *   r               % GG exigido por el cliente (I32); vacío → se oferta el GG real
 *   u               % utilidad (GG!H102)
 *
 *   k = (CD + GG + CD·u) / ((1 + r + u) · CD)          (k = 1 si r está vacío)
 *   Precio unitario oferta  = ROUND(costo unitario × k / TC, 2)
 *   Parcial oferta          = ROUND(metrado × precio unitario, 2)
 *   CD oferta       J31 = Σ parciales
 *   GG oferta       J32 = J31 × r      (o GG real / TC si r está vacío)
 *   Utilidad        J33 = J31 × u
 *   Total sin IGV   J34 = J31 + J32 + J33   ≈ (CD + GG + CD·u) / TC
 *
 * Así, cuando el cliente exige un % de GG menor al real, la diferencia viaja
 * dentro de los precios unitarios y el total de la oferta no cambia (salvo el
 * redondeo de los precios a céntimos). TC = 1 si la oferta es en soles.
 */
import { d, roundTo, safeDiv, sumD, toNum, ZERO, type Decimal, type Numeric } from "./decimal";
import type {
  BudgetSummary,
  CategoryAmounts,
  MarkupInput,
  OfferResult,
  OverheadResult,
  QuoteCurrency,
  WbsNodeResult,
} from "./types";

const r2 = (x: Decimal) => roundTo(x, 2);

export interface SatOfferInput {
  rows: WbsNodeResult[];
  byCategory: CategoryAmounts;
  /** CD real en soles (sin redondeo) */
  directCostBase: Numeric;
  overhead: OverheadResult;
  markup: MarkupInput;
  currency?: QuoteCurrency;
  exchangeRate?: Numeric | null;
}

/** Factor k de reparto del GG exigido. */
export function ggRequiredFactor(directCost: Numeric, realOverhead: Numeric, utilityPct: Numeric, ggRequiredPct: Numeric | null | undefined): number {
  const cd = d(directCost);
  if (ggRequiredPct == null || cd.isZero()) return 1;
  const u = d(utilityPct);
  return toNum(cd.plus(d(realOverhead)).plus(cd.mul(u)).div(d(1).plus(d(ggRequiredPct)).plus(u).mul(cd)));
}

export function computeSatOffer(input: SatOfferInput): { summary: BudgetSummary; offer: OfferResult; warnings: string[] } {
  const warnings: string[] = [];
  const m = input.markup;
  const currency = input.currency ?? "PEN";
  let tc = d(1);
  if (currency === "USD") {
    if (input.exchangeRate == null || d(input.exchangeRate).lessThanOrEqualTo(0)) {
      warnings.push("Oferta en dólares sin tipo de cambio: se usa TC = 1.");
    } else {
      tc = d(input.exchangeRate);
    }
  }

  const cd = d(input.directCostBase);
  const u = d(m.utilityPct);
  const percentMode = m.ggMode === "PORCENTAJE";
  const realOverhead = percentMode ? cd.mul(d(m.ggPercent)) : d(input.overhead.total);
  const realFixed = percentMode ? ZERO : d(input.overhead.fixed);
  const realVariable = percentMode ? ZERO : d(input.overhead.variable);
  const required = m.ggRequiredPct == null ? null : d(m.ggRequiredPct);
  const k = d(ggRequiredFactor(cd, realOverhead, u, required));

  // Precios de oferta por partida (hojas) y roll-up a títulos
  const byId = new Map(input.rows.map((r) => [r.id, r]));
  for (const row of input.rows) {
    if (row.childIds.length > 0 || row.itemType !== "PARTIDA") continue;
    const price = r2(d(row.unitCost).mul(k).div(tc));
    const total = r2(d(row.quantity).mul(price));
    row.unitCostWithSupervision = toNum(price);
    row.totalWithSupervision = toNum(total);
    row.proratedSupervision = toNum(r2(total.minus(d(row.total).div(tc))));
  }
  for (let i = input.rows.length - 1; i >= 0; i--) {
    const r = input.rows[i]!;
    if (r.childIds.length === 0) continue;
    const kids = r.childIds.map((id) => byId.get(id)!);
    r.totalWithSupervision = toNum(sumD(kids.map((k) => d(k.totalWithSupervision))));
    r.proratedSupervision = toNum(sumD(kids.map((k) => d(k.proratedSupervision))));
  }
  const leaves = input.rows.filter((r) => r.childIds.length === 0 && r.itemType === "PARTIDA");
  const directCost = sumD(leaves.map((l) => d(l.totalWithSupervision)));

  const overhead = r2(required != null ? directCost.mul(required) : realOverhead.div(tc));
  const fixedShare = safeDiv(realFixed, realOverhead);
  const overheadFixed = r2(overhead.mul(fixedShare));
  const utility = r2(directCost.mul(u));
  const subtotalBeforeDiscount = directCost.plus(overhead).plus(utility);
  const discount = r2(subtotalBeforeDiscount.mul(d(m.discountPct)));
  const subtotal = subtotalBeforeDiscount.minus(discount);
  const igvRate = m.applyIgv === false ? ZERO : d(m.igvRate, "0.18");
  const tax = r2(subtotal.mul(igvRate));
  const directCostBase = r2(cd.div(tc));

  const summary: BudgetSummary = {
    laborCost: toNum(r2(d(input.byCategory.MANO_DE_OBRA).div(tc))),
    materialCost: toNum(r2(d(input.byCategory.MATERIAL).div(tc))),
    equipmentCost: toNum(r2(d(input.byCategory.EQUIPO_HERRAMIENTA).div(tc))),
    subcontractCost: toNum(r2(d(input.byCategory.SUBCONTRATO).div(tc))),
    directCostBase: toNum(directCostBase),
    proratedSupervision: toNum(directCost.minus(directCostBase)),
    directCost: toNum(directCost),
    overhead: toNum(overhead),
    overheadFixed: toNum(overheadFixed),
    overheadVariable: toNum(overhead.minus(overheadFixed)),
    overheadPct: toNum(roundTo(safeDiv(overhead, directCost), 6)),
    utility: toNum(utility),
    utilityPct: toNum(u),
    subtotalBeforeDiscount: toNum(subtotalBeforeDiscount),
    discount: toNum(discount),
    subtotal: toNum(subtotal),
    tax: toNum(tax),
    igvRate: toNum(igvRate),
    total: toNum(subtotal.plus(tax)),
  };

  const realUtility = cd.mul(u);
  const offer: OfferResult = {
    method: "SAT_APU",
    currency,
    exchangeRate: toNum(tc),
    realDirectCost: toNum(cd),
    realOverhead: toNum(realOverhead),
    realOverheadFixed: toNum(realFixed),
    realOverheadVariable: toNum(realVariable),
    realOverheadPct: toNum(safeDiv(realOverhead, cd)),
    realUtility: toNum(realUtility),
    realSubtotal: toNum(cd.plus(realOverhead).plus(realUtility)),
    ggRequiredPct: required == null ? null : toNum(required),
    factor: toNum(k),
    directCost: toNum(directCost),
    compensation: toNum(r2(directCost.minus(cd.div(tc)))),
  };
  if (required != null && cd.greaterThan(0) && k.lessThan(1)) {
    warnings.push("El GG real es menor que el % exigido por el cliente: los precios unitarios bajan (k < 1).");
  }
  return { summary, offer, warnings };
}
