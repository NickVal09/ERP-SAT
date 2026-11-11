/**
 * Legajo Técnico de Seguridad de una OT en Word (.docx): datos de la obra, PETS por
 * partida, PETAR exigidos, matriz IPERC (hoja apaisada) y, como anexo, el texto
 * completo de cada PETS del legajo. Función pura (los datos llegan del servidor).
 */
import { AlignmentType, Document, PageOrientation, Packer, type Paragraph, type Table } from "docx";
import { BRAND_HEX, COMPANY_NAME } from "@/lib/brand";
import type { Procedure } from "@/lib/library/procedures";
import { IPERC_INDEX, PETAR_LABEL, RISK_LABEL, type PetarType } from "@/lib/ssoma/catalog";
import { ipercLevels } from "@/lib/ssoma/safety-file";
import {
  CONTENT,
  date,
  FONT,
  footer,
  grid,
  header,
  heading,
  logoParagraph,
  NUMBERING,
  PAGE,
  para,
  procedureBody,
  SECTION_PAGE,
  signatures,
  SIZE,
  type ProcedureDocxOptions,
} from "./procedure-docx";

export interface SafetyFileDocInput {
  wo: { number: string; title: string; client: string | null; quoteCode: string | null; location: string | null; plannedStart: string | null; plannedEnd: string | null; resident: string | null; supervisor: string | null };
  compiledAt: string | null;
  petarTypes: PetarType[];
  tasks: { code: string; description: string; procedureCodes: string[]; petar: PetarType[] }[];
  procedures: { code: string; title: string; version: string; docType: string; petar: PetarType[]; wbsItemIds: string[] }[];
  iperc: {
    activity: string;
    task: string | null;
    hazard: string;
    risk: string;
    peopleIdx: number;
    procedureIdx: number;
    trainingIdx: number;
    exposureIdx: number;
    severity: number;
    controls: string;
    residualProb: number | null;
    residualSeverity: number | null;
    responsible: string | null;
  }[];
  /** PETS completos para el anexo (los de la biblioteca estándar) */
  annex: Procedure[];
}

export const safetyFileName = (woNumber: string) => `Legajo de Seguridad ${woNumber}.docx`;

/** Ancho útil de la hoja apaisada: 16838 − 2 × 1000 = 14838 twips (suma de las columnas de la IPERC). */

