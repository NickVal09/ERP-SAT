import { describe, expect, it } from "vitest";
import { allocateAcross, applyMovement, available, averageIssueCost, deliveryStatus, InsufficientStockError, isInbound, outstanding } from "../valuation";

describe("Kardex valorizado (costo promedio ponderado)", () => {
  it("los ingresos recalculan el costo promedio", () => {
    const a = applyMovement({ quantity: 0, avgCost: 0 }, { type: "INGRESO_COMPRA", quantity: 100, unitCost: 10 });
    expect(a).toEqual({ unitCost: 10, totalCost: 1000, quantity: 100, avgCost: 10 });
    const b = applyMovement(a, { type: "INGRESO_COMPRA", quantity: 50, unitCost: 13 });
    // (100 × 10 + 50 × 13) / 150 = 11
    expect(b).toEqual({ unitCost: 13, totalCost: 650, quantity: 150, avgCost: 11 });
  });

  it("las salidas salen al promedio vigente y no cambian el promedio", () => {
    const out = applyMovement({ quantity: 150, avgCost: 11 }, { type: "SALIDA_CAMPO", quantity: 40, unitCost: 999 });
    expect(out).toEqual({ unitCost: 11, totalCost: 440, quantity: 110, avgCost: 11 });
  });

  it("redondea el promedio a 4 decimales", () => {
    const r = applyMovement({ quantity: 3, avgCost: 1 }, { type: "AJUSTE_POSITIVO", quantity: 3, unitCost: 2 / 3 });
    expect(r.unitCost).toBe(0.6667);
    expect(r.avgCost).toBe(0.8334);
  });

  it("impide salidas mayores al saldo", () => {
    expect(() => applyMovement({ quantity: 5, avgCost: 2 }, { type: "TRANSFERENCIA_SALIDA", quantity: 6 })).toThrow(InsufficientStockError);
  });

  it("valida cantidad y costo", () => {
    expect(() => applyMovement({ quantity: 0, avgCost: 0 }, { type: "INGRESO_COMPRA", quantity: 0, unitCost: 1 })).toThrow(RangeError);
    expect(() => applyMovement({ quantity: 0, avgCost: 0 }, { type: "DEVOLUCION_CAMPO", quantity: 1 })).toThrow(/costo unitario/);
    expect(() => applyMovement({ quantity: 0, avgCost: 0 }, { type: "INGRESO_COMPRA", quantity: 1, unitCost: -1 })).toThrow(/negativo/);
  });

  it("clasifica ingresos y salidas", () => {
    expect(["INGRESO_COMPRA", "TRANSFERENCIA_INGRESO", "DEVOLUCION_CAMPO", "AJUSTE_POSITIVO"].every((t) => isInbound(t as never))).toBe(true);
    expect(["SALIDA_CAMPO", "TRANSFERENCIA_SALIDA", "AJUSTE_NEGATIVO"].some((t) => isInbound(t as never))).toBe(false);
  });
});

describe("Stock disponible y reservas", () => {
  it("disponible = físico − reservado (nunca negativo)", () => {
    expect(available(10, 3)).toBe(7);
    expect(available(2, 5)).toBe(0);
    expect(outstanding(10, 4)).toBe(6);
    expect(outstanding(4, 10)).toBe(0);
  });

  it("reparte la necesidad entre almacenes en orden", () => {
    expect(
      allocateAcross(12, [
        { warehouseId: "central", free: 8 },
        { warehouseId: "vacio", free: 0 },
        { warehouseId: "obra", free: 10 },
      ]),
    ).toEqual([
      { warehouseId: "central", quantity: 8 },
      { warehouseId: "obra", quantity: 4 },
    ]);
    expect(allocateAcross(0, [{ warehouseId: "central", free: 8 }])).toEqual([]);
  });

  it("saldo pendiente de entrega y sobre-entrega", () => {
    expect(deliveryStatus(100, 30)).toEqual({ pending: 70, overDelivered: 0 });
    expect(deliveryStatus(100, 105)).toEqual({ pending: 0, overDelivered: 5 });
  });

  it("costo promedio de lo entregado (para devoluciones)", () => {
    expect(averageIssueCost(30, 330)).toBe(11);
    expect(averageIssueCost(0, 0)).toBe(0);
  });
});
