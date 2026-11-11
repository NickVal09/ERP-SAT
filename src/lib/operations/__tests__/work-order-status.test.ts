import { describe, expect, it } from "vitest";
import { canTransition, LOCKED_STATUSES } from "@/lib/engine/apu-engine";
import { pipelineStage } from "@/lib/operations/pipeline";
import { canInvoiceWorkOrder, isWorkOrderClosed, isWorkOrderConcluded } from "@/lib/operations/work-order-status";

describe("estado Facturada", () => {
  it("la OT facturada es final, como cerrada y anulada", () => {
    for (const s of ["CERRADA", "FACTURADA", "ANULADA"]) expect(isWorkOrderClosed(s), s).toBe(true);
    for (const s of ["PLANIFICADA", "LIBERADA", "EN_EJECUCION", "SUSPENDIDA", "TERMINADA"]) expect(isWorkOrderClosed(s), s).toBe(false);
  });

  it("se factura (o corrige la factura) desde concluida, cerrada o facturada", () => {
    for (const s of ["TERMINADA", "CERRADA", "FACTURADA"]) expect(canInvoiceWorkOrder(s), s).toBe(true);
    for (const s of ["PLANIFICADA", "EN_EJECUCION", "ANULADA"]) expect(canInvoiceWorkOrder(s), s).toBe(false);
    expect(isWorkOrderConcluded("FACTURADA")).toBe(true);
  });

  it("la cotización pasa a Facturada desde En ejecución o Cerrada, y ahí termina", () => {
    expect(canTransition("EN_EJECUCION", "FACTURADA")).toBe(true);
    expect(canTransition("CERRADA", "FACTURADA")).toBe(true);
    expect(canTransition("ADJUDICADA", "FACTURADA")).toBe(false);
    expect(canTransition("FACTURADA", "CERRADA")).toBe(false);
    expect(LOCKED_STATUSES).toContain("FACTURADA");
  });

  it("en el tablero cuenta como Concluida / Facturada", () => {
    expect(pipelineStage("FACTURADA")).toBe("CONCLUIDA");
    expect(pipelineStage("EN_EJECUCION", { status: "FACTURADA" })).toBe("CONCLUIDA");
  });
});
