/**
 * Informe diario de campo en PDF (A4 vertical), mismo contenido y orden que el Word
 * (formato SAT-CPP-IF): datos generales, checklist y SSOMA, actividades, hallazgos,
 * mediciones, recursos y avance, panel fotográfico de 2 columnas y firmas.
 */
import { DAILY_REPORT_STATUS, reportDate, reportDateTime, workdayLabel, type DailyReportData } from "@/lib/export/daily-report-docx";
import { DAILY_LOG_CHECK_LABEL, MAINTENANCE_TYPE_LABEL, WORKSHOP_LABEL } from "@/lib/labels";
import { DAILY_LOG_CHECKS } from "@/lib/operations/daily-log-fields";
import type { PdfImage } from "./pdf/image";
import { Composer, INK, MUTED, RULE, ellipsize, measure, wrapText, type Column, type PageEntry, type TableOptions, type TableRow } from "./pdf/layout";
import { PdfWriter, type ImageHandle, type Rgb } from "./pdf/writer";

export interface DailyReportPdfData extends Omit<DailyReportData, "logo" | "photos"> {
  logo: PdfImage | null;
  photos: { caption: string; image: PdfImage; takenAt?: string | null }[];
}

const SAFETY_CHECK_TEXT: Record<string, string> = { CUMPLE: "[X] Cumple   [ ] No cumple   [ ] No aplica", NO_CUMPLE: "[ ] Cumple   [X] No cumple   [ ] No aplica", NO_APLICA: "[ ] Cumple   [ ] No cumple   [X] No aplica" };

const BRAND: Rgb = [0.04, 0.145, 0.25]; // #0A2540
const CYAN: Rgb = [0, 0.64, 0.88];
const SOFT: Rgb = [0.945, 0.96, 0.976];
const OK: Rgb = [0.02, 0.47, 0.34];
const WARN: Rgb = [0.71, 0.33, 0.04];

const MARGIN = 34;
const HEADER = 74;
const FOOTER = 24;

const n2 = new Intl.NumberFormat("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = new Intl.NumberFormat("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 3 });

