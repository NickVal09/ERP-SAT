import { inflateSync } from "node:zlib";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { png } from "@/server/documents/__tests__/png-fixture";
import { renderDailyReportPdf } from "@/server/documents/daily-report-pdf";
import { toPdfImage } from "@/server/documents/pdf/image";
import { buildDailyReportDocx, dailyReportFileName, workdayLabel, type DailyReportData } from "../daily-report-docx";

const photo = (caption: string) => ({
  caption,
  data: png({ width: 8, height: 6, colorType: 2, depth: 8 }, Buffer.concat(Array.from({ length: 6 }, () => Buffer.from([0, ...Array(24).fill(120)])))),
  type: "png" as const,
  width: 8,
  height: 6,
  takenAt: "2026-11-06T15:32:00.000Z",
});

function sample(): DailyReportData {
  const log = {
    id: "x", number: "PD-26-0007", status: "APROBADO", date: "2026-11-06", shift: "DIA", shiftStart: "07:30", shiftEnd: "17:30",
    equipmentTag: "MTR-410-01", maintenanceType: "PREVENTIVO", workshop: "ELECTRICO",
    checks: { equipmentRunning: false, lotoExecuted: true, toolsComplete: true, sparesAvailable: null },
    activities: ["Bloqueo LOTO del motor MTR-410-01", "Tendido de cable en bandeja del área de molienda"],
    findings: "Rodamiento lado acople con ruido.",
    measurements: [
      { item: "Capacitancia C1", unit: "µF", value: "48,5", reference: "50", error: -3 },
      { item: "Estado de borneras", unit: "", value: "OK", reference: null, error: null },
    ],
    weather: "Soleado, 24 °C", summary: "1. Bloqueo LOTO del motor MTR-410-01\n2. Tendido de cable en bandeja del área de molienda", interferences: null,
    talkTopic: "Trabajos en altura", talkAttendees: 6, atsCheck: "CUMPLE", petarCheck: "NO_APLICA",
    safetyNotes: "Zona señalizada y ordenada.", incidents: null, notes: null,
    reviewNote: null, reviewedBy: null, reviewedAt: null, submittedAt: "2026-11-06T23:00:00.000Z", approvedAt: "2026-11-07T14:00:00.000Z",
    reportedBy: { name: "Supervisor de Campo", jobTitle: "Supervisor" }, approvedBy: { name: "Ing. Residente", jobTitle: "Residente" },
    workOrder: {
      id: "wo", number: "OT-26-0001", title: "Montaje", status: "EN_EJECUCION", location: "Planta concentradora", project: "Montaje eléctrico de molienda",
      resident: "Ing. Residente", supervisor: "Supervisor de Campo", quote: "SAT-26-PE-0001 Rev A", client: "Minera Demo S.A.", clientRuc: "20100000001", clientContact: "Ing. Cliente — Jefe de mantenimiento",
    },
    progress: [{ code: "01.01", description: "Tendido de cable", unit: "m", executedQty: 40, previousQty: 60, cumulativeQty: 100, plannedQty: 250, approvedQty: 100, notes: null }],
    labor: [
      { worker: "Pérez, Juan", dni: "99000001", position: "Operario electricista", wbs: "01.01", headcount: 1, normalHours: 8, overtime25Hours: 2, overtime35Hours: 0, manHours: 10, cost: 120 },
      { worker: "", dni: null, position: "Ayudante", wbs: "01.01", headcount: 2, normalHours: 8, overtime25Hours: 0, overtime35Hours: 1, manHours: 18, cost: 150 },
    ],
    equipment: [
      { name: "EQ-01 · Andamio", detail: null, wbs: "01.01", operatingHours: 6, standbyHours: 2, cost: 40 },
      { name: "INS-07 · Calibrador de procesos", detail: "Fluke · 726 · S/N 1234567", wbs: "01.01", operatingHours: 1, standbyHours: 0, cost: 0 },
    ],
    materials: [{ name: "MAT-01 · Cable 3x10", unit: "m", warehouse: "—", wbs: "01.01", quantity: 40, cost: 400, documents: ["VS-26-0003"], documentRef: "VS-26-0003" }],
    photos: [],
    totals: { manHours: 28, workers: 3, laborCost: 270, equipmentHours: 6 },
  } as unknown as DailyReportData["log"];
  return { company: { legalName: "SAT INDUSTRIALES S.A.C.", ruc: "20539249640" }, logo: null, log, photos: [photo("Tendido en bandeja B-1"), photo("Peinado de cables"), photo("Rotulado")], missingPhotos: 0 };
}

