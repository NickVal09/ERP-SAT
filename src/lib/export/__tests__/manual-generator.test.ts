import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { adminManual } from "@/lib/manuals/admin-manual";
import { userManual } from "@/lib/manuals/user-manual";
import { buildManualDocx, manualFileName, type ManualContext } from "../manual-generator";

const CTX: ManualContext = { logo: null, company: { legalName: "SAT INDUSTRIALES S.A.C.", ruc: "20000000001" } };

async function documentText(bytes: Buffer) {
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file("word/document.xml")!.async("string");
  return { zip, text: xml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
}

describe("Manuales en Word (docx)", () => {
  it("manual de usuario: portada, un capítulo por rol y accesos", async () => {
    const doc = userManual({ date: "2026-11-08", version: "2.0", roles: [{ name: "Logística / Compras", access: "Almacén: todo" }] });
    const bytes = await buildManualDocx(doc, CTX);
    expect(bytes.subarray(0, 2).toString()).toBe("PK");
    const { zip, text } = await documentText(bytes);
    for (const s of ["MANUAL DE USUARIO", "Kardex", "Logística / Compras"]) expect(text).toContain(s);
    // Siete capítulos de rol, con su usuario
    for (const u of ["comercial@sat.local", "gerencia@sat.local", "finanzas@sat.local", "almacen@sat.local", "residente@sat.local", "supervisor@sat.local", "admin@sat.local"]) {
      expect(doc.blocks.some((b) => b.t === "h1" && b.text.includes(u))).toBe(true);
    }
    // Procedimientos clave por rol
    for (const s of ["SAT-AA-PE-NNNN", "Aprobar y firmar", "Aprobar SolPed", "Cerrar OT", "Registrar factura", "OC-AA-NNNN", "NI-AA-NNNN", "VS-AA-NNNN", "DV-AA-NNNN", "Curva S", "Tareo semanal", "SCTR", "PETS-ELE-001", "Instrucciones estándar por actividad del APU", "SSOMA", "npm.cmd run backup", "reset-password"]) {
      expect(text).toContain(s);
    }
    expect(Object.keys(zip.files).some((f) => /word\/footer\d*\.xml/.test(f))).toBe(true);
  });

  it("manual de usuario: cada paso clave lleva su diagrama (pantalla o flujo) numerado", async () => {
    const doc = userManual({ date: "2026-11-08", version: "2.0", roles: [] });
    const figures = doc.blocks.filter((b) => b.t === "screen" || b.t === "flow");
    expect(figures.length).toBeGreaterThanOrEqual(20);
    // Cada capítulo de rol (2–7) tiene al menos un diagrama
    let chapter = 0;
    const perChapter = new Map<number, number>();
    for (const b of doc.blocks) {
      if (b.t === "h1") chapter++;
      if (b.t === "screen" || b.t === "flow") perChapter.set(chapter, (perChapter.get(chapter) ?? 0) + 1);
    }
    for (const c of [2, 3, 4, 5, 6, 7, 8]) expect(perChapter.get(c) ?? 0).toBeGreaterThan(0);

    const { text } = await documentText(await buildManualDocx(doc, CTX));
    expect(text).toContain(`Figura ${figures.length}.`);
    // Pantalla esquemática: barra lateral con la opción activa y campos obligatorios marcados
    expect(text).toContain("► Cotizaciones");
    expect(text).toContain("Código");
    expect(text).toContain("Guía de remisión del proveedor");
  });

  it("los diagramas producen un docx válido (celdas que terminan en párrafo)", async () => {
    const bytes = await buildManualDocx(
      {
        kind: "MANUAL DE USUARIO",
        title: "Prueba",
        subtitle: "Diagramas",
        audience: "Pruebas",
        version: "2.0",
        date: "2026-11-08",
        blocks: [
          { t: "flow", steps: ["A", "B\ndetalle", "C", "D", "E", "F", "G"], caption: "Flujo de siete pasos" },
          { t: "screen", title: "Almacén", nav: "Almacén", visible: ["Dashboard", "Almacén"], buttons: ["Guardar"], fields: [["Campo*", "x", "regla"]], caption: "Pantalla" },
        ],
      },
      CTX,
    );
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file("word/document.xml")!.async("string");
    // Ninguna celda termina en una tabla (Word la consideraría dañada)
    expect(xml).not.toMatch(/<\/w:tbl><\/w:tc>/);
    // Dos tablas de flujo (5 + 2 pasos) no quedan pegadas
    expect(xml).not.toMatch(/<\/w:tbl><w:tbl>/);
    expect(xml).toContain("Figura 2.");
  });

  it("manual técnico: base de datos, respaldo y matriz de permisos", async () => {
    const doc = adminManual({
      date: "2026-11-08",
      version: "1.0",
      models: [{ module: "Almacén", model: "StockItem", table: "inventory_balances", description: "Saldo por almacén.", fields: 6 }],
      roles: [{ code: "LOGISTICA", name: "Logística / Compras", grants: { inventory: "todo" } }],
      resources: ["inventory", "billing"],
    });
    const { text } = await documentText(await buildManualDocx(doc, CTX));
    for (const s of ["db_data", "inventory_balances", "npm.cmd run backup", "--confirmar", "Logística / Compras"]) expect(text).toContain(s);
  });

  it("nombres de archivo", () => {
    expect(manualFileName("usuario")).toBe("Manual_Usuario_ERP_SAT.docx");
    expect(manualFileName("tecnico")).toBe("Manual_Tecnico_Administracion.docx");
  });
});
