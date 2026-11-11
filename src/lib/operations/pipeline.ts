/**
 * Etapas del tablero de proyectos (Kanban):
 *
 *   Cotizada → En aprobación → Aprobada → En ejecución → Concluida / Facturada
 *
 * Se derivan del estado de la revisión vigente y de su Orden de Trabajo. Las
 * revisiones SUPERADAS no se muestran (las reemplaza la siguiente) y las NO
 * ADJUDICADAS van aparte como perdidas.
 */
import type { QuoteStatus } from "@/lib/engine/types";

export const PIPELINE_STAGES = ["COTIZADA", "EN_APROBACION", "APROBADA", "EN_EJECUCION", "CONCLUIDA"] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export const PIPELINE_LABEL: Record<PipelineStage, string> = {
  COTIZADA: "Cotizada",
  EN_APROBACION: "En aprobación",
  APROBADA: "Aprobada",
  EN_EJECUCION: "En ejecución",
  CONCLUIDA: "Concluida / Facturada",
};

export type WorkOrderStatus = "PLANIFICADA" | "LIBERADA" | "EN_EJECUCION" | "SUSPENDIDA" | "TERMINADA" | "CERRADA" | "ANULADA" | "FACTURADA";

export function pipelineStage(status: QuoteStatus, workOrder?: { status: WorkOrderStatus } | null): PipelineStage | "PERDIDA" | null {
  if (workOrder && (workOrder.status === "TERMINADA" || workOrder.status === "CERRADA" || workOrder.status === "FACTURADA")) return "CONCLUIDA";
  switch (status) {
    case "BORRADOR":
    case "RECHAZADA":
      return "COTIZADA";
    case "EN_REVISION":
      return "EN_APROBACION";
    case "APROBADA":
    case "ENVIADA":
    case "ADJUDICADA":
      return "APROBADA";
    case "EN_EJECUCION":
      return "EN_EJECUCION";
    case "CERRADA":
    case "FACTURADA":
      return "CONCLUIDA";
    case "NO_ADJUDICADA":
      return "PERDIDA";
    case "SUPERADA":
      return null;
  }
}
