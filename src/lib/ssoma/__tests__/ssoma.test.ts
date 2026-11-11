import { describe, expect, it } from "vitest";
import { NAV_ITEMS as MANUAL_NAV } from "@/lib/export/manual-generator";
import { buildSafetyFileDocx, safetyFileName } from "@/lib/export/safety-file-docx";
import { findProcedure } from "@/lib/library/procedures";
import { NAV_ITEMS } from "@/lib/nav";
import { canSignAs, canSsoma } from "@/lib/ssoma/access";
import {
  checklistIssues,
  colorFor,
  DEFAULT_COLOR_CODE,
  inspectionResult,
  normalizeColorCode,
  PETAR_CHECKLIST,
  PETAR_TYPES,
  periodOf,
  probabilityIndex,
  riskLevel,
  suggestedSeverity,
  type ChecklistAnswer,
} from "@/lib/ssoma/catalog";
import { safetyGate, type GateInput } from "@/lib/ssoma/gate";
import { buildIperc, compileProcedures, ipercLevels, petarFor, suggestProcedures } from "@/lib/ssoma/safety-file";

const opts = { company: { legalName: "SAT INDUSTRIALES S.A.C.", ruc: "20539249640" }, logo: null, issued: "2026-11-09" };

describe("barra lateral", () => {
  it("muestra los módulos en el orden pedido y el manual usa el mismo orden", () => {
    const labels = NAV_ITEMS.map((n) => n.label);
    expect(labels).toEqual(["Dashboard", "Cotizaciones", "Seguridad (SSOMA)", "Biblioteca y PETS", "Operaciones", "Logística", "Almacén", "RR. HH.", "Maestros", "Usuarios", "Ayuda"]);
    expect([...MANUAL_NAV]).toEqual(labels);
    expect(NAV_ITEMS.find((n) => n.key === "ssoma")?.href).toBe("/ssoma");
  });
});

describe("IPERC (RM 050-2013-TR)", () => {
  it("probabilidad = A + B + C + D, cada índice acotado a 1–3", () => {
    expect(probabilityIndex({ peopleIdx: 1, procedureIdx: 1, trainingIdx: 1, exposureIdx: 1 })).toBe(4);
    expect(probabilityIndex({ peopleIdx: 3, procedureIdx: 3, trainingIdx: 3, exposureIdx: 3 })).toBe(12);
    expect(probabilityIndex({ peopleIdx: 0, procedureIdx: 5, trainingIdx: 2, exposureIdx: 2 })).toBe(8);
  });

  it("nivel = P × S con los límites Trivial ≤ 4, Tolerable ≤ 8, Moderado ≤ 16, Importante ≤ 24, Intolerable ≤ 36", () => {
    const cases: [number, number, number, string, boolean][] = [
      [4, 1, 4, "TRIVIAL", false],
      [5, 1, 5, "TOLERABLE", false],
      [4, 2, 8, "TOLERABLE", false],
      [9, 1, 9, "MODERADO", true],
      [8, 2, 16, "MODERADO", true],
      [6, 3, 18, "IMPORTANTE", true],
      [8, 3, 24, "IMPORTANTE", true],
      [9, 3, 27, "INTOLERABLE", true],
      [12, 3, 36, "INTOLERABLE", true],
    ];
    for (const [p, s, score, level, significant] of cases) expect(riskLevel(p, s), `${p}×${s}`).toEqual({ score, level, significant });
    // la severidad se acota a 1–3
    expect(riskLevel(4, 7).score).toBe(12);
  });

  it("nivel inicial y residual de una fila", () => {
    const l = ipercLevels({ peopleIdx: 2, procedureIdx: 1, trainingIdx: 2, exposureIdx: 2, severity: 3, residualProb: 5, residualSeverity: 3 });
    expect(l.probability).toBe(7);
    expect(l.initial).toMatchObject({ score: 21, level: "IMPORTANTE", significant: true });
    expect(l.residual).toMatchObject({ score: 15, level: "MODERADO" });
    expect(ipercLevels({ peopleIdx: 1, procedureIdx: 1, trainingIdx: 1, exposureIdx: 1, severity: 1 }).residual).toBeNull();
  });

  it("sugiere la severidad por el texto del peligro", () => {
    expect(suggestedSeverity("Caída de personas a distinto nivel")).toBe(3);
    expect(suggestedSeverity("Contacto eléctrico por energización inesperada")).toBe(3);
    expect(suggestedSeverity("Cortes con herramientas manuales")).toBe(2);
  });
});