export function renderDailyReportPdf(d: DailyReportPdfData): Buffer {
  const { log } = d;
  const wo = log.workOrder;
  const pdf = new PdfWriter({
    title: `Informe Diario de Campo ${log.number ?? ""} ${wo.number}`,
    author: d.company.legalName,
    subject: `Parte diario del ${log.date}`,
    keywords: `${wo.number} parte diario`,
    creationDate: new Date(),
  });
  const c = new Composer(pdf, { margin: MARGIN, header: HEADER, footer: FOOTER });
  c.startSection("INFORME DIARIO DE CAMPO");

  let n = 0;
  const heading = (text: string, keep = 60) => {
    c.ensure(keep);
    c.space(6);
    c.paragraph(`${++n}. ${text.toUpperCase()}`, { font: "bold", size: 9.2, color: BRAND, leading: 1.3 });
    c.page.line(c.left, c.y, c.left + c.width, c.y, { color: CYAN, width: 0.9 });
    c.space(4);
  };
  const kv = (rows: [string, string, string, string][]) =>
    c.table(
      [
        { header: "", width: 86, label: true },
        { header: "", width: (c.width - 172) / 2 },
        { header: "", width: 86, label: true },
        { header: "", width: 0 },
      ],
      rows.map((r) => ({ cells: r.map((x) => x || "—") })),
      { header: false, size: 8, boxed: true, padY: 2.6 },
    );
  const notes = (rows: [string, string | null][]) =>
    c.table(
      [
        { header: "", width: 120, label: true },
        { header: "", width: 0 },
      ],
      rows.map(([k, v]) => ({ cells: [k, v?.trim() || "—"] })),
      { header: false, size: 8, boxed: true, padY: 3 },
    );
  const zebra = <T,>(rows: T[], map: (r: T) => string[]) => rows.map((r, i) => ({ cells: map(r), fill: i % 2 ? SOFT : undefined }));
  const tableOr = (cols: Column[], rows: TableRow[], emptyText: string, opts: TableOptions) =>
    rows.length ? c.table(cols, rows, { headerFill: BRAND, size: 7.8, ...opts }) : c.paragraph(emptyText, { font: "italic", size: 8, color: MUTED });

  const responsible = [wo.supervisor ? `Supervisor: ${wo.supervisor}` : `Registró: ${log.reportedBy.name}`, wo.resident ? `Residente: ${wo.resident}` : null].filter(Boolean).join(" · ");
  const sub = (text: string) => {
    c.space(6);
    c.paragraph(text, { font: "bold", size: 8.2, color: BRAND });
    c.space(2);
  };

  // 1. Datos generales
  heading("Datos generales");
  kv([
    ["Proyecto", wo.project, "N° de parte", log.number ?? "Sin número"],
    ["Orden de trabajo", `${wo.number}${wo.quote ? ` (${wo.quote})` : ""}`, "Cliente", `${wo.client ?? "—"}${wo.clientRuc ? ` · RUC ${wo.clientRuc}` : ""}`],
    ["Lugar / planta", wo.location ?? "—", "TAG / equipo", log.equipmentTag ?? "—"],
    ["Tipo de mant.", log.maintenanceType ? (MAINTENANCE_TYPE_LABEL[log.maintenanceType] ?? log.maintenanceType) : "—", "Taller", log.workshop ? (WORKSHOP_LABEL[log.workshop] ?? log.workshop) : "—"],
    ["Fecha", reportDate(log.date), "Turno", `${log.shift === "DIA" ? "Día" : "Noche"}${log.shiftStart && log.shiftEnd ? ` · ${log.shiftStart} a ${log.shiftEnd}` : ""}`],
    ["Jornada laboral", workdayLabel(log.shift, log.shiftStart, log.shiftEnd), "Clima", log.weather ?? "No registrado"],
    ["Personal en obra", `${log.totals.workers} ${log.totals.workers === 1 ? "persona" : "personas"} · ${n2.format(log.totals.manHours)} HH`, "Responsable", responsible],
  ]);

  // 2. Checklist y SSOMA
  heading("Checklist y control SSOMA");
  const check = (v: string | null) => (v ? (SAFETY_CHECK_TEXT[v] ?? v) : "Sin verificar en el parte");
  const yesNoText = (v: boolean | null) => (v == null ? "[ ] Sí   [ ] No   (sin responder)" : v ? "[X] Sí   [ ] No" : "[ ] Sí   [X] No");
  notes([
    ...DAILY_LOG_CHECKS.map((k) => [DAILY_LOG_CHECK_LABEL[k], yesNoText(log.checks[k])] as [string, string | null]),
    ["Charla de 5 minutos", log.talkTopic ? `${log.talkTopic}${log.talkAttendees != null ? ` (${log.talkAttendees} asistentes)` : ""}` : "No registrada."],
    ["ATS (Análisis de Trabajo Seguro)", check(log.atsCheck)],
    ["PETAR (trabajo de alto riesgo)", check(log.petarCheck)],
    ["Condiciones de seguridad", log.safetyNotes ?? "Sin observaciones."],
    ["Ocurrencias e incidentes", log.incidents ?? "Sin incidentes ni accidentes reportados."],
  ]);

  // 3. Resumen de actividades (lista numerada)
  heading("Resumen de actividades");
  const auto = log.progress.map((p) => `${p.code} ${p.description}: ${qty.format(p.executedQty)} ${p.unit} en el día (acumulado ${qty.format(p.cumulativeQty)} de ${qty.format(p.plannedQty)} ${p.unit}).`);
  const activities = log.activities.length ? log.activities : auto;
  if (activities.length) {
    c.table(
      [
        { header: "", width: 20, align: "right" },
        { header: "", width: 0 },
      ],
      activities.map((a, i) => ({ cells: [`${i + 1}.`, a.replace(/\s*\r?\n\s*/g, " ")] })),
      { header: false, size: 8, padY: 1.6 },
    );
    if (!log.activities.length) c.paragraph("Actividades tomadas del avance registrado por partida.", { font: "italic", size: 7, color: MUTED });
  } else {
    c.paragraph("Sin actividades registradas.", { font: "italic", size: 8, color: MUTED });
  }

  // 4. Observaciones y hallazgos
  heading("Observaciones y hallazgos");
  notes([
    ["Hallazgos y observaciones", (log.findings ?? log.notes) || "Sin observaciones."],
    ["Interferencias y restricciones", log.interferences ?? "Sin interferencias reportadas."],
    ...(log.findings && log.notes ? ([["Notas del turno", log.notes]] as [string, string | null][]) : []),
    ...(log.reviewNote ? ([["Observación del revisor", `${log.reviewNote}${log.reviewedBy ? ` (${log.reviewedBy} · ${reportDateTime(log.reviewedAt)})` : ""}`]] as [string, string | null][]) : []),
  ]);

  // 5. Mediciones y pruebas
  heading("Mediciones y pruebas");
  tableOr(
    [
      { header: "N°", width: 22, align: "center" },
      { header: "Ítem / parámetro", width: 0 },
      { header: "Unidad", width: 46, align: "center" },
      { header: "Medido", width: 70, align: "right" },
      { header: "Referencia", width: 70, align: "right" },
      { header: "Error %", width: 60, align: "right" },
    ],
    zebra(
      log.measurements.map((m, i) => ({ m, i })),
      ({ m, i }) => [String(i + 1), m.item, m.unit || "—", m.value, m.reference ?? "—", m.error == null ? "—" : `${m.error > 0 ? "+" : ""}${n2.format(m.error)} %`],
    ),
    "No se registraron mediciones.",
    {},
  );
  if (log.measurements.some((m) => m.error != null)) {
    c.space(2);
    c.paragraph("Error % = (medido - referencia) / referencia x 100.", { font: "italic", size: 7, color: MUTED });
  }

  // 6. Recursos y avance
  heading("Recursos y avance");
  c.paragraph("6.1 Avance físico por partida", { font: "bold", size: 8.2, color: BRAND });
  c.space(2);
  const progressCols: Column[] = [
    { header: "Código", width: 46 },
    { header: "Descripción", width: 0 },
    { header: "Und", width: 28, align: "center" },
    { header: "Del día", width: 50, align: "right" },
    { header: "Acum. anterior", width: 56, align: "right" },
    { header: "Acum. actual", width: 54, align: "right" },
    { header: "Contratado", width: 54, align: "right" },
    { header: "% avance", width: 42, align: "right" },
  ];
  tableOr(
    progressCols,
    zebra(log.progress, (p) => [
      p.code,
      p.description + (p.notes ? ` — ${p.notes}` : ""),
      p.unit,
      qty.format(p.executedQty),
      qty.format(p.previousQty),
      qty.format(p.cumulativeQty),
      qty.format(p.plannedQty),
      p.plannedQty > 0 ? `${n2.format((p.cumulativeQty / p.plannedQty) * 100)} %` : "—",
    ]),
    "Sin avance físico registrado en el turno.",
    {},
  );
  c.space(2);
  c.paragraph(
    log.status === "APROBADO"
      ? "Acumulado anterior: partes aprobados de fechas previas. Acumulado actual = anterior + metrado del día."
      : "Acumulado anterior: partes aprobados de fechas previas. El metrado del día se suma al acumulado oficial y a la Curva S cuando el parte es aprobado.",
    { font: "italic", size: 7, color: MUTED },
  );

  sub("6.2 Personal");
  const laborCols: Column[] = [
    { header: "Colaborador", width: 0 },
    { header: "DNI", width: 50, align: "center" },
    { header: "Cargo / especialidad", width: 96 },
    { header: "Partida", width: 42, align: "center" },
    { header: "HN", width: 36, align: "right" },
    { header: "H 25 %", width: 36, align: "right" },
    { header: "H 35 %", width: 36, align: "right" },
    { header: "Total HH", width: 44, align: "right" },
  ];
  const sum = (f: (l: (typeof log.labor)[number]) => number) => n2.format(log.labor.reduce((s, l) => s + f(l), 0));
  tableOr(
    laborCols,
    log.labor.length
      ? [
          ...zebra(log.labor, (l) => [
            l.worker || (l.headcount > 1 ? `Cuadrilla de ${l.headcount}` : "—"),
            l.dni ?? "—",
            l.position,
            l.wbs ?? "—",
            n2.format(l.normalHours * l.headcount),
            n2.format(l.overtime25Hours * l.headcount),
            n2.format(l.overtime35Hours * l.headcount),
            n2.format(l.manHours),
          ]),
          {
            kind: "total" as const,
            cells: [`TOTAL · ${log.totals.workers} ${log.totals.workers === 1 ? "persona" : "personas"}`, "", "", "", sum((l) => l.normalHours * l.headcount), sum((l) => l.overtime25Hours * l.headcount), sum((l) => l.overtime35Hours * l.headcount), n2.format(log.totals.manHours)],
          },
        ]
      : [],
    "Sin personal registrado.",
    { totalFill: SOFT },
  );

  sub("6.3 Equipos e instrumentos");
  tableOr(
    [
      { header: "Equipo / instrumento", width: 0 },
      { header: "Partida", width: 56, align: "center" },
      { header: "Operación efectiva (h)", width: 84, align: "right" },
      { header: "Standby (h)", width: 60, align: "right" },
      { header: "Total (h)", width: 52, align: "right" },
    ],
    zebra(log.equipment, (e) => [`${e.name}${e.detail ? ` (${e.detail})` : ""}`, e.wbs ?? "—", n2.format(e.operatingHours), n2.format(e.standbyHours), n2.format(e.operatingHours + e.standbyHours)]),
    "Sin equipos ni instrumentos en el turno.",
    {},
  );

  sub("6.4 Materiales y repuestos");
  tableOr(
    [
      { header: "Material / repuesto", width: 0 },
      { header: "Partida", width: 50, align: "center" },
      { header: "Cantidad", width: 76, align: "right" },
      { header: "Vale de salida", width: 110, align: "center" },
    ],
    zebra(log.materials, (m) => [m.name, m.wbs ?? "—", `${qty.format(m.quantity)} ${m.unit}`, m.documentRef ?? "—"]),
    "Sin consumo de materiales.",
    {},
  );
  if (log.materials.length) {
    c.space(2);
    c.paragraph("Consumo declarado sobre el material despachado a la OT con vale de salida. La salida de almacén (kardex) se registró en el vale; el parte no genera una segunda salida.", { font: "italic", size: 7, color: MUTED });
  }

  // 7. Panel fotográfico: 2 columnas, marco azul con banda (n° y fecha/hora), foto 4:3 y pie debajo
  heading("Panel de evidencias fotográficas", 230);
  if (d.photos.length === 0) c.paragraph("El parte no tiene fotos registradas.", { font: "italic", size: 8, color: MUTED });
  const gap = 10;
  const band = 13;
  const boxW = (c.width - gap) / 2;
  const boxH = boxW * 0.75;
  const handles = d.photos.map((p) => ({ caption: p.caption, takenAt: p.takenAt ?? null, handle: pdf.addImage(p.image) }));
  for (let i = 0; i < handles.length; i += 2) {
    const pair = handles.slice(i, i + 2);
    const captions = pair.map((p, k) => wrapText(`Foto ${i + k + 1}. ${p.caption}`, boxW - 8, "regular", 7.6));
    const capH = Math.max(...captions.map((l) => l.length)) * 9.4 + 6;
    c.ensure(band + boxH + capH + 10);
    pair.forEach((p, k) => {
      const x = c.left + k * (boxW + gap);
      c.page.rect(x, c.y, boxW, band, { fill: BRAND });
      c.page.text(x + 5, c.y + 9.2, `FOTO N° ${String(i + k + 1).padStart(2, "0")}`, { font: "bold", size: 7.4, color: [1, 1, 1] });
      const when = p.takenAt ? `Registrada ${reportDateTime(p.takenAt)}` : log.date;
      c.page.text(x + boxW - 5 - measure(when, "regular", 7), c.y + 9.2, when, { size: 7, color: [1, 1, 1] });
      const top = c.y + band;
      c.page.rect(x, c.y, boxW, band + boxH + capH, { stroke: BRAND, lineWidth: 1.2 });
      const scale = Math.min((boxW - 8) / p.handle.width, (boxH - 8) / p.handle.height);
      const w = p.handle.width * scale;
      const h = p.handle.height * scale;
      c.page.image(p.handle, x + (boxW - w) / 2, top + (boxH - h) / 2, w, h);
      c.page.line(x, top + boxH, x + boxW, top + boxH, { color: CYAN, width: 0.8 });
      captions[k]!.forEach((line, j) => c.page.text(x + 4, top + boxH + 9.5 + j * 9.4, line, { size: 7.6, color: INK }));
    });
    c.y += band + boxH + capH + 10;
  }
  if (d.missingPhotos > 0) c.paragraph(`${d.missingPhotos} foto(s) registrada(s) no se encontraron o no se pudieron incluir en el documento.`, { size: 7.4, color: WARN });

  // Firmas: Supervisor de Campo · Residente de Obra · Supervisión del Cliente
  c.ensure(110);
  c.space(10);
  c.paragraph("CONFORMIDAD", { font: "bold", size: 9.2, color: BRAND });
  c.page.line(c.left, c.y, c.left + c.width, c.y, { color: CYAN, width: 0.9 });
  c.space(46);
  const sigGap = 24;
  const sigW = (c.width - 2 * sigGap) / 3;
  const sig = (k: number, role: string, name: string | null, org: string, detail: string) => {
    const x = c.left + k * (sigW + sigGap);
    c.page.line(x, c.y, x + sigW, c.y, { color: INK, width: 0.7 });
    const centre = (text: string, dy: number, font: "bold" | "regular", size: number, color: Rgb) => {
      const t = ellipsize(text, sigW, font, size);
      c.page.text(x + (sigW - measure(t, font, size)) / 2, c.y + dy, t, { font, size, color });
    };
    centre(role.toUpperCase(), 10, "bold", 7.8, BRAND);
    centre(name ?? "Nombre: ____________________", 20, name ? "bold" : "regular", 7.8, INK);
    centre(org, 30, "regular", 7, MUTED);
    centre(detail, 39, "regular", 7, MUTED);
  };
  const companyName = d.company.legalName;
  sig(0, "Supervisor de Campo", wo.supervisor ?? log.reportedBy.name, companyName, log.submittedAt ? `Enviado ${reportDateTime(log.submittedAt)}` : "Firma y sello");
  sig(1, "Residente de Obra", log.approvedBy?.name ?? wo.resident, companyName, log.approvedAt ? `Aprobado ${reportDateTime(log.approvedAt)}` : "Firma y sello");
  sig(2, "Supervisión del Cliente", wo.clientContact, wo.client ?? "Cliente", "Firma y sello · Fecha: ___/___/_____");
  c.space(48);

  const logo = d.logo ? pdf.addImage(d.logo) : null;
  c.finish((entry, i, total) => decorate(entry, i, total, d, logo));
  return pdf.toBuffer();
}

