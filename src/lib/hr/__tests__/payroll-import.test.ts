import ExcelJS from "exceljs";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { REMYPE_DEFAULTS, remypeLaborCost } from "@/lib/engine/labor-remype";
import { payrollCost, payrollWage, type LaborRates } from "@/lib/hr/payroll-cost";
import { analyzePayrollRows, confirmPayrollSchema, matchJobTitle, planPayroll, type ExistingEmployee, type PayrollContext, type PayrollRow } from "@/lib/hr/payroll-import";
import { fixIsoDateCells, parsePayrollWorkbook } from "@/lib/hr/payroll-parse";
import {
  cargoCode,
  cargoDisplayName,
  cargoKey,
  colIndex,
  colLetter,
  normalizeBank,
  parseAccount,
  parseCuspp,
  parseDateCell,
  parseDocument,
  parsePension,
  resolveColumns,
  splitFullName,
} from "@/lib/hr/payroll-rules";
import { buildPayrollTemplate } from "@/lib/hr/payroll-template";

const TODAY = "2026-11-10";
const OPTS = { today: TODAY, rmv: 1230, familyAllowancePct: 0.1 };

// -----------------------------------------------------------------------------
//  Reglas de celdas
// -----------------------------------------------------------------------------

describe("reglas de celdas de la planilla", () => {
  it("DNI y carné de extranjería", () => {
    expect(parseDocument("99000001")).toEqual({ value: "99000001", kind: "DNI" });
    expect(parseDocument(" 9900 0001 ")).toMatchObject({ value: "99000001", kind: "DNI" });
    // El Excel guardó el DNI como número y perdió el cero inicial
    const padded = parseDocument("9900015");
    expect(padded).toMatchObject({ value: "09900015", kind: "DNI" });
    expect(padded.warning).toMatch(/ceros/);
    // 9 dígitos con ceros iniciales: carné de extranjería (planilla GAT)
    expect(parseDocument("009900123")).toMatchObject({ value: "009900123", kind: "CE" });
    expect(parseDocument("CE1234567")).toEqual({ value: "CE1234567", kind: "CE" });
    expect(parseDocument("1234").error).toMatch(/no es un DNI/);
    expect(parseDocument("9900000A").error).toMatch(/no es un DNI/);
    expect(parseDocument(null).error).toBe("DNI vacío.");
  });

  it("parte APELLIDOS Y NOMBRES con la regla de dos apellidos y partículas", () => {
    expect(splitFullName("QUISPE MAMANI JUAN CARLOS")).toEqual({ lastName: "QUISPE MAMANI", firstName: "JUAN CARLOS" });
    expect(splitFullName("ROJAS HUAMAN PEDRO")).toEqual({ lastName: "ROJAS HUAMAN", firstName: "PEDRO" });
    expect(splitFullName("VALDIVIA DEL CASTILLO ROSA ELENA")).toEqual({ lastName: "VALDIVIA DEL CASTILLO", firstName: "ROSA ELENA" });
    expect(splitFullName("DE LA CRUZ PEREZ JUAN")).toEqual({ lastName: "DE LA CRUZ PEREZ", firstName: "JUAN" });
    expect(splitFullName("CONDORI TICONA MARIA DEL PILAR")).toEqual({ lastName: "CONDORI TICONA", firstName: "MARIA DEL PILAR" });
    expect(splitFullName("PEREZ JUAN")).toEqual({ lastName: "PEREZ", firstName: "JUAN" });
    expect(splitFullName("  FLORES  CCAMA LUIS ALBERTO ")).toEqual({ lastName: "FLORES CCAMA", firstName: "LUIS ALBERTO" });
    expect(splitFullName("Pérez García, Juan Carlos")).toEqual({ lastName: "Pérez García", firstName: "Juan Carlos" });
    expect(splitFullName("PEREZ")).toHaveProperty("error");
    expect(splitFullName("")).toHaveProperty("error");
  });

  it("fechas: Excel, ISO, DD/MM/AAAA y serial", () => {
    expect(parseDateCell("2024-11-04")).toEqual({ iso: "2024-11-04" });
    expect(parseDateCell("2024-11-04T00:00:00")).toEqual({ iso: "2024-11-04" });
    expect(parseDateCell(" 21/04/2025")).toEqual({ iso: "2025-04-21" });
    expect(parseDateCell("3-3-25")).toEqual({ iso: "2025-03-03" });
    expect(parseDateCell("45600")).toEqual({ iso: "2024-11-04" });
    expect(parseDateCell("-")).toEqual({ iso: null });
    expect(parseDateCell(null)).toEqual({ iso: null });
    expect(parseDateCell("31/02/2025").error).toMatch(/inválida/);
    expect(parseDateCell("2024").error).toMatch(/año/);
    expect(parseDateCell("1905-07-16").error).toMatch(/fuera de rango/);
    expect(parseDateCell("ayer").error).toMatch(/no reconocida/);
  });

  it("sistema de pensiones, CUSPP, banco y cuenta", () => {
    expect(parsePension("PRIMA")).toEqual({ system: "AFP_PRIMA", commission: "FLUJO" });
    expect(parsePension("INTEGRA MIXTA")).toEqual({ system: "AFP_INTEGRA", commission: "MIXTA" });
    expect(parsePension("Hábitat Mixta")).toEqual({ system: "AFP_HABITAT", commission: "MIXTA" });
    expect(parsePension("PROFUTURO MIXTA")).toEqual({ system: "AFP_PROFUTURO", commission: "MIXTA" });
    expect(parsePension("ONP")).toEqual({ system: "ONP", commission: null });
    expect(parsePension("")).toEqual({ system: null, commission: null });
    expect(parsePension("AFP HORIZONTE").error).toMatch(/no reconocido/);
    expect(parseCuspp("612345JCQMM3")).toEqual({ value: "612345JCQMM3" });
    expect(parseCuspp("-")).toEqual({ value: null });
    expect(parseCuspp("123").warning).toMatch(/3 caracteres/);
    expect(normalizeBank("BANCO DE CREDITO DEL PERÚ")).toBe("BCP - Banco de Crédito del Perú");
    expect(normalizeBank("BANCO DE CREDITO DEL PERU")).toBe("BCP - Banco de Crédito del Perú");
    expect(normalizeBank("BBVA BANCO CONTINENTAL")).toBe("BBVA Perú");
    expect(normalizeBank("CAJA PIURA")).toBe("CAJA PIURA");
    expect(parseAccount("191-12345678-0-11")).toEqual({ value: "19112345678011" });
    expect(parseAccount(" 001100000012345678")).toEqual({ value: "001100000012345678" });
    expect(parseAccount("898 0000123456")).toEqual({ value: "8980000123456" });
    expect(parseAccount("12345").warning).toMatch(/5 dígitos/);
    expect(parseAccount("ABC-123").error).toMatch(/no numéricos/);
  });

  it("cargos: llave, nombre con tildes y código", () => {
    expect(cargoKey("Técnico  electricista")).toBe("TECNICO ELECTRICISTA");
    expect(cargoDisplayName("TECNICO AIRE ACONDICIONADO")).toBe("Técnico aire acondicionado");
    expect(cargoDisplayName("SUPERVISOR SSOMA")).toBe("Supervisor SSOMA");
    expect(cargoDisplayName("ASISTENTE DE ALMACEN Y LOGISTICA")).toBe("Asistente de almacén y logística");
    expect(cargoCode("TECNICO AIRE ACONDICIONADO", new Set())).toBe("TEC-AIR-ACO");
    expect(cargoCode("ASISTENTE DE INGENIERIA DE PROYECTOS", new Set())).toBe("ASI-ING-PRO");
    expect(cargoCode("CONDUCTOR", new Set(["CON"]))).toBe("CON-2");
  });

  it("columnas: verifica las letras SAT y, si no coinciden, las busca por el encabezado", () => {
    expect(colIndex("AR")).toBe(44);
    expect(colLetter(61)).toBe("BI");
    const sat = new Map<number, string[]>([
      [3, ["APELLIDOS Y NOMBRES"]],
      [4, ["CARGO"]],
      [5, ["DNI / CARNET DE EXTRANJERIA"]],
      [6, ["FECHA INGRESO"]],
      [7, ["FECHA DE CESE"]],
      [10, ["ASIGNACIÓN FAMILIAR"]],
      [11, ["SUELDO"]],
      [12, ["ASIGNACIÓN FAMILIAR"]],
      [28, ["REMUNERACIÓN", "ASIGNACION FAMILIAR"]],
      [43, ["RETENCIONES A CARGO DEL TRABAJADOR", "SIST. NAC. PENSIONES"]],
      [44, ["RETENCIONES A CARGO DEL TRABAJADOR", "SISTEMA PRIVADO DE PENSIONES", "AFP"]],
      [59, ["CUSPP"]],
      [60, ["ENTIDAD BANCARIA "]],
      [61, ["CUENTA CORRIENTE"]],
    ]);
    const a = resolveColumns(sat);
    expect(a.missing).toEqual([]);
    expect(Object.values(a.columns).every((c) => c.standard)).toBe(true);
    expect(a.columns.familyFlag?.letter).toBe("J");
    expect(a.columns.familyAmount?.letter).toBe("L");
    expect(a.columns.pension?.letter).toBe("AR");

    // Planilla con una columna insertada: todo se corre una letra
    const shifted = new Map([...sat].map(([c, t]) => [c + 1, t] as const));
    const b = resolveColumns(shifted);
    expect(b.missing).toEqual([]);
    expect(b.columns.name?.letter).toBe("D");
    expect(b.columns.pension?.letter).toBe("AS");
    expect(b.columns.name?.standard).toBe(false);
    // «RETENCIONES A CARGO…» no es la columna de cargo
    expect(b.columns.jobTitle?.letter).toBe("E");
  });
});