describe("PETAR: condiciones críticas", () => {
  it("cada tipo incluye las 5 condiciones comunes y claves únicas", () => {
    for (const t of PETAR_TYPES) {
      const keys = PETAR_CHECKLIST[t].map((c) => c.key);
      expect(keys.slice(0, 5)).toEqual(["ats", "habilitacion", "pets", "area", "emergencia"]);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys.length).toBeGreaterThan(5);
    }
  });

  it("no se emite con condiciones en NO o sin responder; N.A. es válido", () => {
    const items = PETAR_CHECKLIST.ALTURA;
    const all = (a: ChecklistAnswer) => Object.fromEntries(items.map((i) => [i.key, a])) as Record<string, ChecklistAnswer>;
    expect(checklistIssues(items, all("SI"))).toEqual([]);
    expect(checklistIssues(items, { ...all("SI"), clima: "NA" })).toEqual([]);
    const no = checklistIssues(items, { ...all("SI"), anclaje: "NO" });
    expect(no).toHaveLength(1);
    expect(no[0]).toMatch(/^No cumple: Puntos de anclaje/);
    const { rescate: _omit, ...missing } = all("SI");
    expect(checklistIssues(items, missing)).toEqual([expect.stringMatching(/^Sin responder: Plan de rescate/)]);
  });
});

describe("firmas y permisos SSOMA", () => {
  const u = (roles: string[], permissions: string[] = []) => ({ roles, permissions });
  it("el casillero del supervisor SSOMA solo lo firma el rol SSOMA (o ADMIN)", () => {
    expect(canSignAs(u(["SSOMA"]), "SUPERVISOR_SSOMA")).toBe(true);
    expect(canSignAs(u(["RESIDENTE"]), "SUPERVISOR_SSOMA")).toBe(false);
    expect(canSignAs(u(["GERENTE_TECNICO"]), "SUPERVISOR_SSOMA")).toBe(false);
    expect(canSignAs(u(["ADMIN"]), "SUPERVISOR_SSOMA")).toBe(true);
  });
  it("el casillero del residente lo firma el residente o la gerencia técnica", () => {
    expect(canSignAs(u(["RESIDENTE"]), "RESIDENTE")).toBe(true);
    expect(canSignAs(u(["GERENTE_TECNICO"]), "RESIDENTE")).toBe(true);
    expect(canSignAs(u(["SSOMA"]), "RESIDENTE")).toBe(false);
    expect(canSignAs(u(["SUPERVISOR"]), "RESIDENTE")).toBe(false);
  });
  it("los permisos salen de la matriz ssoma:<acción>", () => {
    expect(canSsoma(u(["SUPERVISOR"], ["ssoma:VIEW", "ssoma:CREATE"]), "CREATE")).toBe(true);
    expect(canSsoma(u(["SUPERVISOR"], ["ssoma:VIEW", "ssoma:CREATE"]), "UPDATE")).toBe(false);
    expect(canSsoma(u(["COMERCIAL"]), "VIEW")).toBe(false);
    expect(canSsoma(u(["ADMIN"]), "DELETE")).toBe(true);
  });
});

describe("inspección pre-uso y cinta del mes", () => {
  it("periodo y color por defecto", () => {
    expect(periodOf("2026-11-09")).toBe("2026-11");
    expect(colorFor("2026-01").name).toBe("Blanco");
    expect(colorFor("2026-11").name).toBe("Rojo");
    expect(colorFor("2026-12").name).toBe("Naranja");
    expect(DEFAULT_COLOR_CODE).toHaveLength(12);
  });

  it("normaliza el código guardado y respeta el personalizado", () => {
    expect(normalizeColorCode(null)).toBe(DEFAULT_COLOR_CODE);
    expect(normalizeColorCode([{ name: "Azul", hex: "#00f" }])).toBe(DEFAULT_COLOR_CODE);
    const custom = DEFAULT_COLOR_CODE.map((c, i) => (i === 10 ? { name: "  Morado  ", hex: "#7c3aed" } : i === 0 ? { name: "", hex: "rojo" } : c));
    const n = normalizeColorCode(custom);
    expect(n[10]).toEqual({ name: "Morado", hex: "#7c3aed" });
    expect(n[0]).toEqual(DEFAULT_COLOR_CODE[0]);
    expect(colorFor("2026-11", n).name).toBe("Morado");
  });

  it("APTO si ningún punto quedó deficiente (null = no aplica)", () => {
    expect(inspectionResult({ carcasa: true, cable: true, calibracion: null })).toBe("APTO");
    expect(inspectionResult({ carcasa: true, cable: false })).toBe("NO_APTO");
  });
});

