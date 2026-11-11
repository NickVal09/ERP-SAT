/**
 * Estado del editor de presupuesto (cliente). El reducer solo modifica datos de
 * entrada; TODOS los resultados (cantidades, parciales, CU, totales) se derivan
 * con `calculateQuote()` del motor — nunca se guardan en el estado.
 */
import { SAT_OVERHEAD_TEMPLATE, type OverheadGroupCode } from "@/lib/quotes/sat-overhead-template";
import {
  nextChildCode,
  type ApuLineInput,
  type ApuQuantityMode,
  type MarkupInput,
  type OverheadBasis,
  type OverheadItemInput,
  type ResourceCategory,
  type SupervisionAllocation,
  type WbsItemType,
} from "@/lib/engine/apu-engine";

export interface ResourceOption {
  id: string;
  code: string;
  name: string;
  category: ResourceCategory;
  unit: string;
  unitPrice: number;
  /** MO: costo por día-hombre (personal de GG por plazo) */
  dailyCost?: number | null;
}

/** Unidad de las herramientas que se cargan como % de la mano de obra (E-00000 de APU.xlsx). */
export const isPercentOfLaborUnit = (unit: string) => /^%\s*m\.?\s*o\.?$/i.test(unit.trim());

/** Herramientas generales: 5 % de la mano de obra (E-00000 en APU.xlsx) cuando el maestro no fija otro. */
export const DEFAULT_TOOLS_PCT = 0.05;

export interface EditorApuLine extends ApuLineInput {
  crew: number | null;
  quantity: number | null;
  wastePct: number;
  percent: number | null;
  unitPrice: number;
  resourceCode: string;
  resourceName: string;
  unit: string;
}

export interface EditorApu {
  dailyOutput: number;
  /** Rendimiento de equipos (E.Q.); null → el de M.O. */
  equipmentDailyOutput?: number | null;
  /** null → jornada de la cotización */
  dailyHours: number | null;
  templateId?: string | null;
  lines: EditorApuLine[];
}

export interface EditorWbsNode {
  id: string;
  parentId: string | null;
  code: string;
  itemType: WbsItemType;
  description: string;
  unit: string | null;
  quantity: number;
  sortOrder: number;
  apu: EditorApu | null;
  /** Precio unitario directo (partida sin APU). Excluyente con `apu`. */
  directUnitPrice: number | null;
}

export interface EditorOverheadItem extends OverheadItemInput {
  quantity: number;
  participation: number;
  duration: number | null;
  unitCost: number;
  isSupervision: boolean;
  group?: OverheadGroupCode;
  /** Personal enlazado a la planilla (costo diario) */
  resourceId?: string | null;
}

export interface EditorMarkup extends MarkupInput {
  ggPercent: number;
  utilityPct: number;
  discountPct: number;
  igvRate: number;
  applyIgv: boolean;
  /** % GG exigido por el cliente (método SAT_APU) */
  ggRequiredPct?: number | null;
}

/** Parámetros de cálculo de la cabecera (se guardan con el presupuesto). */
export interface EditorCalcParams {
  calcMethod: "S10" | "SAT_APU";
  /** Plazo de ejecución ofertado (días calendario) */
  executionDays: number | null;
  /** S/ por US$ (oferta en dólares) */
  exchangeRate: number | null;
}

export interface EditorState {
  params: EditorCalcParams;
  wbs: EditorWbsNode[];
  overhead: EditorOverheadItem[];
  markup: EditorMarkup;
  supervisionAllocation: SupervisionAllocation;
  dirty: boolean;
}

export type EditorAction =
  /** `id` opcional: quien agrega puede seleccionar la nueva partida */
  | { type: "ADD_NODE"; parentId: string | null; itemType: WbsItemType; id?: string }
  | { type: "UPDATE_NODE"; id: string; patch: Partial<Pick<EditorWbsNode, "description" | "quantity" | "unit" | "code" | "directUnitPrice">> }
  /** Partida: armar APU (vacío) o cotizar con precio unitario directo (descarta el APU) */
  | { type: "SET_PRICING"; id: string; mode: "APU" | "DIRECTO"; unitPrice?: number }
  | { type: "DELETE_NODE"; id: string }
  | { type: "MOVE_NODE"; id: string; direction: -1 | 1 }
  | { type: "UPDATE_APU"; nodeId: string; patch: Partial<Pick<EditorApu, "dailyOutput" | "dailyHours" | "equipmentDailyOutput">> }
  | { type: "ADD_APU_LINE"; nodeId: string; resource: ResourceOption }
  | { type: "UPDATE_APU_LINE"; nodeId: string; lineId: string; patch: Partial<Pick<EditorApuLine, "crew" | "quantity" | "wastePct" | "percent" | "unitPrice" | "quantityMode" | "percentBase">> }
  | { type: "REMOVE_APU_LINE"; nodeId: string; lineId: string }
  | { type: "REFRESH_PRICES"; prices: Record<string, number>; dailyCosts?: Record<string, number> }
  | { type: "UPDATE_MARKUP"; patch: Partial<EditorMarkup> }
  | { type: "SET_SUPERVISION_ALLOCATION"; value: SupervisionAllocation }
  | { type: "ADD_OVERHEAD"; basis?: OverheadBasis }
  /** Agrega la plantilla de GG de SAT (APU.xlsx), enlazando el personal a la planilla por nombre */
  | { type: "ADD_SAT_OVERHEAD_TEMPLATE"; resources: ResourceOption[] }
  | { type: "UPDATE_OVERHEAD"; id: string; patch: Partial<EditorOverheadItem> }
  | { type: "REMOVE_OVERHEAD"; id: string }
  | { type: "SET_PARAMS"; patch: Partial<EditorCalcParams> }
  | { type: "MARK_SAVED" };