// -----------------------------------------------------------------------------
//  Análisis y plan
// -----------------------------------------------------------------------------

const row = (n: number, over: Partial<PayrollRow> = {}): PayrollRow => ({
  id: `PLANILLA!${n}`,
  row: n,
  name: "QUISPE MAMANI JUAN CARLOS",
  jobTitle: "TECNICO INSTRUMENTISTA",
  dni: "99000001",
  hireDate: "2024-11-04",
  endDate: null,
  familyFlag: "SI",
  salary: "3700",
  familyAmount: "123",
  pension: "PRIMA",
  cuspp: "612345JCQMM3",
  bank: "INTERBANK",
  account: "8001234567890",
  legend: "PERSONAL ACTIVO",
  ...over,
});

const mypeRates: LaborRates = {
  regime: "MYPE",
  dailyHours: 8,
  weeklyHours: 48,
  gratificationRate: 0.166667,
  gratificationBonusRate: 0.09,
  ctsRate: 0.097222,
  vacationRate: 0.083333,
  essaludRate: 0.09,
  sctrHealthRate: 0.0077,
  sctrPensionRate: 0.0092,
  lifeInsuranceRate: 0.005,
  otherChargesRate: 0.0075,
  monthlyFixedAllowances: 0,
  eppMonthly: 185,
  eppSpecialMonthly: 0,
  covidMonthly: 0,
  medicalExamMonthly: 127,
};

