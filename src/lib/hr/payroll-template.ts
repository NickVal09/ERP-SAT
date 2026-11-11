/**
 * Plantilla modelo para la carga masiva de personal, con el formato de la
 * PLANILLA MENSUAL SAT: hoja «PLANILLA» con los encabezados en la fila 10 y
 * las mismas letras de columna (C nombres, D cargo, E DNI, F ingreso, G cese,
 * J asignación familiar SI/NO, K sueldo, L monto AF, AR AFP/ONP, BG CUSPP,
 * BH banco, BI cuenta). Las columnas de cálculo de la planilla quedan ocultas.
 * Incluye listas desplegables y una hoja de instrucciones.
 *
 * Usa exceljs: impórtese solo desde el servidor o las pruebas.
 */
import ExcelJS from "exceljs";
import { colIndex, PAYROLL_FIELD_LABEL, SAT_COLUMNS, type PayrollField } from "./payroll-rules";

export const PAYROLL_TEMPLATE_FILE = "Plantilla_Carga_Personal_SAT.xlsx";
export const TEMPLATE_HEADER_ROW = 10;
const TEMPLATE_ROWS = 200;

const HEADERS: Record<PayrollField, string> = {
  name: "APELLIDOS Y NOMBRES",
  jobTitle: "CARGO",
  dni: "DNI / CARNET DE EXTRANJERIA",
  hireDate: "FECHA INGRESO",
  endDate: "FECHA DE CESE",
  familyFlag: "ASIGNACIÓN FAMILIAR",
  salary: "SUELDO",
  familyAmount: "ASIGNACIÓN FAMILIAR",
  pension: "AFP",
  cuspp: "CUSPP",
  bank: "ENTIDAD BANCARIA",
  account: "CUENTA CORRIENTE",
};

const WIDTH: Partial<Record<PayrollField, number>> = { name: 40, jobTitle: 32, dni: 16, hireDate: 13, endDate: 13, familyFlag: 13, salary: 12, familyAmount: 13, pension: 18, cuspp: 16, bank: 30, account: 22 };

export const PENSION_OPTIONS = ["ONP", "HABITAT", "HABITAT MIXTA", "INTEGRA", "INTEGRA MIXTA", "PRIMA", "PRIMA MIXTA", "PROFUTURO", "PROFUTURO MIXTA"];
const BANK_OPTIONS = ["BANCO DE CREDITO DEL PERÚ", "INTERBANK", "BBVA BANCO CONTINENTAL", "SCOTIABANK", "BANCO DE LA NACION", "BANBIF", "BANCO PICHINCHA"];

const NAVY = "FF1F3864";
const thin = { style: "thin" as const, color: { argb: "FFBFBFBF" } };

export interface TemplateOptions {
  /** Cargos activos del ERP (lista desplegable de la columna CARGO; también se acepta texto libre) */
  jobTitles: string[];
  company?: { name: string | null; ruc: string | null };
  /** Periodo sugerido, p. ej. «NOVIEMBRE 2026» */
  period?: string;
}