describe("Informe diario de campo en Word (SAT-CPP-IF)", () => {
  it("lleva las secciones del formato en orden", async () => {
    const bytes = await buildDailyReportDocx(sample());
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file("word/document.xml")!.async("string");
    const text = xml.replace(/<[^>]+>/g, "");
    for (const s of [
      "SAT INDUSTRIALES S.A.C.", "RUC 20539249640", "Montaje eléctrico de molienda", "Planta concentradora", "Minera Demo S.A.",
      "Soleado, 24 °C", "Diurna · 10:00 h", "MTR-410-01", "Preventivo", "Eléctrico",
      "¿Equipo trabajando?", "¿Permiso LOTO ejecutado?", "¿Herramientas completas?", "¿Repuestos disponibles?", "(sin responder)",
      "Charla de 5 minutos", "Trabajos en altura", "ATS · Análisis de Trabajo Seguro", "PETAR", "☒", "Sin incidentes",
      "Bloqueo LOTO del motor MTR-410-01", "Rodamiento lado acople con ruido.",
      "Capacitancia C1", "µF", "48,5", "Estado de borneras",
      "Acumulado anterior", "Acumulado actual", "100.00",
      "H 25 %", "H 35 %", "Cuadrilla de 2", "Espera / standby (h)", "Fluke · 726 · S/N 1234567", "VS-26-0003", "no genera una segunda salida",
      "Panel de evidencias fotográficas", "FOTO N° 01", "FOTO N° 03", "Tendido en bandeja B-1",
      "Supervisor de Campo", "Residente de Obra", "Supervisión del Cliente", "Ing. Cliente — Jefe de mantenimiento",
    ]) {
      expect(text, s).toContain(s);
    }
    // Secciones en el orden del formato SAT-CPP-IF
    const order = ["1. Datos generales", "2. Checklist y control SSOMA", "3. Resumen de actividades", "4. Observaciones y hallazgos", "5. Mediciones y pruebas", "6. Recursos y avance", "6.1 Avance físico por partida", "6.2 Personal", "6.3 Equipos e instrumentos", "6.4 Materiales y repuestos", "7. Panel de evidencias fotográficas", "CONFORMIDAD"];
    const at = order.map((h) => text.indexOf(h));
    expect(at.every((i) => i >= 0), order.filter((_, k) => at[k]! < 0).join(", ")).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // Error % con signo; actividades numeradas
    expect(text).toContain("-3.00 %");
    expect(text).toContain("1.\u00A0Bloqueo LOTO"); // número de la actividad + espacio duro
    // 3 fotos en cuadrícula de 2 columnas (marco + separador + marco)
    // (docx guarda una sola vez las imágenes idénticas: se cuentan las referencias)
    expect(xml.match(/<a:blip /g)).toHaveLength(3);
    const header = await zip.file("word/header1.xml")!.async("string");
    expect(header.replace(/<[^>]+>/g, "")).toContain("INFORME DIARIO DE CAMPO");
  });

  it("muestra los partes antiguos (sin campos del formato) con guiones", async () => {
    const d = sample();
    d.log = { ...d.log, equipmentTag: null, maintenanceType: null, workshop: null, checks: { equipmentRunning: null, lotoExecuted: null, toolsComplete: null, sparesAvailable: null }, activities: [], findings: null, measurements: [], notes: "Observación antigua." };
    const zip = await JSZip.loadAsync(await buildDailyReportDocx(d));
    const text = (await zip.file("word/document.xml")!.async("string")).replace(/<[^>]+>/g, "");
    for (const s of ["No se registraron mediciones.", "Observación antigua.", "Actividades tomadas del avance registrado por partida.", "01.01 Tendido de cable: 40.00 m en el día"]) expect(text, s).toContain(s);
  });

  it("el PDF sigue el mismo orden de secciones", () => {
    const d = sample();
    const bytes = renderDailyReportPdf({ ...d, logo: null, photos: d.photos.map((p) => ({ caption: p.caption, image: toPdfImage(Buffer.from(p.data)), takenAt: p.takenAt })) });
    const raw = bytes.toString("latin1");
    expect(raw.startsWith("%PDF-")).toBe(true);
    // Texto de las páginas: streams comprimidos con <hex> Tj en WinAnsi
    let text = "";
    for (const m of raw.matchAll(/stream\n([\s\S]*?)\nendstream/g)) {
      let plain: string;
      try {
        plain = inflateSync(Buffer.from(m[1]!, "latin1")).toString("latin1");
      } catch {
        continue;
      }
      for (const t of plain.matchAll(/<([0-9A-Fa-f]+)> Tj/g)) text += Buffer.from(t[1]!, "hex").toString("latin1") + "\n";
    }
    const order = ["1. DATOS GENERALES", "2. CHECKLIST Y CONTROL SSOMA", "3. RESUMEN DE ACTIVIDADES", "4. OBSERVACIONES Y HALLAZGOS", "5. MEDICIONES Y PRUEBAS", "6. RECURSOS Y AVANCE", "7. PANEL DE EVIDENCIAS FOTOGRÁFICAS", "CONFORMIDAD"];
    const at = order.map((h) => text.indexOf(h));
    expect(at.every((i) => i >= 0), order.filter((_, k) => at[k]! < 0).join(", ")).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (const s of ["INFORME DIARIO DE CAMPO", "MTR-410-01", "[ ] Sí [X] No", "[ ] Sí [ ] No (sin responder)", "Capacitancia C1", "-3.00 %", "VS-26-0003"]) expect(text, s).toContain(s);
  });

  it("nombra el archivo Informe_Diario_<OT>_<FECHA>", () => {
    expect(dailyReportFileName({ date: "2026-11-06", shift: "DIA", workOrder: { number: "OT-26-0001" } }, "docx")).toBe("Informe_Diario_OT-26-0001_2026-11-06.docx");
    expect(dailyReportFileName({ date: "2026-11-06", shift: "NOCHE", workOrder: { number: "OT-26-0001" } }, "pdf")).toBe("Informe_Diario_OT-26-0001_2026-11-06_Noche.pdf");
    expect(workdayLabel("NOCHE", "19:00", "05:00")).toBe("Nocturna · 10:00 h");
  });
});
