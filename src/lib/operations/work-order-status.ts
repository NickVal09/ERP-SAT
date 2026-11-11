/**
 * Estados de la Orden de Trabajo agrupados por lo que permiten.
 *
 *   PLANIFICADA → LIBERADA → EN_EJECUCION → TERMINADA (concluida) → CERRADA → FACTURADA
 *
 * FACTURADA es el estado final: como CERRADA, ya no admite partes, despachos, devoluciones
 * ni cambios de cronograma o de equipo (facturar una OT solo concluida también la cierra).
 */
import type { WorkOrderStatus } from "@prisma/client";

/** Estados finales: la OT ya no se modifica (salvo corregir la factura). */
export const WORK_ORDER_CLOSED_STATUSES: readonly WorkOrderStatus[] = ["CERRADA", "FACTURADA", "ANULADA"];

export const isWorkOrderClosed = (status: string): boolean => (WORK_ORDER_CLOSED_STATUSES as readonly string[]).includes(status);

/** Ejecución terminada (concluida, cerrada o facturada): cuenta como "Concluida" en el tablero. */
export const isWorkOrderConcluded = (status: string): boolean => status === "TERMINADA" || status === "CERRADA" || status === "FACTURADA";

/** Se puede registrar (o corregir) la factura al cliente. */
export const canInvoiceWorkOrder = isWorkOrderConcluded;