describe("legajo técnico de seguridad", () => {
  const tasks = [
    { wbsItemId: "w1", code: "01.01", description: "Instalación de bandeja portacables 300 mm", procedureCodes: suggestProcedures("Instalación de bandeja portacables 300 mm") },
    { wbsItemId: "w2", code: "01.02", description: "Montaje de tablero general TG-01", procedureCodes: suggestProcedures("Montaje de tablero general TG-01") },
    { wbsItemId: "w3", code: "01.03", description: "Movilización y desmovilización", procedureCodes: suggestProcedures("Movilización y desmovilización") },
  ];

  it("vincula cada partida con sus PETS y calcula los PETAR exigidos", () => {
    expect(tasks[0]!.procedureCodes).toEqual(expect.arrayContaining(["PETS-ELE-007", "PETS-SEG-002"]));
    expect(tasks[1]!.procedureCodes).toEqual(expect.arrayContaining(["PETS-ELE-002", "PETS-MEC-001", "PRT-ELE-005"]));
    expect(tasks[2]!.procedureCodes).toEqual([]);
    expect(petarFor(tasks[0]!.procedureCodes)).toEqual(["ALTURA"]);
    expect(petarFor(["PETS-SEG-001", "PETS-SEG-002", "PETS-SEG-003", "PETS-SEG-004"])).toEqual(["ALTURA", "CALIENTE", "ESPACIO_CONFINADO", "ELECTRICO_LOTO"]);
    expect(petarFor(["PETS-ELE-001", "NO-EXISTE"])).toEqual([]);
  });

  it("agrupa los PETS de la obra con sus partidas (orden de aparición)", () => {
    const shared = [
      { wbsItemId: "a", code: "1", description: "x", procedureCodes: ["PETS-ELE-007", "PETS-SEG-002"] },
      { wbsItemId: "b", code: "2", description: "y", procedureCodes: ["pets-seg-002", "DOC-CLIENTE-01", "NO-EXISTE"] },
    ];
    const uploaded = new Map([["DOC-CLIENTE-01", { code: "DOC-CLIENTE-01", version: "2", title: "Estándar del cliente", docType: "PETS" }]]);
    const list = compileProcedures(shared, uploaded);
    expect(list.map((p) => p.code)).toEqual(["PETS-ELE-007", "PETS-SEG-002", "DOC-CLIENTE-01"]);
    expect(list.find((p) => p.code === "PETS-SEG-002")).toMatchObject({ petar: ["ALTURA"], wbsItemIds: ["a", "b"] });
    expect(list.find((p) => p.code === "DOC-CLIENTE-01")).toMatchObject({ petar: [], version: "2", wbsItemIds: ["b"] });
  });

  it("arma la IPERC inicial con una fila por peligro de cada PETS (sin protocolos)", () => {
    const rows = buildIperc(tasks);
    const expected = tasks.flatMap((t) => t.procedureCodes.map((c) => findProcedure(c)!).filter((p) => p.docType === "PETS")).reduce((n, p) => n + p.hazards.length, 0);
    expect(rows).toHaveLength(expected);
    expect(rows.some((r) => r.procedureCode.startsWith("PRT-"))).toBe(false);
    for (const r of rows) {
      const l = ipercLevels(r);
      expect(l.probability).toBe(7);
      expect(l.residual!.score).toBeLessThanOrEqual(l.initial.score);
      expect(r.controls.length).toBeGreaterThan(0);
    }
    expect(rows.find((r) => /ca[ií]da de personas/i.test(r.hazard))?.severity).toBe(3);
  });

  it("genera el legajo en Word con IPERC apaisada y anexo de PETS", async () => {
    const procs = compileProcedures(tasks);
    const iperc = buildIperc(tasks);
    const buf = await buildSafetyFileDocx(
      {
        wo: { number: "OT-26-0001", title: "Instalación de tablero general", client: "Cliente Demo S.A.C.", quoteCode: "SAT-26-PE-0002", location: "Nave de molienda", plannedStart: "2026-11-16", plannedEnd: "2026-12-12", resident: "Residente", supervisor: "Supervisor" },
        compiledAt: "2026-11-09T10:00:00.000Z",
        petarTypes: petarFor(procs.map((p) => p.code)),
        tasks: tasks.map((t) => ({ code: t.code, description: t.description, procedureCodes: t.procedureCodes, petar: petarFor(t.procedureCodes) })),
        procedures: procs,
        iperc: iperc.map((r) => ({ ...r, responsible: null })),
        annex: procs.map((p) => findProcedure(p.code)!),
      },
      opts,
    );
    expect(buf.subarray(0, 2).toString()).toBe("PK");
    const JSZip = (await import("jszip")).default;
    const xml = await (await JSZip.loadAsync(buf)).file("word/document.xml")!.async("string");
    expect(xml).toContain("LEGAJO TÉCNICO DE SEGURIDAD");
    expect(xml).toContain("Matriz IPERC");
    expect(xml).toContain('w:orient="landscape"');
    for (const p of procs) expect(xml).toContain(p.code);
    expect(safetyFileName("OT-26-0001")).toBe("Legajo de Seguridad OT-26-0001.docx");
  });
});