export const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `id_${Math.random().toString(36).slice(2)}`;

/** Modo por defecto según categoría: MO/Equipos por cuadrilla; Materiales/Subcontratos por cantidad. */
export function defaultQuantityMode(category: ResourceCategory): ApuQuantityMode {
  return category === "MANO_DE_OBRA" || category === "EQUIPO_HERRAMIENTA" ? "CUADRILLA" : "CANTIDAD_FIJA";
}

/**
 * Dónde crear una partida desde la barra principal («+ Partida»): junto a la
 * partida seleccionada (mismo título); si no hay selección, en el último título
 * del presupuesto; sin títulos, en el primer nivel.
 */
export function newPartidaParent(wbs: EditorWbsNode[], selectedId: string | null): string | null {
  const selected = selectedId ? wbs.find((n) => n.id === selectedId) : undefined;
  if (selected) return selected.itemType === "TITULO" ? selected.id : selected.parentId;
  const titles = wbs.filter((n) => n.itemType === "TITULO");
  if (!titles.length) return null;
  // Último título en el orden del presupuesto (códigos 01.02.00 → comparación por segmentos)
  const key = (code: string) => code.split(".").map((p) => p.padStart(4, "0")).join(".");
  return titles.reduce((a, b) => (key(b.code) > key(a.code) ? b : a)).id;
}

function descendantIds(wbs: EditorWbsNode[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of wbs) {
      if (n.parentId && out.has(n.parentId) && !out.has(n.id)) {
        out.add(n.id);
        grew = true;
      }
    }
  }
  return out;
}

const mapNode = (s: EditorState, id: string, fn: (n: EditorWbsNode) => EditorWbsNode): EditorState => ({
  ...s,
  dirty: true,
  wbs: s.wbs.map((n) => (n.id === id ? fn(n) : n)),
});