function context(over: Partial<PayrollContext> = {}): PayrollContext {
  return {
    today: TODAY,
    employees: [],
    jobTitles: [
      { id: "job-ing", code: "ING-RES", name: "Ingeniero residente", isActive: true, aliases: [], laborResourceId: "mo-p001" },
      { id: "job-ele", code: "TEC-ELE", name: "Técnico electricista", isActive: true, aliases: ["TECNICO AIRE ACONDICIONADO"], laborResourceId: "mo-p015" },
    ],
    laborResources: [
      { id: "mo-p001", code: "P-001", name: "Ingeniero residente", position: "Ingeniero residente", unitPrice: 31.2283543056, isActive: true, rates: mypeRates },
      { id: "mo-p015", code: "P-015", name: "Técnico electricista", position: "Técnico electricista", unitPrice: 21.6620293056, isActive: true, rates: mypeRates },
      { id: "mo-p022", code: "P-022", name: "Chofer", position: "Chofer", unitPrice: 14.9093293056, isActive: true, rates: mypeRates },
    ],
    remype: REMYPE_DEFAULTS,
    activeNotInFile: 0,
    ...over,
  };
}

const existingEmployee = (over: Partial<ExistingEmployee> = {}): ExistingEmployee => ({
  id: "emp-1",
  dni: "99000002",
  firstName: "LUIS ALBERTO",
  lastName: "FLORES CCAMA",
  jobTitleId: "job-ele",
  laborRegime: "MYPE",
  isActive: true,
  hireDate: "2026-02-12",
  terminationDate: null,
  baseSalary: 3000,
  familyAllowance: true,
  familyAllowanceAmount: 123,
  pensionSystem: "AFP_INTEGRA",
  afpCommission: "MIXTA",
  cuspp: "612345LAFCC1",
  bankName: "BBVA Perú",
  bankAccount: "001100000087654321",
  hourlyRate: 13.0125,
  dailyRate: 104.1,
  openAssignments: 0,
  ...over,
});