export async function buildSafetyFileDocx(d: SafetyFileDocInput, o: ProcedureDocxOptions): Promise<Buffer> {
  const kicker = "Legajo técnico de seguridad";
  const sub = `${d.wo.title}`.slice(0, 90);

  const summary: (Paragraph | Table)[] = [
    ...logoParagraph(o.logo, 200),
    para("", { after: 300 }),
    para("LEGAJO TÉCNICO DE SEGURIDAD", { style: { bold: true, size: 40, color: BRAND_HEX.navy } }),
    para(`Orden de trabajo ${d.wo.number} · ${d.wo.title}`, { after: 200, style: { size: 24, color: BRAND_HEX.blue } }),
    grid(
      [
        { head: "Dato", width: 2600 },
        { head: "Detalle", width: CONTENT - 2600 },
      ],
      [
        ["Empresa", `${o.company.legalName || COMPANY_NAME} · RUC ${o.company.ruc}`],
        ["Cliente", d.wo.client ?? "—"],
        ["Cotización adjudicada", d.wo.quoteCode ?? "—"],
        ["Lugar", d.wo.location ?? "—"],
        ["Plazo", d.wo.plannedStart ? `${date(d.wo.plannedStart)} – ${d.wo.plannedEnd ? date(d.wo.plannedEnd) : "…"}` : "—"],
        ["Residente de obra", d.wo.resident ?? "—"],
        ["Supervisor", d.wo.supervisor ?? "—"],
        ["Compilado", d.compiledAt ? date(d.compiledAt.slice(0, 10)) : "—"],
        ["Emisión de este documento", date(o.issued)],
      ],
    ),
    heading("1. Permisos de trabajo de alto riesgo exigidos (PETAR)"),
    para(
      d.petarTypes.length
        ? `La obra exige: ${d.petarTypes.map((t) => PETAR_LABEL[t]).join("; ")}. Ningún trabajo de alto riesgo se inicia sin el PETAR del día firmado por el supervisor SSOMA y el residente; el parte diario no se envía ni se aprueba sin él.`
        : "Las partidas de la obra no exigen PETAR. Si en campo aparece un trabajo de alto riesgo, se emite el PETAR correspondiente antes de iniciarlo.",
    ),
    heading("2. PETS por partida"),
    grid(
      [
        { head: "Partida", width: 1100 },
        { head: "Descripción", width: 4206 },
        { head: "PETS / instructivos", width: 2600 },
        { head: "PETAR", width: 2000 },
      ],
      d.tasks.map((t) => [t.code, t.description, t.procedureCodes.join(", ") || "—", t.petar.map((p) => PETAR_LABEL[p]).join(", ") || "—"]),
    ),
    heading("3. Procedimientos del legajo"),
    grid(
      [
        { head: "Código", width: 1700 },
        { head: "Título", width: 5306 },
        { head: "Versión", width: 1000, align: AlignmentType.CENTER },
        { head: "Partidas", width: 1900, align: AlignmentType.CENTER },
      ],
      d.procedures.map((p) => [p.code, p.title, p.version, String(p.wbsItemIds.length)]),
    ),
    para("Cada PETS se difunde a la cuadrilla antes de iniciar la tarea; la firma de cada trabajador queda registrada en el ERP (Biblioteca › Difusión).", {
      before: 120,
      style: { size: SIZE.small, italics: true, color: BRAND_HEX.subtle },
    }),
    para("", { after: 200 }),
    signatures(),
  ];

  const idx = (n: number, list: readonly string[]) => `${n} · ${list[n - 1] ?? ""}`;
  const ipercRows = d.iperc.map((r, i) => {
    const l = ipercLevels(r);
    return [
      String(i + 1),
      `${r.activity}${r.task ? `\n${r.task}` : ""}`,
      r.hazard,
      r.risk,
      `${r.peopleIdx}`,
      `${r.procedureIdx}`,
      `${r.trainingIdx}`,
      `${r.exposureIdx}`,
      `${l.probability}`,
      `${r.severity}`,
      `${l.initial.score} ${RISK_LABEL[l.initial.level]}`,
      `${r.controls}${r.responsible ? ` (Resp.: ${r.responsible})` : ""}`,
      l.residual ? `${l.residual.score} ${RISK_LABEL[l.residual.level]}` : "—",
    ];
  });
  const iperc: (Paragraph | Table)[] = [
    para("Matriz IPERC — identificación de peligros, evaluación de riesgos y medidas de control (RM 050-2013-TR)", { after: 100, style: { bold: true, size: SIZE.h2, color: BRAND_HEX.navy } }),
    para(
      `Probabilidad = A + B + C + D. A personas expuestas (${idx(1, IPERC_INDEX.people)}…), B procedimientos, C capacitación, D exposición; S severidad. Nivel = probabilidad × severidad: Trivial ≤ 4, Tolerable 5–8, Moderado 9–16, Importante 17–24, Intolerable 25–36. Significativo: mayor que 8.`,
      { after: 120, style: { size: SIZE.small, color: BRAND_HEX.subtle } },
    ),
    grid(
      [
        { head: "N°", width: 420, align: AlignmentType.CENTER },
        { head: "Actividad / tarea", width: 2300 },
        { head: "Peligro", width: 1700 },
        { head: "Riesgo", width: 1700 },
        { head: "A", width: 380, align: AlignmentType.CENTER },
        { head: "B", width: 380, align: AlignmentType.CENTER },
        { head: "C", width: 380, align: AlignmentType.CENTER },
        { head: "D", width: 380, align: AlignmentType.CENTER },
        { head: "IP", width: 420, align: AlignmentType.CENTER },
        { head: "S", width: 380, align: AlignmentType.CENTER },
        { head: "Nivel", width: 1200 },
        { head: "Medidas de control", width: 3998 },
        { head: "Residual", width: 1200 },
      ],
      ipercRows.length ? ipercRows : [["—", "Sin filas", "", "", "", "", "", "", "", "", "", "", ""]],
    ),
  ];

  let base = 0;
  const annex = d.annex.map((p) => {
    const children = procedureBody(p, o, base, { titleBlock: true });
    base += p.steps.length;
    return { properties: SECTION_PAGE, headers: { default: header(o, "Anexo · PETS del legajo", p.code, `Versión ${p.version}`) }, footers: { default: footer(o, `${d.wo.number} · ${p.code}`) }, children };
  });

  const doc = new Document({
    creator: o.company.legalName || COMPANY_NAME,
    title: `Legajo técnico de seguridad ${d.wo.number}`,
    styles: { default: { document: { run: { font: FONT, size: SIZE.base } } } },
    numbering: NUMBERING,
    sections: [
      { properties: SECTION_PAGE, headers: { default: header(o, kicker, d.wo.number, sub) }, footers: { default: footer(o, `Legajo ${d.wo.number}`) }, children: summary },
      {
        properties: {
          page: {
            size: { width: PAGE.width, height: PAGE.height, orientation: PageOrientation.LANDSCAPE },
            margin: { top: 1300, bottom: 1000, left: PAGE.margin, right: PAGE.margin, header: 450, footer: 450 },
          },
        },
        headers: { default: header(o, kicker, d.wo.number, "Matriz IPERC") },
        footers: { default: footer(o, `IPERC ${d.wo.number}`) },
        children: iperc,
      },
      ...annex,
    ],
  });
  return Packer.toBuffer(doc);
}
