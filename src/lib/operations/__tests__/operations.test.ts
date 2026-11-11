import { describe, expect, it } from "vitest";
import { pipelineStage } from "../pipeline";
import { addTo, workOrderProgress, type TaskActuals } from "../progress";

const BASELINE = [
  { wbsItemId: "cable", plannedQty: 250, plannedLaborHours: 60, plannedCost: 4907.5 },
  { wbsItemId: "tablero", plannedQty: 2, plannedLaborHours: 32, plannedCost: 7800 },
];

describe("Avance de la OT (valor ganado)", () => {
  it("sin partes: todo en cero y CPI indefinido", () => {
    const p = workOrderProgress(BASELINE, new Map());
    expect(p).toMatchObject({ plannedCost: 12707.5, earnedValue: 0, actualCost: 0, physicalProgress: 0, cpi: null, plannedHours: 92, hoursPerformance: null });
  });

  it("calcula EV, avance físico, CPI y rendimiento de HH", () => {
    const actuals = new Map<string, TaskActuals>();
    addTo(actuals, "cable", "executedQty", 100);
    addTo(actuals, "cable", "executedQty", 25);
    addTo(actuals, "cable", "actualHours", 40);
    addTo(actuals, "cable", "actualCost", 3000);
    addTo(actuals, "tablero", "executedQty", 1);
    addTo(actuals, "tablero", "actualHours", 16);
    addTo(actuals, "tablero", "actualCost", 3500);
    const p = workOrderProgress(BASELINE, actuals, { cost: 200, hours: 4 });

    const cable = p.tasks.find((t) => t.wbsItemId === "cable")!;
    expect(cable).toMatchObject({ executedQty: 125, progress: 0.5, earnedValue: 2453.75, earnedHours: 30, overrun: false });
    expect(p.earnedValue).toBe(6353.75); // 2453.75 + 3900
    expect(p.actualCost).toBe(6700); // 3000 + 3500 + 200 sin partida
    expect(p.unassignedCost).toBe(200);
    expect(p.physicalProgress).toBe(0.5);
    expect(p.cpi).toBe(0.9483);
    expect(p.costVariance).toBe(-346.25);
    expect(p.actualHours).toBe(60);
    expect(p.earnedHours).toBe(46);
    expect(p.hoursPerformance).toBe(0.7667);
  });

  it("el exceso de metrado no suma valor ganado y se marca", () => {
    const p = workOrderProgress(BASELINE, new Map([["tablero", { executedQty: 3, actualCost: 9000 }]]));
    const t = p.tasks.find((x) => x.wbsItemId === "tablero")!;
    expect(t).toMatchObject({ progress: 1.5, earnedValue: 7800, overrun: true });
  });
});

describe("Etapas del tablero (Kanban)", () => {
  it("deriva la etapa del estado de la cotización y de la OT", () => {
    expect(pipelineStage("BORRADOR")).toBe("COTIZADA");
    expect(pipelineStage("EN_REVISION")).toBe("EN_APROBACION");
    expect(pipelineStage("APROBADA")).toBe("APROBADA");
    expect(pipelineStage("ADJUDICADA", { status: "PLANIFICADA" })).toBe("APROBADA");
    expect(pipelineStage("EN_EJECUCION", { status: "EN_EJECUCION" })).toBe("EN_EJECUCION");
    expect(pipelineStage("EN_EJECUCION", { status: "TERMINADA" })).toBe("CONCLUIDA");
    expect(pipelineStage("CERRADA", { status: "CERRADA" })).toBe("CONCLUIDA");
    expect(pipelineStage("NO_ADJUDICADA")).toBe("PERDIDA");
    expect(pipelineStage("SUPERADA")).toBeNull();
  });
});