describe("análisis de filas", () => {
  it("marca en rojo DNI inválido, sueldo no numérico, cargo vacío y DNI repetido", () => {
    const a = analyzePayrollRows(
      [
        row(13),
        row(14, { dni: "12AB" }),
        row(15, { dni: "99000003", salary: "tres mil" }),
        row(16, { dni: "99000004", jobTitle: null }),
        row(17, { dni: "99000001", name: "OTRO NOMBRE PERSONA" }),
        row(18, { dni: "99000005", salary: null }),
        row(19, { dni: "99000006", hireDate: "2026-05-10", endDate: "2026-01-31" }),
      ],
      OPTS,
    );
    expect(a[0]!.errors).toEqual([]);
    expect(a[1]!.errors[0]).toMatch(/no es un DNI/);
    expect(a[2]!.errors[0]).toMatch(/no es numérico/);
    expect(a[3]!.errors).toContain("Cargo vacío.");
    expect(a[4]!.errors[0]).toMatch(/repetido.*fila 13/);
    expect(a[5]!.errors).toContain("Sueldo vacío.");
    expect(a[6]!.errors[0]).toMatch(/anterior a la de ingreso/);
  });

  it("asignación familiar, pensiones y avisos", () => {
    const [a, b, c, d] = analyzePayrollRows(
      [
        row(13, { familyAmount: null }),
        row(14, { dni: "99000007", familyFlag: "NO", familyAmount: null, pension: "ONP", cuspp: "-" }),
        row(15, { dni: "09900015", salary: "900", account: null, pension: null }),
        row(16, { dni: "99000008", pension: "INTEGRA MIXTA", cuspp: null }),
      ],
      OPTS,
    );
    expect(a!.familyAllowance).toBe(true);
    expect(a!.familyAmount).toBe(123);
    expect(a!.warnings.join(" ")).toMatch(/10 % de la RMV/);
    expect(b!).toMatchObject({ familyAllowance: false, familyAmount: 0, pensionSystem: "ONP", afpCommission: null, cuspp: null });
    expect(c!.warnings.join(" ")).toMatch(/menor a la RMV/);
    expect(c!.warnings).toContain("Sin cuenta de abono.");
    expect(c!.warnings).toContain("Sin sistema de pensiones (AFP / ONP).");
    expect(d!.warnings).toContain("AFP sin CUSPP.");
    expect(d!).toMatchObject({ pensionSystem: "AFP_INTEGRA", afpCommission: "MIXTA" });
  });
});

