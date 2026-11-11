import { describe, expect, it } from "vitest";
import { attendanceHours, consolidateTareo, fieldFitness, habilitation, tareoWeek } from "@/lib/hr/tareo";
import { buildTareoXlsx, isoWeek } from "@/lib/export/tareo-xlsx";

describe("tareo semanal", () => {
  it("la semana va de lunes a domingo", () => {
    const w = tareoWeek("2026-11-11"); // miércoles
    expect(w.start).toBe("2026-11-09");
    expect(w.end).toBe("2026-11-15");
    expect(w.days).toHaveLength(7);
    expect(tareoWeek("2026-11-15").start).toBe("2026-11-09"); // domingo pertenece a la misma semana
  });

  it("domingo y feriado pasan todas las horas a dominical/feriado", () => {
    const holidays = new Set(["2026-12-08"]);
    expect(attendanceHours("2026-11-15", { normal: 8, ot25: 2, ot35: 0 }, holidays)).toEqual({ normalHours: 0, overtime25Hours: 0, overtime35Hours: 0, holidayHours: 10 });
    expect(attendanceHours("2026-12-08", { normal: 8, ot25: 0, ot35: 0 }, holidays).holidayHours).toBe(8);
    expect(attendanceHours("2026-11-10", { normal: 8, ot25: 2, ot35: 1 }, holidays)).toEqual({ normalHours: 8, overtime25Hours: 2, overtime35Hours: 1, holidayHours: 0 });
  });

  it("consolida horas, marcas e importe (HN + 1,25·H25 + 1,35·H35 + 2·Dom)", () => {
    const emp = { id: "e1", dni: "40000001", name: "Quispe, Juan", jobTitle: "Oficial", regime: "CONSTRUCCION_CIVIL", hourlyRate: 10 };
    const rows = consolidateTareo(
      "2026-11-09",
      [emp, { ...emp, id: "e2", name: "Sin asistencia" }],
      [
        { employeeId: "e1", date: "2026-11-09", status: "PRESENTE", normalHours: 8, overtime25Hours: 2, overtime35Hours: 0, holidayHours: 0, workOrder: "OT-26-0002" },
        { employeeId: "e1", date: "2026-11-10", status: "PRESENTE", normalHours: 8, overtime25Hours: 0, overtime35Hours: 1, holidayHours: 0, workOrder: "OT-26-0001" },
        { employeeId: "e1", date: "2026-11-11", status: "FALTA", normalHours: 0, overtime25Hours: 0, overtime35Hours: 0, holidayHours: 0 },
        { employeeId: "e1", date: "2026-11-15", status: "PRESENTE", normalHours: 0, overtime25Hours: 0, overtime35Hours: 0, holidayHours: 4 },
        { employeeId: "e1", date: "2026-11-16", status: "PRESENTE", normalHours: 8, overtime25Hours: 0, overtime35Hours: 0, holidayHours: 0 }, // otra semana
      ],
    );
    expect(rows).toHaveLength(1);
    const r = rows[0]!;
    expect(r.days.map((d) => d.hours)).toEqual([10, 9, 0, 0, 0, 0, 4]);
    expect(r.days[2]!.mark).toBe("F");
    expect([r.normal, r.ot25, r.ot35, r.holiday, r.total, r.daysWorked]).toEqual([16, 2, 1, 4, 23, 3]);
    expect(r.amount).toBeCloseTo(10 * (16 + 1.25 * 2 + 1.35 * 1 + 2 * 4), 2); // 278,50
    expect(r.workOrders).toEqual(["OT-26-0001", "OT-26-0002"]);
  });

  it("habilitación SCTR / EMO: vencido o faltante bloquea; por vencer y restricciones advierten", () => {
    expect(habilitation(null, "2026-11-08")).toBe("SIN_DATO");
    expect(habilitation("2026-11-07", "2026-11-08")).toBe("VENCIDO");
    expect(habilitation("2026-11-20", "2026-11-08")).toBe("POR_VENCER");
    expect(habilitation("2027-03-01", "2026-11-08")).toBe("VIGENTE");

    const ok = fieldFitness({ sctrExpiry: "2027-03-01", emoExpiry: "2027-05-01", emoResult: "APTO" }, "2026-11-08");
    expect(ok.ok).toBe(true);
    const expired = fieldFitness({ sctrExpiry: "2026-10-31", emoExpiry: "2027-05-01", emoResult: "APTO" }, "2026-11-08");
    expect(expired.ok).toBe(false);
    expect(expired.blocks[0]).toMatch(/SCTR vencido/);
    const warn = fieldFitness({ sctrExpiry: "2026-11-15", emoExpiry: "2027-05-01", emoResult: "APTO_CON_RESTRICCIONES" }, "2026-11-08");
    expect(warn.ok).toBe(true);
    expect(warn.warnings).toHaveLength(2);
    expect(fieldFitness({ sctrExpiry: "2027-03-01", emoExpiry: "2027-05-01", emoResult: "NO_APTO" }, "2026-11-08").ok).toBe(false);
    expect(fieldFitness({ sctrExpiry: "2027-03-01", emoExpiry: "2027-05-01", emoResult: "APTO", isActive: false }, "2026-11-08").ok).toBe(false);
  });

  it("semana ISO y archivo Excel del tareo", async () => {
    expect(isoWeek("2026-11-09")).toEqual({ year: 2026, week: 46 });
    expect(isoWeek("2027-01-01")).toEqual({ year: 2026, week: 53 });
    expect(isoWeek("2026-01-01")).toEqual({ year: 2026, week: 1 });
    const week = tareoWeek("2026-11-09");
    const rows = consolidateTareo("2026-11-09", [{ id: "e1", dni: "40000001", name: "Quispe, Juan", jobTitle: "Oficial", regime: "CONSTRUCCION_CIVIL", hourlyRate: 10 }], [
      { employeeId: "e1", date: "2026-11-09", status: "PRESENTE", normalHours: 8, overtime25Hours: 2, overtime35Hours: 0, holidayHours: 0, workOrder: "OT-26-0001" },
    ]);
    const buf = await buildTareoXlsx({ company: { legalName: "SAT INDUSTRIALES S.A.C.", ruc: "20539249640" }, logo: null, week, holidays: [], rows, scope: "Todas", generatedBy: "Prueba" });
    expect(buf.subarray(0, 2).toString()).toBe("PK");
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Tareo")!;
    expect(ws.getCell("D9").value).toBe("Quispe, Juan");
    expect(ws.getCell("G9").value).toBe(10);
    expect((ws.getCell("U9").value as { formula: string }).formula).toContain("1.25*O9");
    expect((ws.getCell("U9").value as { result: number }).result).toBe(105);
  });
});
