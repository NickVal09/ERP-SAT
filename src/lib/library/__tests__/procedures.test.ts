import { describe, expect, it } from "vitest";
import { ACTIVITY_GUIDES, findProcedure, guidesFor, PROCEDURES } from "@/lib/library/procedures";
import { activityTableRows, buildLibraryDocx, buildProcedureDocx, procedureFileName } from "@/lib/export/procedure-docx";

const opts = { company: { legalName: "SAT INDUSTRIALES S.A.C.", ruc: "20539249640" }, logo: null, issued: "2026-11-08" };

async function documentXml(buf: Buffer) {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(buf);
  return zip.file("word/document.xml")!.async("string");
}

describe("biblioteca técnica", () => {
  it("códigos únicos y cada actividad apunta a procedimientos existentes", () => {
    const codes = PROCEDURES.map((p) => p.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const g of ACTIVITY_GUIDES) for (const c of g.documents) expect(findProcedure(c), `${g.activity} → ${c}`).not.toBeNull();
    for (const p of PROCEDURES) {
      expect(p.steps.length).toBeGreaterThan(0);
      expect(p.hazards.length).toBeGreaterThan(0);
      expect(p.acceptance.length).toBeGreaterThan(0);
    }
    expect(findProcedure("pets-ele-001")?.title).toMatch(/bandeja/);
  });

  it("asocia las partidas del APU con su PETS por la descripción", () => {
    const docs = (d: string) => [...new Set(guidesFor(d).flatMap((g) => g.documents))];
    expect(docs("Tendido de cable NYY 3-1x50 mm² en bandeja")).toEqual(expect.arrayContaining(["PETS-ELE-001", "PRT-ELE-003"]));
    expect(docs("Montaje de tablero general TG-01")).toEqual(expect.arrayContaining(["PETS-ELE-002", "PRT-ELE-005"]));
    expect(docs("Megado y protocolo de pruebas de alimentadores")).toContain("PRT-ELE-003");
    expect(docs("Movilización y desmovilización")).toEqual([]);
    // Montaje mecánico, canalizaciones y trabajos de alto riesgo
    expect(docs("Instalación de bandeja portacables 300 mm")).toEqual(expect.arrayContaining(["PETS-ELE-007", "PETS-SEG-002"]));
    expect(docs("Montaje de placas de anclaje y estructura metálica")).toContain("PETS-MEC-002");
    expect(docs("Soldadura de soportes en obra")).toContain("PETS-SEG-003");
    expect(docs("Limpieza interior de tanque de agua")).toEqual(expect.arrayContaining(["PETS-SEG-004", "PETS-SEG-001"]));
  });

  it("los PETS de alto riesgo indican el PETAR que exigen", () => {
    expect(findProcedure("PETS-SEG-001")?.petar).toEqual(["ELECTRICO_LOTO"]);
    expect(findProcedure("PETS-SEG-002")?.petar).toEqual(["ALTURA"]);
    expect(findProcedure("PETS-SEG-003")?.petar).toEqual(["CALIENTE"]);
    expect(findProcedure("PETS-SEG-004")?.petar).toEqual(["ESPACIO_CONFINADO"]);
    for (const code of ["PETS-MEC-002", "PETS-ELE-007", "PETS-ELE-002"]) {
      const p = findProcedure(code)!;
      expect(p.docType).toBe("PETS");
      expect(p.version).toMatch(/^\d/);
    }
  });

  it("genera el Word de un PETS y de la biblioteca compilada", async () => {
    const p = findProcedure("PRT-ELE-003")!;
    const one = await buildProcedureDocx(p, opts);
    expect(one.subarray(0, 2).toString()).toBe("PK");
    const xml = await documentXml(one);
    expect(xml).toContain("Criterios de aceptación");
    expect(xml).toContain("IEEE 43");
    expect(procedureFileName(p)).toMatch(/^PRT-ELE-003 .+\.docx$/);

    const all = await buildLibraryDocx(PROCEDURES, opts);
    const allXml = await documentXml(all);
    for (const q of PROCEDURES) expect(allXml).toContain(q.code);
    expect(allXml).toContain("Instrucciones estándar por actividad del APU");
    expect(activityTableRows()).toHaveLength(ACTIVITY_GUIDES.length);
  });
});
