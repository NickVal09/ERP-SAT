import ExcelJS from "exceljs";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { earnedValueSeries } from "@/lib/operations/earned-value";
import { png } from "@/server/documents/__tests__/png-fixture";
import { buildScheduleWorkbook, buildScheduleXlsx, excelSerial, SCHEDULE_SHEETS, scheduleXlsxFileName, type ScheduleXlsxData, type ScheduleXlsxLedgerRow } from "../schedule-xlsx";
import { isError, WorkbookEvaluator } from "./formula-eval";

const MASK = "0000001"; // domingo no laborable
const HOLIDAYS = [{ date: "2026-12-08", name: "Inmaculada Concepción" }];

const row = (p: Partial<ScheduleXlsxLedgerRow> & Pick<ScheduleXlsxLedgerRow, "date" | "document">): ScheduleXlsxLedgerRow => ({
  source: "PARTE", status: "Aprobado", counted: true, code: null, description: "", unit: "", qty: 0, hours: 0, labor: 0, equipment: 0, materials: 0, services: 0, ...p,
});

/** OT de prueba: 3 partidas (una sobre-ejecutada), un parte sin aprobar, kardex, devolución y un servicio. */
function sample(cutoff = "2026-12-05"): ScheduleXlsxData {
  const tasks: ScheduleXlsxData["tasks"] = [
    // 120 m / (40 m/día × 1) = 3 días: 30/11 → 02/12
    { code: "01.01", description: "Tendido de cable", unit: "m", qty: 120, dailyOutput: 40, crews: 1, durationDays: 3, start: "2026-11-30", end: "2026-12-02", baselineStart: "2026-11-30", baselineEnd: "2026-12-02", budgetCost: 3000, budgetQty: 120, critical: true },
    // 10 und / (2 und/día × 1) = 5 días hábiles desde el 03/12 (domingo 06/12 y feriado 08/12 no cuentan): 03/12 → 09/12
    { code: "01.02", description: "Montaje de tableros", unit: "und", qty: 10, dailyOutput: 2, crews: 1, durationDays: 5, start: "2026-12-03", end: "2026-12-09", baselineStart: "2026-12-03", baselineEnd: "2026-12-09", budgetCost: 5000, budgetQty: 10, critical: true },
    // Precio directo (duración fijada a mano)
    { code: "01.03", description: "Pruebas y protocolos", unit: "glb", qty: 1, dailyOutput: null, crews: 1, durationDays: 2, start: "2026-12-10", end: "2026-12-11", baselineStart: "2026-12-10", baselineEnd: "2026-12-11", budgetCost: 1200, budgetQty: 1, critical: false },
  ];
  const ledger: ScheduleXlsxLedgerRow[] = [
    row({ date: "2026-11-30", document: "PD-26-0001", code: "01.01", qty: 50, hours: 40, labor: 520.5, equipment: 80 }),
    row({ date: "2026-12-01", document: "PD-26-0002", code: "01.01", qty: 60, hours: 40, labor: 520.5 }),
    row({ date: "2026-12-01", document: "VS-26-0001", source: "KARDEX", status: "Salida", code: "01.01", materials: 900 }),
    // Sobre-ejecución: 50 + 60 + 25 = 135 > 120 → el EV no pasa de 3 000
    row({ date: "2026-12-02", document: "PD-26-0003", code: "01.01", qty: 25, hours: 20, labor: 260.25 }),
    row({ date: "2026-12-02", document: "DV-26-0001", source: "KARDEX", status: "Devolución", code: "01.01", materials: -100 }),
    row({ date: "2026-12-03", document: "PD-26-0004", code: "01.02", qty: 2, hours: 16, labor: 300, equipment: 45 }),
    row({ date: "2026-12-03", document: "PD-26-0004", code: null, description: "Sin partida", hours: 8, labor: 90 }),
    // Parte enviado (no aprobado): no cuenta
    row({ date: "2026-12-04", document: "PD-26-0005", status: "Enviado", counted: false, code: "01.02", qty: 3, hours: 16, labor: 300 }),
    row({ date: "2026-12-04", document: "OC-26-0003", source: "SERVICIO", status: "Recibido", services: 650 }),
    // Después del corte inicial
    row({ date: "2026-12-07", document: "PD-26-0006", code: "01.02", qty: 4, hours: 16, labor: 300 }),
  ];
  const baseline = tasks.map((t) => ({ id: t.code, start: t.baselineStart!, end: t.baselineEnd!, cost: t.budgetCost, qty: t.budgetQty }));
  const evm = earnedValueSeries({
    baseline,
    progress: ledger.filter((r) => r.counted && r.code && r.qty).map((r) => ({ taskId: r.code!, date: r.date, qty: r.qty })),
    costs: ledger.filter((r) => r.counted).map((r) => ({ date: r.date, amount: r.labor + r.equipment + r.materials + r.services })),
    cutoff,
    weekendMask: MASK,
    holidays: HOLIDAYS.map((h) => h.date),
  });
  return {
    company: { legalName: "SAT INDUSTRIALES S.A.C.", ruc: "20539249640" },
    logo: null,
    workOrder: { number: "OT-26-0099", title: "Montaje eléctrico", project: "Montaje eléctrico de molienda", client: "Minera Demo S.A.", location: "Planta concentradora", quote: "SAT-26-PE-0099 Rev A", resident: "Ing. Residente", supervisor: "Supervisor de Campo", status: "En ejecución" },
    calendar: { name: "Calendario Perú 2026–2027", weekendMask: MASK, holidays: HOLIDAYS },
    baseline: { version: 1, start: "2026-11-30", end: "2026-12-11", workingDays: 10 },
    cutoff,
    tasks,
    curve: evm.points.map((p) => ({ date: p.date, pv: p.pv })),
    step: evm.step,
    ledger,
    generatedAt: "2026-12-05T15:00:00.000Z",
  };
}