const mapApu = (s: EditorState, nodeId: string, fn: (a: EditorApu) => EditorApu): EditorState =>
  mapNode(s, nodeId, (n) => (n.apu ? { ...n, apu: fn(n.apu) } : n));

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "ADD_NODE": {
      const parent = action.parentId ? state.wbs.find((n) => n.id === action.parentId) : null;
      if (parent && parent.itemType === "PARTIDA") return state; // las partidas no tienen hijos
      const siblings = state.wbs.filter((n) => n.parentId === action.parentId);
      const node: EditorWbsNode = {
        id: action.id ?? newId(),
        parentId: action.parentId,
        code: nextChildCode(parent?.code ?? null, siblings.map((s) => s.code)),
        itemType: action.itemType,
        description: action.itemType === "TITULO" ? "Nuevo título" : "Nueva partida",
        unit: action.itemType === "PARTIDA" ? "und" : null,
        quantity: action.itemType === "PARTIDA" ? 1 : 0,
        sortOrder: siblings.reduce((m, s) => Math.max(m, s.sortOrder), 0) + 1,
        apu: action.itemType === "PARTIDA" ? { dailyOutput: 1, dailyHours: null, lines: [] } : null,
        directUnitPrice: null,
      };
      return { ...state, dirty: true, wbs: [...state.wbs, node] };
    }

    case "UPDATE_NODE":
      return mapNode(state, action.id, (n) => ({ ...n, ...action.patch }));

    case "SET_PRICING":
      return mapNode(state, action.id, (n) =>
        n.itemType !== "PARTIDA"
          ? n
          : action.mode === "APU"
            ? { ...n, directUnitPrice: null, apu: n.apu ?? { dailyOutput: 1, dailyHours: null, lines: [] } }
            : { ...n, apu: null, directUnitPrice: Math.max(0, action.unitPrice ?? n.directUnitPrice ?? 0) },
      );

    case "DELETE_NODE": {
      const remove = descendantIds(state.wbs, action.id);
      return { ...state, dirty: true, wbs: state.wbs.filter((n) => !remove.has(n.id)) };
    }

    case "MOVE_NODE": {
      const node = state.wbs.find((n) => n.id === action.id);
      if (!node) return state;
      const siblings = state.wbs.filter((n) => n.parentId === node.parentId).sort((a, b) => a.sortOrder - b.sortOrder);
      const idx = siblings.findIndex((n) => n.id === node.id);
      const other = siblings[idx + action.direction];
      if (!other) return state;
      return {
        ...state,
        dirty: true,
        wbs: state.wbs.map((n) =>
          n.id === node.id ? { ...n, sortOrder: other.sortOrder } : n.id === other.id ? { ...n, sortOrder: node.sortOrder } : n,
        ),
      };
    }

    case "UPDATE_APU":
      return mapApu(state, action.nodeId, (a) => ({ ...a, ...action.patch }));

    case "ADD_APU_LINE": {
      const r = action.resource;
      if (isPercentOfLaborUnit(r.unit)) {
        // Herramientas generales: % × subtotal de mano de obra (APU.xlsx, unidad %m.o.)
        const pctLine: EditorApuLine = {
          id: newId(), resourceId: r.id, resourceCode: r.code, resourceName: r.name, unit: r.unit, category: r.category,
          // El maestro deja la tarifa en 0 (el % se fija en cada APU): se propone el 5 % de APU.xlsx
          quantityMode: "PORCENTAJE", crew: null, quantity: null, wastePct: 0, percent: r.unitPrice > 0 ? r.unitPrice : DEFAULT_TOOLS_PCT, percentBase: "MANO_DE_OBRA", unitPrice: 0,
        };
        return mapApu(state, action.nodeId, (a) => ({ ...a, lines: [...a.lines, pctLine] }));
      }
      const mode = defaultQuantityMode(r.category);
      const line: EditorApuLine = {
        id: newId(),
        resourceId: r.id,
        resourceCode: r.code,
        resourceName: r.name,
        unit: r.unit,
        category: r.category,
        quantityMode: mode,
        crew: mode === "CUADRILLA" ? 1 : null,
        quantity: mode === "CANTIDAD_FIJA" ? 1 : null,
        wastePct: 0,
        percent: null,
        percentBase: null,
        unitPrice: r.unitPrice,
      };
      return mapApu(state, action.nodeId, (a) => ({ ...a, lines: [...a.lines, line] }));
    }

    case "UPDATE_APU_LINE":
      return mapApu(state, action.nodeId, (a) => ({
        ...a,
        lines: a.lines.map((l) => (l.id === action.lineId ? { ...l, ...action.patch } : l)),
      }));

    case "REMOVE_APU_LINE":
      return mapApu(state, action.nodeId, (a) => ({ ...a, lines: a.lines.filter((l) => l.id !== action.lineId) }));

    case "REFRESH_PRICES":
      return {
        ...state,
        dirty: true,
        overhead: state.overhead.map((o) =>
          o.resourceId && action.dailyCosts?.[o.resourceId] != null ? { ...o, unitCost: action.dailyCosts[o.resourceId]! } : o,
        ),
        wbs: state.wbs.map((n) =>
          n.apu
            ? {
                ...n,
                apu: {
                  ...n.apu,
                  lines: n.apu.lines.map((l) =>
                    l.quantityMode !== "PORCENTAJE" && action.prices[l.resourceId] != null
                      ? { ...l, unitPrice: action.prices[l.resourceId]! }
                      : l,
                  ),
                },
              }
            : n,
        ),
      };

    case "UPDATE_MARKUP":
      return { ...state, dirty: true, markup: { ...state.markup, ...action.patch } };

    case "SET_SUPERVISION_ALLOCATION":
      return { ...state, dirty: true, supervisionAllocation: action.value };

    case "ADD_OVERHEAD":
      return {
        ...state,
        dirty: true,
        overhead: [
          ...state.overhead,
          {
            id: newId(),
            description: "Nuevo gasto general",
            nature: "VARIABLE",
            basis: action.basis ?? "DIAS_HABILES",
            group: "OTROS",
            resourceId: null,
            quantity: 1,
            participation: 1,
            duration: null,
            unitCost: 0,
            isSupervision: false,
          },
        ],
      };

    case "ADD_SAT_OVERHEAD_TEMPLATE": {
      const labor = new Map(
        action.resources.filter((r) => r.category === "MANO_DE_OBRA").map((r) => [r.name.trim().toLowerCase(), r] as const),
      );
      const existing = new Set(state.overhead.map((o) => o.description.trim().toLowerCase()));
      const added: EditorOverheadItem[] = SAT_OVERHEAD_TEMPLATE.filter((t) => !existing.has(t.description.trim().toLowerCase())).map((t) => {
        const r = t.labor ? labor.get(t.labor.trim().toLowerCase()) : undefined;
        return {
          id: newId(),
          description: t.description,
          nature: t.nature,
          basis: t.basis,
          quantity: t.quantity,
          participation: t.participation,
          duration: t.duration,
          unitCost: r ? (r.dailyCost ?? 0) : t.unitCost,
          isSupervision: false,
          group: t.group,
          resourceId: r?.id ?? null,
        };
      });
      return { ...state, dirty: true, overhead: [...state.overhead, ...added] };
    }

    case "UPDATE_OVERHEAD":
      return { ...state, dirty: true, overhead: state.overhead.map((o) => (o.id === action.id ? { ...o, ...action.patch } : o)) };

    case "REMOVE_OVERHEAD":
      return { ...state, dirty: true, overhead: state.overhead.filter((o) => o.id !== action.id) };

    case "SET_PARAMS":
      return { ...state, dirty: true, params: { ...state.params, ...action.patch } };

    case "MARK_SAVED":
      return { ...state, dirty: false };
  }
}
