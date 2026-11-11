import { describe, expect, it } from "vitest";
import { APPROVAL_SEQUENCE } from "@/lib/engine/revision";
import { DAILY_LOG_STATUS_LABEL, STATUS_LABEL, WORK_ORDER_STATUS_LABEL } from "@/lib/labels";
import {
  APPROVAL_STAGE_HELP,
  DAILY_LOG_STATUS_HELP,
  dispatchZeroHelp,
  invoicePendingLogsHelp,
  logsToReviewHelp,
  QUOTE_STATUS_HELP,
  quoteStatusHint,
  stageHelp,
  WORK_ORDER_STATUS_HELP,
} from "@/lib/ui/help-texts";

describe("textos de ayuda emergente", () => {
  it("cubre todos los estados con etiqueta", () => {
    for (const k of Object.keys(WORK_ORDER_STATUS_LABEL)) expect(WORK_ORDER_STATUS_HELP[k]?.text, k).toBeTruthy();
    for (const k of Object.keys(STATUS_LABEL)) expect(QUOTE_STATUS_HELP[k]?.text, k).toBeTruthy();
    for (const k of Object.keys(DAILY_LOG_STATUS_LABEL)) expect(DAILY_LOG_STATUS_HELP[k]?.text, k).toBeTruthy();
    for (const s of APPROVAL_SEQUENCE) expect(APPROVAL_STAGE_HELP[s]?.pending, s).toMatch(/^Pendiente de/);
  });

  it("usa los textos pedidos para los estados clave", () => {
    expect(WORK_ORDER_STATUS_HELP.TERMINADA!.text).toBe("Trabajos terminados en obra. Pendiente de cierre administrativo y facturación final.");
    expect(QUOTE_STATUS_HELP.ADJUDICADA!.text).toMatch(/Orden de Trabajo, reserva stock en almacén y emite la SolPed/);
    expect(stageHelp("COMERCIAL", "Pendiente").text).toBe("Pendiente de firma del rol Comercial.");
    expect(stageHelp("GERENCIA_TECNICA", "Pendiente").text).toMatch(/Gerente Técnico/);
    expect(stageHelp("FINANZAS", "No aplica").text).toMatch(/rechazó/);
  });

  it("singular y plural en los partes pendientes", () => {
    expect(logsToReviewHelp(1).text).toMatch(/^Existe 1 parte diario registrado/);
    expect(logsToReviewHelp(3).text).toMatch(/^Existen 3 partes diarios registrados/);
    expect(invoicePendingLogsHelp(1).title).toBe("Partes pendientes de revisión");
    expect(invoicePendingLogsHelp(1).text).toMatch(/^Puede registrar la factura igual/);
    expect(invoicePendingLogsHelp(2).note).toMatch(/^2 partes enviados esperan/);
  });

  it("explica por qué una fila del despacho no admite cantidad", () => {
    expect(dispatchZeroHelp({ pending: 0, physical: 10, others: 0 }).title).toBe("Nada pendiente");
    expect(dispatchZeroHelp({ pending: 5, physical: 4, others: 4 }).title).toMatch(/reservado para otras OT/);
    expect(dispatchZeroHelp({ pending: 5, physical: 0, others: 0 }).text).toMatch(/Nota de Ingreso/);
  });

  it("en el listado de cotizaciones muestra la etapa que espera firma", () => {
    expect(quoteStatusHint("EN_REVISION", "FINANZAS").title).toBe("En aprobación · Etapa 3 · Finanzas");
    expect(quoteStatusHint("EN_REVISION", "COMERCIAL", true).note).toMatch(/Le toca firmar/);
    expect(quoteStatusHint("ADJUDICADA").note).toMatch(/aprobaciones/);
  });
});