describe("plan de importación (upsert por DNI)", () => {
  it("crea a los nuevos, actualiza a los existentes y no duplica", () => {
    const rows = [
      row(13),
      row(15, { name: "FLORES CCAMA LUIS ALBERTO", dni: "99000002", jobTitle: "TECNICO ELECTRICISTA", salary: "3200", pension: "INTEGRA MIXTA", cuspp: "612345LAFCC1", bank: "BBVA BANCO CONTINENTAL", account: "001100000087654321", hireDate: "2026-02-12" }),
    ];
    const plan = planPayroll(analyzePayrollRows(rows, OPTS), context({ employees: [existingEmployee()] }));
    const [nuevo, upd] = plan.rows;
    expect(nuevo!.status).toBe("NUEVO");
    expect(nuevo!.write).toMatchObject({ dni: "99000001", lastName: "QUISPE MAMANI", firstName: "JUAN CARLOS", laborRegime: "MYPE", baseSalary: 3700, isActive: true, hireDate: "2024-11-04" });
    expect(upd!.status).toBe("ACTUALIZA");
    expect(upd!.existing?.id).toBe("emp-1");
    expect(upd!.write?.firstName).toBeUndefined(); // se conservan los nombres del ERP
    expect(upd!.changes.map((c) => c.field)).toEqual(["baseSalary", "hourlyRate"]);
    expect(upd!.changes[0]).toMatchObject({ from: "S/ 3,000.00", to: "S/ 3,200.00" });
    expect(plan.summary).toMatchObject({ rows: 2, create: 1, update: 1, errors: 0, jobTitlesToCreate: 1 });
  });

  it("sin cambios cuando la ficha coincide con la planilla", () => {
    const wage = payrollWage(3000, 123);
    const emp = existingEmployee({ hourlyRate: wage.wageHourly, dailyRate: wage.wageDaily });
    const rows = [row(15, { name: "FLORES CCAMA LUIS ALBERTO", dni: "99000002", jobTitle: "TECNICO ELECTRICISTA", salary: "3000", pension: "INTEGRA MIXTA", cuspp: "612345LAFCC1", bank: "BBVA", account: "001100000087654321", hireDate: "2026-02-12" })];
    const plan = planPayroll(analyzePayrollRows(rows, OPTS), context({ employees: [emp] }));
    expect(plan.rows[0]!.status).toBe("SIN_CAMBIOS");
    expect(plan.summary.unchanged).toBe(1);
  });

  it("estado: cese pasado → cesado (libera asignaciones), cese futuro → activo, leyenda BAJA, reingreso", () => {
    const rows = [
      row(13, { dni: "99000002", endDate: "31/10/2026" }),
      row(14, { dni: "99000007", endDate: "2026-12-31" }),
      row(15, { dni: "99000003", legend: "PERSONAL DE BAJA" }),
      row(16, { dni: "99000004" }),
    ];
    const ctx = context({
      employees: [existingEmployee({ openAssignments: 2 }), existingEmployee({ id: "emp-2", dni: "99000004", isActive: false, terminationDate: "2026-06-30" })],
    });
    const plan = planPayroll(analyzePayrollRows(rows, OPTS), ctx);
    const [ceased, scheduled, legend, rehired] = plan.rows;
    expect(ceased!).toMatchObject({ status: "ACTUALIZA", active: false, releasesAssignments: 2 });
    expect(ceased!.write).toMatchObject({ isActive: false, terminationDate: "2026-10-31" });
    expect(scheduled!).toMatchObject({ status: "NUEVO", active: true });
    expect(scheduled!.write?.terminationDate).toBe("2026-12-31");
    expect(scheduled!.warnings.join(" ")).toMatch(/Cese programado/);
    expect(legend!).toMatchObject({ status: "NUEVO", active: false });
    expect(rehired!.changes.find((c) => c.field === "isActive")).toMatchObject({ from: "Cesado", to: "Activo (reingreso)" });
    expect(rehired!.write).toMatchObject({ isActive: true, terminationDate: null });
    expect(plan.summary).toMatchObject({ ceased: 2, rehired: 1 });
  });

  it("cargos: por nombre, alias, nuevo con tarifa sugerida y elección del usuario", () => {
    const rows = [
      row(13, { dni: "99000009", jobTitle: "INGENIERO RESIDENTE" }),
      row(14, { dni: "99000010", jobTitle: "TECNICO AIRE ACONDICIONADO" }),
      row(15, { dni: "09900015", jobTitle: "CONDUCTOR" }),
      row(16, { dni: "99000003", jobTitle: "TECNICO INSTRUMENTISTA" }),
    ];
    const analyzed = analyzePayrollRows(rows, OPTS);
    const ctx = context();
    const plan = planPayroll(analyzed, ctx);
    const by = Object.fromEntries(plan.cargos.map((c) => [c.key, c]));
    expect(by["INGENIERO RESIDENTE"]).toMatchObject({ action: "EXISTENTE", match: { id: "job-ing", via: "NOMBRE" }, addAlias: false });
    expect(by["TECNICO AIRE ACONDICIONADO"]).toMatchObject({ action: "EXISTENTE", match: { via: "ALIAS" } });
    // CONDUCTOR = Chofer en el tarifario del APU
    expect(by["CONDUCTOR"]).toMatchObject({ action: "CREAR", jobTitle: { name: "Conductor", code: "CON" }, laborResource: { code: "P-022" } });
    expect(by["TECNICO INSTRUMENTISTA"]).toMatchObject({ action: "CREAR", laborResource: null });
    expect(plan.summary.jobTitlesToCreate).toBe(2);

    // El usuario asigna TÉCNICO INSTRUMENTISTA al cargo existente «Técnico electricista»: se recuerda como alias
    const chosen = planPayroll(analyzed, ctx, { cargos: { "TECNICO INSTRUMENTISTA": { jobTitleId: "job-ele" } } });
    const ti = chosen.cargos.find((c) => c.key === "TECNICO INSTRUMENTISTA")!;
    expect(ti).toMatchObject({ action: "EXISTENTE", addAlias: true, laborResource: { code: "P-015" } });
    expect(chosen.summary).toMatchObject({ jobTitlesToCreate: 1, aliasesToAdd: 1 });
    expect(matchJobTitle("TEC ELE", ctx.jobTitles)).toMatchObject({ via: "CODIGO" });
  });

  it("cargo escrito distinto en otra planilla («de» / «y»): se asocia por nombre parecido, con aviso y alias", () => {
    const ctx = context();
    ctx.jobTitles.push({ id: "job-aip", code: "ASI-ING-PRO", name: "Asistente de ingeniería de proyectos", isActive: true, aliases: [], laborResourceId: null });
    expect(matchJobTitle(cargoKey("ASISTENTE DE INGENIERIA Y PROYECTOS"), ctx.jobTitles)).toMatchObject({ id: "job-aip", via: "PARECIDO" });
    expect(matchJobTitle(cargoKey("ASISTENTE INGENIERIA"), ctx.jobTitles)).toBeNull();
    const plan = planPayroll(analyzePayrollRows([row(13, { dni: "99000009", jobTitle: "ASISTENTE DE INGENIERIA Y PROYECTOS" })], OPTS), ctx);
    expect(plan.cargos[0]).toMatchObject({ action: "EXISTENTE", jobTitle: { id: "job-aip" }, addAlias: true });
    expect(plan.cargos[0]!.warnings.join(" ")).toMatch(/nombre parecido/);
    expect(plan.summary.jobTitlesToCreate).toBe(0);
  });

  it("filas con error o excluidas no se importan", () => {
    const rows = [row(13), row(14, { dni: "99000007" }), row(15, { dni: "X", salary: "abc" })];
    const plan = planPayroll(analyzePayrollRows(rows, OPTS), context(), { excluded: ["PLANILLA!14"] });
    expect(plan.rows.map((r) => r.status)).toEqual(["NUEVO", "EXCLUIDA", "ERROR"]);
    expect(plan.summary).toMatchObject({ create: 1, excluded: 1, errors: 1, valid: 2 });
  });

  it("la confirmación valida la huella y las elecciones", () => {
    expect(() => confirmPayrollSchema.parse({ sha256: "x", sheet: "PLANILLA", regime: "MYPE" })).toThrow();
    const ok = confirmPayrollSchema.parse({ sha256: "a".repeat(64), sheet: "PLANILLA ", regime: "MYPE", cargos: { CONDUCTOR: { jobTitleId: null, laborResourceId: "mo-p022" } } });
    expect(ok.excluded).toEqual([]);
  });
});