function evmFor(data: ScheduleXlsxData, cutoff: string) {
  return earnedValueSeries({
    baseline: data.tasks.map((t) => ({ id: t.code, start: t.baselineStart!, end: t.baselineEnd!, cost: t.budgetCost, qty: t.budgetQty })),
    progress: data.ledger.filter((r) => r.counted && r.code && r.qty).map((r) => ({ taskId: r.code!, date: r.date, qty: r.qty })),
    costs: data.ledger.filter((r) => r.counted).map((r) => ({ date: r.date, amount: r.labor + r.equipment + r.materials + r.services })),
    cutoff,
    weekendMask: MASK,
    holidays: HOLIDAYS.map((h) => h.date),
  });
}

const n = (v: unknown) => {
  if (typeof v !== "number") throw new Error(`Se esperaba un número y se obtuvo ${JSON.stringify(v)}`);
  return v;
};

describe("Cronograma y Curva S en Excel", () => {
  it("las fórmulas recalculan los mismos valores que la caché (y que el ERP)", () => {
    const data = sample();
    const { workbook } = buildScheduleWorkbook(data);
    const ev = new WorkbookEvaluator(workbook);
    const { formulas, mismatches } = ev.audit(0.005, { strings: true });
    expect(formulas).toBeGreaterThan(100);
    expect(mismatches).toEqual([]);

    // Indicadores al corte = los de la pantalla (lib/operations/earned-value.ts)
    const ind = evmFor(data, data.cutoff).indicators;
    const S = SCHEDULE_SHEETS.dashboard;
    expect(n(ev.value(S, "C16"))).toBeCloseTo(ind.bac, 2);
    expect(n(ev.value(S, "C17"))).toBeCloseTo(ind.pv, 2);
    expect(n(ev.value(S, "C18"))).toBeCloseTo(ind.ev, 2);
    expect(n(ev.value(S, "C19"))).toBeCloseTo(ind.ac, 2);
    expect(n(ev.value(S, "C22"))).toBeCloseTo(ind.cv, 2); // CV = EV − AC
    expect(n(ev.value(S, "C23"))).toBeCloseTo(ind.sv, 2); // SV = EV − PV
    expect(n(ev.value(S, "C24"))).toBeCloseTo(ind.cpi!, 3); // CPI = EV / AC
    expect(n(ev.value(S, "C25"))).toBeCloseTo(ind.spi!, 3); // SPI = EV / PV
    // EV con tope: la partida 01.01 sobre-ejecutada aporta 3 000, no 3 375
    expect(n(ev.value(S, "C18"))).toBeCloseTo(3000 + 5000 * (2 / 10), 2);
    // AC: sin el parte enviado (no aprobado) ni lo posterior al corte
    expect(n(ev.value(S, "C19"))).toBeCloseTo(520.5 + 80 + 520.5 + 900 + 260.25 - 100 + 300 + 45 + 90 + 650, 2);

    // Tabla de la Curva S: EV/AC por periodo hasta el corte y #N/A después
    const points = evmFor(data, data.cutoff).points;
    points.forEach((p, i) => {
      const r = 31 + i;
      expect(n(ev.value(S, `B${r}`))).toBe(excelSerial(p.date));
      if (p.ev == null) {
        expect(isError(ev.value(S, `D${r}`))).toBe(true);
        expect(isError(ev.value(S, `E${r}`))).toBe(true);
      } else {
        expect(n(ev.value(S, `D${r}`))).toBeCloseTo(p.ev, 2);
        expect(n(ev.value(S, `E${r}`))).toBeCloseTo(p.ac!, 2);
      }
    });
  });

  it("el Gantt calcula duración, fin previsto, avance y estado con fórmulas", () => {
    const data = sample();
    const { workbook } = buildScheduleWorkbook(data);
    const ev = new WorkbookEvaluator(workbook);
    const G = SCHEDULE_SHEETS.gantt;
    const ws = workbook.getWorksheet(G)!;
    expect(ws.getCell("G8").formula).toContain("ROUNDUP");
    expect(ws.getCell("I9").formula).toContain("WORKDAY.INTL");
    expect(n(ev.value(G, "G9"))).toBe(5);
    expect(n(ev.value(G, "I9"))).toBe(excelSerial("2026-12-09")); // salta domingo 06/12 y feriado 08/12
    expect(ws.getCell("G10").formula).toBeUndefined(); // precio directo: duración fijada
    expect(n(ev.value(G, "J8"))).toBe(1); // 135 / 120 → 100 %
    expect(ev.value(G, "K8")).toBe("Terminada");
    expect(n(ev.value(G, "L9"))).toBe(6); // 2 + 4 aprobados (el parte enviado no cuenta)
    expect(ev.value(G, "K10")).toBe("Por iniciar");
    // Matriz diaria: S = 30/11/2026
    expect(n(ev.value(G, "S7"))).toBe(excelSerial("2026-11-30"));
    expect(n(ev.value(G, "S8"))).toBe(3); // ejecutado en programa
    const col = (iso: string) => {
      let c = 19 + Math.round((excelSerial(iso) - excelSerial("2026-11-30")));
      let s = "";
      while (c > 0) {
        s = String.fromCharCode(65 + ((c - 1) % 26)) + s;
        c = Math.floor((c - 1) / 26);
      }
      return s;
    };
    expect(n(ev.value(G, `${col("2026-12-06")}9`))).toBe(-1); // domingo
    expect(n(ev.value(G, `${col("2026-12-08")}9`))).toBe(-1); // feriado
    expect(n(ev.value(G, `${col("2026-12-04")}9`))).toBe(1); // programado, parte no aprobado
    expect(n(ev.value(G, `${col("2026-12-07")}9`))).toBe(3);
  });

  it("al cambiar la fecha de corte, EV, AC e índices se recalculan", () => {
    const data = sample();
    const { workbook } = buildScheduleWorkbook(data);
    workbook.getWorksheet(SCHEDULE_SHEETS.dashboard)!.getCell("C15").value = new Date("2026-12-09T00:00:00Z");
    const ev = new WorkbookEvaluator(workbook);
    const ind = evmFor(data, "2026-12-09").indicators;
    const S = SCHEDULE_SHEETS.dashboard;
    expect(n(ev.value(S, "C17"))).toBeCloseTo(ind.pv, 2);
    expect(n(ev.value(S, "C18"))).toBeCloseTo(ind.ev, 2);
    expect(n(ev.value(S, "C19"))).toBeCloseTo(ind.ac, 2);
    expect(n(ev.value(S, "C25"))).toBeCloseTo(ind.spi!, 3);
    expect(ev.value(SCHEDULE_SHEETS.gantt, "K10")).toBe("Por iniciar");
  });

  it("el archivo lleva un gráfico de líneas nativo (PV, EV, AC) y abre con exceljs", async () => {
    for (const logo of [null, { data: png({ width: 8, height: 4, colorType: 2, depth: 8 }, Buffer.concat(Array.from({ length: 4 }, () => Buffer.from([0, ...Array(24).fill(200)])))), extension: "png" as const, width: 8, height: 4 }]) {
      const bytes = await buildScheduleXlsx({ ...sample(), logo });
      const zip = await JSZip.loadAsync(bytes);
      const chart = await zip.file("xl/charts/chart1.xml")!.async("string");
      expect(chart).toContain("<c:lineChart>");
      expect(chart.match(/<c:ser>/g)).toHaveLength(3);
      expect(chart).toContain("'Dashboard y Curva S'!$C$31:$C$");
      expect(chart).toContain("'Dashboard y Curva S'!$D$31:$D$");
      expect(chart).toContain("'Dashboard y Curva S'!$E$31:$E$");
      const types = await zip.file("[Content_Types].xml")!.async("string");
      expect(types).toContain('PartName="/xl/charts/chart1.xml"');
      const sheet = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
      const drawingTag = /<drawing r:id="([^"]+)"\/>/.exec(sheet);
      expect(drawingTag).not.toBeNull();
      expect(sheet.match(/<drawing /g)).toHaveLength(1);
      // <drawing> antes de legacyDrawing/tableParts/extLst y después de pageSetup
      expect(sheet.indexOf("<drawing ")).toBeGreaterThan(sheet.indexOf("<pageMargins"));
      const drawings = Object.keys(zip.files).filter((p) => /^xl\/drawings\/drawing\d+\.xml$/.test(p));
      expect(drawings).toHaveLength(1);
      const drawing = await zip.file(drawings[0]!)!.async("string");
      expect(drawing).toContain("<xdr:graphicFrame");
      if (logo) expect(drawing).toContain("<xdr:pic>");
      const rels = await zip.file(drawings[0]!.replace("drawings/", "drawings/_rels/") + ".rels")!.async("string");
      expect(rels).toContain("../charts/chart1.xml");
      // exceljs vuelve a leer el paquete (no conserva el gráfico, pero valida el resto)
      const back = new ExcelJS.Workbook();
      await back.xlsx.load(bytes as unknown as ExcelJS.Buffer);
      expect(back.worksheets.map((w) => w.name)).toEqual(Object.values(SCHEDULE_SHEETS));
    }
    expect(scheduleXlsxFileName("OT-26-0001")).toBe("Cronograma_CurvaS_OT-26-0001.xlsx");
  });

  it("sin registros de avance el libro sigue siendo válido", () => {
    const data = { ...sample(), ledger: [] };
    const { workbook } = buildScheduleWorkbook(data);
    const { mismatches } = new WorkbookEvaluator(workbook).audit(0.005, { strings: true });
    expect(mismatches).toEqual([]);
    expect(n(new WorkbookEvaluator(workbook).value(SCHEDULE_SHEETS.dashboard, "C18"))).toBe(0);
  });
});