export async function buildPayrollTemplate(opts: TemplateOptions): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ERP SAT";
  wb.created = new Date();

  // --- PLANILLA ---
  const ws = wb.addWorksheet("PLANILLA", { views: [{ state: "frozen", xSplit: 3, ySplit: TEMPLATE_HEADER_ROW }], properties: { defaultRowHeight: 16 } });
  const used = new Set(Object.values(SAT_COLUMNS).map(colIndex));
  const lastCol = colIndex("BI");
  for (let c = 1; c <= lastCol; c++) {
    const col = ws.getColumn(c);
    if (c === 1) col.width = 2;
    else if (c === 2) col.width = 5;
    else if (!used.has(c)) col.hidden = true;
  }
  for (const [f, letter] of Object.entries(SAT_COLUMNS) as [PayrollField, string][]) ws.getColumn(letter).width = WIDTH[f] ?? 14;

  ws.getCell("E4").value = "PLANILLA DE TRABAJADORES — CARGA MASIVA DE PERSONAL (ERP SAT)";
  ws.getCell("E4").font = { bold: true, size: 13, color: { argb: NAVY } };
  const meta: [string, string][] = [
    ["Periodo:", opts.period ?? ""],
    ["RUC:", opts.company?.ruc ?? ""],
    ["Denominación:", opts.company?.name ?? ""],
  ];
  meta.forEach(([k, v], i) => {
    ws.getCell(`E${5 + i}`).value = k;
    ws.getCell(`E${5 + i}`).font = { bold: true };
    ws.getCell(`F${5 + i}`).value = v;
  });
  ws.getCell("C8").value = "Llene una fila por trabajador desde la fila 11. Columnas obligatorias: APELLIDOS Y NOMBRES, CARGO, DNI y SUELDO. Vea la hoja INSTRUCCIONES.";
  ws.getCell("C8").font = { italic: true, color: { argb: "FF595959" } };

  const header = ws.getRow(TEMPLATE_HEADER_ROW);
  header.height = 32;
  ws.getCell(`B${TEMPLATE_HEADER_ROW}`).value = "Nº";
  for (const [f, letter] of Object.entries(SAT_COLUMNS) as [PayrollField, string][]) ws.getCell(`${letter}${TEMPLATE_HEADER_ROW}`).value = HEADERS[f];
  for (let c = 2; c <= lastCol; c++) {
    if (c > 2 && !used.has(c)) continue;
    const cell = header.getCell(c);
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 9 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = { top: thin, bottom: thin, left: thin, right: thin };
  }

  const first = TEMPLATE_HEADER_ROW + 1;
  const lastRow = TEMPLATE_HEADER_ROW + TEMPLATE_ROWS;
  for (let r = first; r <= lastRow; r++) {
    ws.getCell(`B${r}`).value = r - TEMPLATE_HEADER_ROW;
    ws.getCell(`B${r}`).font = { color: { argb: "FF808080" }, size: 9 };
    for (const letter of Object.values(SAT_COLUMNS)) ws.getCell(`${letter}${r}`).border = { bottom: thin, left: thin, right: thin };
    // Texto: conserva los ceros del DNI y de la cuenta
    for (const f of ["dni", "cuspp", "account"] as const) ws.getCell(`${SAT_COLUMNS[f]}${r}`).numFmt = "@";
    for (const f of ["hireDate", "endDate"] as const) ws.getCell(`${SAT_COLUMNS[f]}${r}`).numFmt = "dd/mm/yyyy";
    for (const f of ["salary", "familyAmount"] as const) ws.getCell(`${SAT_COLUMNS[f]}${r}`).numFmt = "#,##0.00";
    const list = (f: PayrollField, ref: string, strict: boolean) =>
      (ws.getCell(`${SAT_COLUMNS[f]}${r}`).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [ref],
        showErrorMessage: strict,
        errorStyle: strict ? "stop" : "information",
        errorTitle: PAYROLL_FIELD_LABEL[f],
        error: strict ? "Elija un valor de la lista." : "Valor fuera de la lista: se acepta, revíselo en la vista previa.",
      });
    list("familyFlag", "LISTAS!$A$1:$A$2", true);
    list("pension", `LISTAS!$B$1:$B$${PENSION_OPTIONS.length}`, false);
    list("bank", `LISTAS!$C$1:$C$${BANK_OPTIONS.length}`, false);
    list("jobTitle", `LISTAS!$D$1:$D$${Math.max(1, opts.jobTitles.length)}`, false);
    ws.getCell(`${SAT_COLUMNS.salary}${r}`).dataValidation = {
      type: "decimal",
      operator: "greaterThan",
      formulae: [0],
      allowBlank: true,
      showErrorMessage: true,
      errorTitle: "Sueldo",
      error: "El sueldo debe ser un número mayor que cero (S/).",
    };
  }
  ws.getCell(`C${lastRow + 2}`).value = "TOTAL  PLANILLA ";
  ws.getCell(`C${lastRow + 2}`).font = { bold: true };
  ws.getCell(`${SAT_COLUMNS.salary}${lastRow + 2}`).value = { formula: `SUM(${SAT_COLUMNS.salary}${first}:${SAT_COLUMNS.salary}${lastRow})`, result: 0 };
  ws.getCell(`${SAT_COLUMNS.salary}${lastRow + 2}`).numFmt = "#,##0.00";

  // --- INSTRUCCIONES ---
  const help = wb.addWorksheet("INSTRUCCIONES");
  help.getColumn(1).width = 8;
  help.getColumn(2).width = 34;
  help.getColumn(3).width = 14;
  help.getColumn(4).width = 90;
  help.getCell("A1").value = "Carga masiva de personal — instrucciones";
  help.getCell("A1").font = { bold: true, size: 13, color: { argb: NAVY } };
  const rows: [string, string, string, string][] = [
    ["Col.", "Encabezado", "Obligatorio", "Formato y reglas"],
    [SAT_COLUMNS.name, HEADERS.name, "Sí", "Apellido paterno, materno y nombres (como en el DNI). Con coma, lo anterior a la coma son los apellidos. Sin coma: las 2 primeras palabras son los apellidos (DE, DEL, LA, SAN… se unen a la palabra siguiente)."],
    [SAT_COLUMNS.jobTitle, HEADERS.jobTitle, "Sí", "Cargo de la planilla. Se asocia a un cargo del ERP por nombre (o se crea en la vista previa)."],
    [SAT_COLUMNS.dni, HEADERS.dni, "Sí", "DNI de 8 dígitos o carné de extranjería (9 a 12 caracteres). Escríbalo como texto para conservar los ceros iniciales. Si el DNI ya existe en el ERP, el trabajador se ACTUALIZA (no se duplica)."],
    [SAT_COLUMNS.hireDate, HEADERS.hireDate, "No", "DD/MM/AAAA, fecha de Excel o AAAA-MM-DD."],
    [SAT_COLUMNS.endDate, HEADERS.endDate, "No", "Si ya pasó, el trabajador queda CESADO; si es futura, cese programado. Vacía = activo."],
    [SAT_COLUMNS.familyFlag, HEADERS.familyFlag, "No", "SI / NO."],
    [SAT_COLUMNS.salary, HEADERS.salary, "Sí", "Sueldo básico mensual en S/ (número mayor que cero)."],
    [SAT_COLUMNS.familyAmount, `${HEADERS.familyAmount} (monto)`, "No", "Monto en S/. Si la columna J dice SI y está vacía se usa el 10 % de la RMV."],
    [SAT_COLUMNS.pension, HEADERS.pension, "No", "ONP, o la AFP (HABITAT, INTEGRA, PRIMA, PROFUTURO) seguida de MIXTA si la comisión es mixta."],
    [SAT_COLUMNS.cuspp, HEADERS.cuspp, "No", "Código de 12 caracteres (solo AFP). «-» si no tiene."],
    [SAT_COLUMNS.bank, HEADERS.bank, "No", "Entidad bancaria de abono de haberes."],
    [SAT_COLUMNS.account, HEADERS.account, "No", "Número de cuenta (se guardan solo los dígitos; 10 a 20)."],
  ];
  rows.forEach((r, i) => {
    const row = help.getRow(3 + i);
    row.values = r;
    row.alignment = { vertical: "top", wrapText: true };
    if (i === 0) {
      row.font = { bold: true, color: { argb: "FFFFFFFF" } };
      row.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } }));
    }
  });
  const notes = [
    "La importación se hace en RR. HH. › Personal › Carga masiva de personal (Excel): arrastre el archivo, revise la vista previa (verde = listo, rojo = error) y confirme.",
    "La lectura empieza en la fila siguiente a los encabezados y termina en la fila «TOTAL PLANILLA».",
    "SCTR y EMO no vienen en la planilla: los trabajadores nuevos quedan «Pendiente de documento» y no pueden ir a campo hasta completarlos en su ficha.",
    "Las celdas vacías no borran los datos que ya estén en el ERP.",
    "También se puede importar directamente la planilla mensual SAT (.xlsx o .xlsm): se lee la hoja PLANILLA.",
  ];
  notes.forEach((n, i) => {
    const cell = help.getCell(`A${3 + rows.length + 1 + i}`);
    cell.value = `• ${n}`;
    help.mergeCells(`A${3 + rows.length + 1 + i}:D${3 + rows.length + 1 + i}`);
    cell.alignment = { wrapText: true, vertical: "top" };
    help.getRow(3 + rows.length + 1 + i).height = 30;
  });

  // --- Listas (oculta, al final para que no sea la primera pestaña) ---
  const lists = wb.addWorksheet("LISTAS", { state: "veryHidden" });
  const listCols: [string, string[]][] = [
    ["A", ["SI", "NO"]],
    ["B", PENSION_OPTIONS],
    ["C", BANK_OPTIONS],
    ["D", opts.jobTitles.length ? opts.jobTitles.map((j) => j.toUpperCase()) : ["(sin cargos en el ERP)"]],
  ];
  for (const [col, values] of listCols) values.forEach((v, i) => (lists.getCell(`${col}${i + 1}`).value = v));

  wb.views = [{ x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, activeTab: 0, visibility: "visible" }];
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}