describe("costo hora-hombre (misma fórmula que el tarifario)", () => {
  it("MYPE con las tasas del APU reproduce la tarifa P-015 (S/ 3 500 + AF 123)", () => {
    const c = payrollCost({ regime: "MYPE", baseSalary: 3500, familyAllowance: 123, rates: mypeRates, remype: REMYPE_DEFAULTS });
    expect(c.method).toBe("REMYPE");
    expect(c.ratesFrom).toBe("TARIFA");
    expect(c.hourlyCost).toBeCloseTo(21.662, 3);
    expect(c.dailyCost).toBeCloseTo(21.6620293056 * 8, 3);
    const direct = remypeLaborCost({ monthlySalary: 3500, familyAllowance: 123, dailyHours: 8, eppMonthly: 185, medicalExamMonthly: 127, senatiRate: 0.0075 });
    expect(c.monthlyCost).toBeCloseTo(direct.monthlyCost, 2);
    // Sin tarifa vinculada usa los valores por defecto de la hoja Personal: mismo resultado
    expect(payrollCost({ regime: "MYPE", baseSalary: 3500, familyAllowance: 123 }).hourlyCost).toBeCloseTo(c.hourlyCost, 4);
  });

  it("tarifa de planilla = (sueldo + AF) ÷ 30 ÷ 8 y jornal = ÷ 30", () => {
    expect(payrollWage(3000, 123)).toEqual({ remuneration: 3123, wageHourly: 13.0125, wageDaily: 104.1 });
    const general = payrollCost({ regime: "REGIMEN_GENERAL", baseSalary: 3000, familyAllowance: 0 });
    expect(general.method).toBe("GENERAL");
    expect(general.ratesFrom).toBe("DEFECTO");
    expect(general.loadFactor).toBeGreaterThan(1.3);
    const loc = payrollCost({ regime: "LOCACION_SERVICIOS", baseSalary: 2400, familyAllowance: 0 });
    expect(loc).toMatchObject({ method: "LOCACION", monthlyCost: 2400, hourlyCost: 10, dailyCost: 80 });
  });
});

// -----------------------------------------------------------------------------
//  Lectura del Excel
// -----------------------------------------------------------------------------

const PERSONAL_ACTIVO = "FFD7A485";
const PERSONAL_BAJA = "FFFFFF00";