describe("bloqueo SSOMA del parte diario", () => {
  const fit = { sctrExpiry: "2027-01-31", emoExpiry: "2027-06-30", emoResult: "APTO" as const };
  const base: GateInput = {
    logDate: "2026-11-18",
    talk: { topic: "Uso de arnés y línea de vida", attendeeCount: 6 },
    workers: [{ name: "Quispe Mamani, J. C.", ...fit }],
    tasks: [
      { wbsItemId: "w1", code: "02.01", description: "Bandejas portacables", petar: ["ALTURA"] },
      { wbsItemId: "w2", code: "02.02", description: "Conexionado", petar: [] },
    ],
    permits: [{ number: "PETAR-26-0001", type: "ALTURA", status: "AUTORIZADO", wbsItemIds: ["w1"] }],
  };
  const keysFailing = (i: GateInput) => safetyGate(i).items.filter((x) => !x.ok).map((x) => x.key);

  it("deja pasar el parte con charla, personal habilitado y PETAR firmado", () => {
    const r = safetyGate(base);
    expect(r.ok).toBe(true);
    expect(r.blocks).toEqual([]);
    expect(r.items.map((i) => i.key)).toEqual(["CHARLA", "HABILITACION", "PETAR"]);
  });

  it("bloquea sin charla de 5 minutos o sin asistentes", () => {
    expect(keysFailing({ ...base, talk: null })).toEqual(["CHARLA"]);
    expect(keysFailing({ ...base, talk: { topic: "  ", attendeeCount: 4 } })).toEqual(["CHARLA"]);
    expect(keysFailing({ ...base, talk: { topic: "Orden y limpieza", attendeeCount: 0 } })).toEqual(["CHARLA"]);
  });

  it("bloquea si un trabajador tiene el SCTR o el EMO vencido", () => {
    const r = safetyGate({ ...base, workers: [...base.workers, { name: "Rojas, P.", ...fit, sctrExpiry: "2026-11-10" }] });
    expect(r.ok).toBe(false);
    expect(r.blocks.join(" ")).toMatch(/Rojas, P\.: SCTR vencido el 2026-11-10/);
    expect(keysFailing({ ...base, workers: [{ name: "Sin EMO", ...fit, emoExpiry: null }] })).toEqual(["HABILITACION"]);
    expect(keysFailing({ ...base, workers: [{ name: "No apto", ...fit, emoResult: "NO_APTO" }] })).toEqual(["HABILITACION"]);
  });

  it("exige un PETAR autorizado o cerrado del tipo y la partida de alto riesgo", () => {
    const permit = base.permits[0]!;
    expect(keysFailing({ ...base, permits: [] })).toEqual(["PETAR"]);
    expect(keysFailing({ ...base, permits: [{ ...permit, status: "BORRADOR" }] })).toEqual(["PETAR"]);
    expect(keysFailing({ ...base, permits: [{ ...permit, status: "ANULADO" }] })).toEqual(["PETAR"]);
    expect(keysFailing({ ...base, permits: [{ ...permit, type: "CALIENTE" }] })).toEqual(["PETAR"]);
    expect(keysFailing({ ...base, permits: [{ ...permit, wbsItemIds: ["otra"] }] })).toEqual(["PETAR"]);
    expect(keysFailing({ ...base, permits: [{ ...permit, status: "CERRADO" }] })).toEqual([]);
    // Un PETAR sin partidas cubre toda la obra ese día
    expect(keysFailing({ ...base, permits: [{ ...permit, wbsItemIds: [] }] })).toEqual([]);
    // Sin partidas de alto riesgo trabajadas no hace falta PETAR
    expect(keysFailing({ ...base, tasks: [base.tasks[1]!], permits: [] })).toEqual([]);
    expect(safetyGate({ ...base, permits: [] }).blocks[0]).toMatch(/Trabajo en altura para la partida 02\.01/);
  });
});