const LOGO_MAX_W = 120;
const LOGO_MAX_H = 40;

function decorate(entry: PageEntry, index: number, total: number, d: DailyReportPdfData, logo: ImageHandle | null) {
  const { page } = entry;
  const { log, company } = d;
  const W = page.size.width;
  const H = page.size.height;
  const x0 = MARGIN;
  const right = W - MARGIN;
  const top = MARGIN - 8;
  const bw = 176;
  const bx = right - bw;

  page.rect(x0, top, right - x0, 3, { fill: BRAND });
  let textX = x0;
  if (logo) {
    const scale = Math.min(LOGO_MAX_W / logo.width, LOGO_MAX_H / logo.height);
    const lw = logo.width * scale;
    const lh = logo.height * scale;
    page.image(logo, x0, top + 8 + (LOGO_MAX_H - lh) / 2, lw, lh);
    textX = x0 + lw + 10;
  }
  const textW = bx - 12 - textX;
  page.text(textX, top + 20, ellipsize(company.legalName, textW, "bold", logo ? 9.5 : 12), { font: "bold", size: logo ? 9.5 : 12, color: logo ? INK : BRAND });
  page.text(textX, top + 31, ellipsize(`RUC ${company.ruc}${company.address ? `  ·  ${company.address}` : ""}`, textW, "regular", 7), { size: 7, color: MUTED });
  page.text(x0, top + 63, "INFORME DIARIO DE CAMPO", { font: "bold", size: 11, color: INK });
  const status = DAILY_REPORT_STATUS[log.status] ?? log.status;
  page.text(x0 + measure("INFORME DIARIO DE CAMPO", "bold", 11) + 10, top + 63, status, { font: "bold", size: 7.6, color: log.status === "APROBADO" ? OK : WARN });

  const box: [string, string][] = [
    ["Parte N°", log.number ?? "—"],
    ["OT", log.workOrder.number],
    ["Fecha", `${log.date.slice(8, 10)}/${log.date.slice(5, 7)}/${log.date.slice(0, 4)} · ${log.shift === "DIA" ? "Día" : "Noche"}`],
    ["Hoja", `${index + 1} de ${total}`],
  ];
  const rh = 13.5;
  const by = top + 8;
  page.rect(bx, by, bw, rh * box.length, { stroke: RULE, lineWidth: 0.6 });
  page.line(bx + 50, by, bx + 50, by + rh * box.length, { color: RULE, width: 0.4 });
  box.forEach(([k, v], i) => {
    if (i) page.line(bx, by + i * rh, bx + bw, by + i * rh, { color: RULE, width: 0.4 });
    page.text(bx + 5, by + i * rh + 9.5, k, { size: 7, color: MUTED });
    page.text(bx + 56, by + i * rh + 9.5, ellipsize(v, bw - 60, "bold", 7.8), { font: "bold", size: 7.8, color: INK });
  });
  page.line(x0, top + 70, right, top + 70, { color: INK, width: 0.8 });

  const fy = H - MARGIN - 10;
  page.line(x0, fy, right, fy, { color: CYAN, width: 0.6 });
  page.text(x0, fy + 10, `${company.legalName}  ·  Soluciones en Automatización & Tecnología`, { size: 6.8, color: MUTED });
  const r = `${log.number ?? ""}  ·  Página ${index + 1} de ${total}`;
  page.text(right - measure(r, "regular", 6.8), fy + 10, r, { size: 6.8, color: MUTED });
}