/** Libro con el formato SAT: encabezados combinados en las filas 10 a 12, datos desde la 13, total y leyenda. */
async function satWorkbook(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("TABLA 1", { state: "hidden" }).getCell("A1").value = "x";
  const ws = wb.addWorksheet("PLANILLA ");
  ws.getCell("E5").value = "Periodo: ";
  ws.getCell("F5").value = "OCTUBRE 2026";
  ws.getCell("E6").value = "RUC:";
  ws.getCell("F6").value = "20100000001";
  const headers: [string, string, string, string][] = [
    ["C", "APELLIDOS Y NOMBRES", "APELLIDOS Y NOMBRES", "APELLIDOS Y NOMBRES"],
    ["D", "CARGO", "CARGO", "CARGO"],
    ["E", "DNI / CARNET DE EXTRANJERIA", "DNI / CARNET DE EXTRANJERIA", "DNI / CARNET DE EXTRANJERIA"],
    ["F", "FECHA INGRESO", "FECHA INGRESO", "FECHA INGRESO"],
    ["G", "FECHA DE CESE", "FECHA DE CESE", "FECHA DE CESE"],
    ["J", "ASIGNACIÓN FAMILIAR", "ASIGNACIÓN FAMILIAR", "ASIGNACIÓN FAMILIAR"],
    ["K", "SUELDO", "SUELDO", "SUELDO"],
    ["L", "ASIGNACIÓN FAMILIAR", "ASIGNACIÓN FAMILIAR", "ASIGNACIÓN FAMILIAR"],
    ["AQ", "RETENCIONES A CARGO DEL TRABAJADOR", "SIST. NAC. PENSIONES", "SIST. NAC. PENSIONES"],
    ["AR", "RETENCIONES A CARGO DEL TRABAJADOR", "SISTEMA PRIVADO DE PENSIONES", "AFP"],
    ["BG", "CUSPP", "CUSPP", "CUSPP"],
    ["BH", "ENTIDAD BANCARIA ", "ENTIDAD BANCARIA ", "ENTIDAD BANCARIA "],
    ["BI", "CUENTA CORRIENTE", "CUENTA CORRIENTE", "CUENTA CORRIENTE"],
  ];
  for (const [col, ...texts] of headers) texts.forEach((t, i) => (ws.getCell(`${col}${10 + i}`).value = t));
  ws.getCell("B10").value = "Nº";
  const fill = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
  const data: [string, string, string | number, Date | string | null, string | null, string, number, number | null, string, string, string, string, string][] = [
    ["QUISPE MAMANI JUAN CARLOS", "TECNICO INSTRUMENTISTA", "99000001", "ISO:2024-11-04", null, "SI", 3700, 123, "PRIMA", "612345JCQMM3", "INTERBANK", "8001234567890", PERSONAL_ACTIVO],
    ["ROJAS HUAMAN PEDRO", "CONDUCTOR", "09900015", " 21/04/2025", null, "SI", 2000, 123, "PRIMA MIXTA", "612345PRHMR2", "BANCO DE CREDITO DEL PERÚ", "191-12345678-0-11", PERSONAL_ACTIVO],
    ["MAMANI APAZA RAUL", "TECNICO ELECTRICISTA", 99000005, new Date(Date.UTC(2026, 1, 12)), null, "NO", 3200, null, "ONP", "-", "BANCO DE CREDITO DEL PERÚ", "19100000000011", PERSONAL_BAJA],
  ];
  data.forEach((d, i) => {
    const r = 13 + i;
    ws.getCell(`B${r}`).value = i + 1;
    ws.getCell(`B${r}`).fill = fill(d[12]);
    ws.getCell(`C${r}`).value = d[0];
    ws.getCell(`D${r}`).value = d[1];
    ws.getCell(`E${r}`).value = d[2];
    ws.getCell(`F${r}`).value = typeof d[3] === "string" && d[3].startsWith("ISO:") ? 0 : d[3];
    ws.getCell(`F${r}`).numFmt = "mm-dd-yy"; // formato de fecha de la planilla real
    ws.getCell(`G${r}`).value = d[4];
    ws.getCell(`J${r}`).value = d[5];
    ws.getCell(`K${r}`).value = d[6];
    ws.getCell(`L${r}`).value = { formula: `IF(AND(J${r}="SI",K${r}<>""),123,"")`, result: d[7] ?? "" };
    ws.getCell(`AR${r}`).value = d[8];
    ws.getCell(`BG${r}`).value = d[9];
    ws.getCell(`BH${r}`).value = d[10];
    ws.getCell(`BI${r}`).value = d[11];
  });
  ws.getCell("J16").value = "=";
  ws.getCell("C17").value = "TOTAL  PLANILLA ";
  ws.getCell("C20").value = "LEYENDA";
  ws.getCell("B21").fill = fill(PERSONAL_ACTIVO);
  ws.getCell("C21").value = "PERSONAL ACTIVO";
  ws.getCell("B22").fill = fill(PERSONAL_BAJA);
  ws.getCell("C22").value = "PERSONAL DE BAJA";
  ws.getCell("C24").value = "FUERA DE LA TABLA";
  ws.getCell("E24").value = "99999999";

  const bytes = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  // F13 como celda ISO 8601 (t="d"), como la guardan algunas versiones de Excel
  const zip = await JSZip.loadAsync(bytes);
  const name = Object.keys(zip.files).find((n) => /xl\/worksheets\/sheet2\.xml$/.test(n))!;
  const xml = await zip.file(name)!.async("string");
  const patched = xml.replace(/<c r="F13"([^>]*?)(?:\st="n")?([^>]*)>\s*<v>0<\/v>\s*<\/c>/, '<c r="F13"$1$2 t="d"><v>2024-11-04</v></c>');
  expect(patched).not.toBe(xml);
  zip.file(name, patched);
  return zip.generateAsync({ type: "uint8array" });
}

describe("lectura del Excel de planilla", () => {
  it("convierte las celdas de fecha ISO (t=\"d\") que exceljs leería como 1905", async () => {
    const bytes = await satWorkbook();
    const raw = new ExcelJS.Workbook();
    await raw.xlsx.load(bytes as unknown as ExcelJS.Buffer);
    const wrong = raw.getWorksheet("PLANILLA ")!.getCell("F13").value as Date;
    expect(wrong.getUTCFullYear()).toBe(1905);
    const fixed = new ExcelJS.Workbook();
    await fixed.xlsx.load((await fixIsoDateCells(bytes)) as unknown as ExcelJS.Buffer);
    expect((fixed.getWorksheet("PLANILLA ")!.getCell("F13").value as Date).toISOString().slice(0, 10)).toBe("2024-11-04");
  });

  it("lee la hoja PLANILLA: encabezados combinados, filas hasta TOTAL y leyenda de colores", async () => {
    const p = await parsePayrollWorkbook(await satWorkbook());
    expect(p.problem).toBeNull();
    expect(p.sheet).toBe("PLANILLA ");
    expect(p.sheets.map((s) => [s.name, s.hidden, s.hasHeader])).toEqual([
      ["TABLA 1", true, false],
      ["PLANILLA ", false, true],
    ]);
    expect(p.headerRows).toEqual([10, 12]);
    expect(p.missing).toEqual([]);
    expect(p.columns.pension).toMatchObject({ letter: "AR", standard: true });
    expect(p.title).toMatchObject({ period: "OCTUBRE 2026", ruc: "20100000001" });
    expect(p.rows.map((r) => r.row)).toEqual([13, 14, 15]);
    expect(p.rows[0]).toMatchObject({ name: "QUISPE MAMANI JUAN CARLOS", dni: "99000001", hireDate: "2024-11-04", salary: "3700", familyAmount: "123", pension: "PRIMA", legend: "PERSONAL ACTIVO" });
    expect(p.rows[1]).toMatchObject({ hireDate: "21/04/2025", account: "191-12345678-0-11" });
    expect(p.rows[2]).toMatchObject({ dni: "99000005", hireDate: "2026-02-12", familyAmount: null, legend: "PERSONAL DE BAJA" });
    expect(p.legend.map((l) => l.label)).toEqual(["PERSONAL ACTIVO", "PERSONAL DE BAJA"]);

    const plan = planPayroll(analyzePayrollRows(p.rows, OPTS), context());
    expect(plan.rows.map((r) => r.status)).toEqual(["NUEVO", "NUEVO", "NUEVO"]);
    expect(plan.rows[2]!.active).toBe(false);
  });

  it("hoja sin encabezados: problema explicado", async () => {
    const p = await parsePayrollWorkbook(await satWorkbook(), "TABLA 1");
    expect(p.sheet).toBe("TABLA 1");
    expect(p.problem).toMatch(/no tiene la fila de encabezados/);
  });

  it("la plantilla modelo se vuelve a leer con las mismas columnas", async () => {
    const buf = await buildPayrollTemplate({ jobTitles: ["Técnico electricista"], company: { name: "SAT INDUSTRIALES S.A.C.", ruc: "20100000001" }, period: "NOVIEMBRE 2026" });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
    expect(wb.worksheets.map((w) => [w.name, w.state])).toEqual([
      ["PLANILLA", "visible"],
      ["INSTRUCCIONES", "visible"],
      ["LISTAS", "veryHidden"],
    ]);
    const ws = wb.getWorksheet("PLANILLA")!;
    ws.getCell("C11").value = "QUISPE MAMANI JUAN CARLOS";
    ws.getCell("D11").value = "TECNICO ELECTRICISTA";
    ws.getCell("E11").value = "01234567";
    ws.getCell("F11").value = new Date(Date.UTC(2026, 10, 2));
    ws.getCell("J11").value = "NO";
    ws.getCell("K11").value = 2800;
    ws.getCell("AR11").value = "INTEGRA MIXTA";
    const filled = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    const p = await parsePayrollWorkbook(filled);
    expect(p.problem).toBeNull();
    expect(p.headerRows).toEqual([10, 10]);
    expect(Object.values(p.columns).every((c) => c.standard)).toBe(true);
    expect(p.rows).toHaveLength(1);
    expect(p.rows[0]).toMatchObject({ dni: "01234567", hireDate: "2026-11-02", salary: "2800", pension: "INTEGRA MIXTA" });
  });
});
