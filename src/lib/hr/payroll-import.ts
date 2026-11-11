/**
 * Carga masiva de personal desde la planilla mensual: análisis de filas,
 * correspondencia de cargos y plan de altas / actualizaciones (upsert por DNI).
 * Isomórfico: la vista previa lo recalcula en el navegador al elegir cargos,
 * régimen o filas, y la confirmación lo vuelve a calcular en el servidor con
 * datos frescos dentro de la transacción antes de escribir nada.
 *
 * Reglas:
 *   - Upsert por DNI: si existe se actualizan cargo, sueldo, asignación familiar,
 *     tarifa de planilla, pensiones, banco y fechas; nombres, régimen, SCTR y EMO
 *     se conservan. Si no existe se crea (ACTIVO salvo cese pasado).
 *   - Las celdas vacías no borran datos del ERP (salvo el estado, ver abajo).
 *   - Estado: fecha de cese pasada (o fila marcada «PERSONAL DE BAJA» en la
 *     leyenda) → CESADO; cese futuro → ACTIVO con cese programado; sin cese y
 *     estaba cesado → reingreso (ACTIVO).
 *   - SCTR y EMO no vienen en la planilla: los nuevos quedan «Pendiente de
 *     documento» y SSOMA los bloquea para campo hasta completarlos en la ficha.
 */
import { z } from "zod";
import type { RemypeParams } from "@/lib/engine/labor-remype";
import { payrollCost, payrollWage, type LaborRates, type LaborRegimeCode, type PayrollCost } from "./payroll-cost";
import {
  cargoCode,
  cargoDisplayName,
  cargoKey,
  cargoCoreKey,
  cargoKeysFor,
  cleanText,
  foldText,
  normalizeBank,
  parseAccount,
  parseAmount,
  parseCuspp,
  parseDateCell,
  parseDocument,
  parsePension,
  parseYesNo,
  pensionLabel,
  splitFullName,
  type AfpCommissionCode,
  type DocKind,
  type PensionSystemCode,
} from "./payroll-rules";

// -----------------------------------------------------------------------------
//  Tipos
// -----------------------------------------------------------------------------

/** Fila tal como sale del Excel (textos de celda; los números y fechas se derivan aquí). */
export interface PayrollRow {
  /** `${hoja}!${fila}` */
  id: string;
  /** N° de fila en Excel */
  row: number;
  name: string | null;
  jobTitle: string | null;
  dni: string | null;
  hireDate: string | null;
  endDate: string | null;
  familyFlag: string | null;
  salary: string | null;
  familyAmount: string | null;
  pension: string | null;
  cuspp: string | null;
  bank: string | null;
  account: string | null;
  /** Etiqueta de la leyenda de colores de la planilla (PERSONAL ACTIVO, PERSONAL DE BAJA…) */
  legend: string | null;
}

export interface AnalyzedRow {
  id: string;
  row: number;
  dni: string | null;
  docKind: DocKind | null;
  fullName: string | null;
  lastName: string | null;
  firstName: string | null;
  cargoRaw: string | null;
  cargoKey: string | null;
  hireDate: string | null;
  endDate: string | null;
  salary: number | null;
  familyAllowance: boolean;
  /** Monto de la asignación familiar (0 si no tiene) */
  familyAmount: number;
  pensionSystem: PensionSystemCode | null;
  afpCommission: AfpCommissionCode | null;
  cuspp: string | null;
  bankName: string | null;
  bankAccount: string | null;
  legend: string | null;
  ceasedByLegend: boolean;
  errors: string[];
  warnings: string[];
}

export interface ExistingEmployee {
  id: string;
  dni: string;
  firstName: string;
  lastName: string;
  jobTitleId: string;
  laborRegime: LaborRegimeCode;
  isActive: boolean;
  hireDate: string | null;
  terminationDate: string | null;
  baseSalary: number | null;
  familyAllowance: boolean;
  familyAllowanceAmount: number | null;
  pensionSystem: PensionSystemCode | null;
  afpCommission: AfpCommissionCode | null;
  cuspp: string | null;
  bankName: string | null;
  bankAccount: string | null;
  hourlyRate: number;
  dailyRate: number;
  /** Asignaciones a OT abiertas (se liberan si queda cesado) */
  openAssignments: number;
}

export interface ContextJobTitle {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  /** Alias normalizados (cargoKey) */
  aliases: string[];
  laborResourceId: string | null;
}

export interface ContextLaborResource {
  id: string;
  code: string;
  name: string;
  /** LaborRate.position */
  position: string | null;
  /** Precio APU (S/ por hh) */
  unitPrice: number;
  isActive: boolean;
  rates: LaborRates | null;
}

/** Datos del ERP con que se arma el plan. */
export interface PayrollContext {
  /** Fecha de hoy en Lima (AAAA-MM-DD) */
  today: string;
  /** Colaboradores cuyo DNI figura en el archivo */
  employees: ExistingEmployee[];
  jobTitles: ContextJobTitle[];
  /** Recursos de mano de obra (activos y los vinculados a cargos) */
  laborResources: ContextLaborResource[];
  remype: RemypeParams;
  /** Colaboradores activos del ERP que NO figuran en el archivo (no se modifican) */
  activeNotInFile: number;
}

export type NewEmployeeRegime = "MYPE" | "REGIMEN_GENERAL" | "CONSTRUCCION_CIVIL" | "LOCACION_SERVICIOS";
export const NEW_EMPLOYEE_REGIMES: readonly NewEmployeeRegime[] = ["MYPE", "REGIMEN_GENERAL", "CONSTRUCCION_CIVIL", "LOCACION_SERVICIOS"];

/** Cargo del ERP para un texto de cargo del archivo: uno existente o crear uno nuevo. */
export interface CargoChoice {
  /** null = crear el cargo */
  jobTitleId: string | null;
  /** Al crear: recurso de mano de obra (tarifa APU) al que se vincula; null = sin vincular */
  laborResourceId?: string | null;
}

export interface PayrollChoices {
  /** Por llave de cargo (cargoKey) */
  cargos?: Record<string, CargoChoice>;
  /** Régimen laboral de los colaboradores NUEVOS (los existentes conservan el suyo) */
  regime?: NewEmployeeRegime;
  /** Filas excluidas por el usuario (id) */
  excluded?: readonly string[];
}

export interface CargoPlan {
  key: string;
  /** Texto tal como viene en el archivo (primera aparición) */
  raw: string;
  rows: number;
  /** Cargo del ERP que coincide por nombre, código o alias */
  /** PARECIDO = mismo nombre sin conectores («de», «y», «&»…): se avisa para que el usuario lo confirme */
  match: { id: string; name: string; via: "NOMBRE" | "CODIGO" | "ALIAS" | "PARECIDO" } | null;
  /** Recurso MO sugerido para un cargo nuevo (mismo nombre / puesto en el tarifario) */
  suggestedResourceId: string | null;
  action: "EXISTENTE" | "CREAR";
  jobTitle: { id: string | null; code: string; name: string; isActive: boolean };
  laborResource: { id: string; code: string; name: string; unitPrice: number } | null;
  /** Al confirmar, se agrega el texto del archivo como alias del cargo existente */
  addAlias: boolean;
  errors: string[];
  warnings: string[];
}

export type RowStatus = "NUEVO" | "ACTUALIZA" | "SIN_CAMBIOS" | "ERROR" | "EXCLUIDA";

export interface RowChange {
  field: string;
  label: string;
  from: string;
  to: string;
}

/** Lo que se escribe en Employee (undefined = se conserva). */
export interface EmployeeWrite {
  dni: string;
  firstName?: string;
  lastName?: string;
  /** Llave del cargo (se resuelve a id al escribir; puede ser un cargo nuevo) */
  cargoKey: string;
  laborRegime?: LaborRegimeCode;
  baseSalary: number;
  familyAllowance: boolean;
  familyAllowanceAmount: number | null;
  hourlyRate: number;
  dailyRate: number;
  hireDate?: string | null;
  terminationDate?: string | null;
  isActive: boolean;
  pensionSystem?: PensionSystemCode;
  afpCommission?: AfpCommissionCode | null;
  cuspp?: string;
  bankName?: string;
  bankAccount?: string;
}

export interface PlannedRow extends AnalyzedRow {
  status: RowStatus;
  existing: { id: string; name: string; isActive: boolean } | null;
  jobTitleName: string | null;
  regime: LaborRegimeCode;
  /** Estado resultante */
  active: boolean;
  changes: RowChange[];
  cost: PayrollCost | null;
  /** Tarifa del APU del cargo (recurso MO vinculado) */
  apuRate: { code: string; name: string; hourly: number } | null;
  write: EmployeeWrite | null;
  /** Al quedar cesado se liberan sus asignaciones abiertas */
  releasesAssignments: number;
}

export interface PayrollSummary {
  rows: number;
  /** Filas sin error (importables) */
  valid: number;
  errors: number;
  excluded: number;
  create: number;
  update: number;
  unchanged: number;
  /** Quedan cesados (nuevos o actualizados) */
  ceased: number;
  /** Cesados que vuelven a activo */
  rehired: number;
  withWarnings: number;
  jobTitlesToCreate: number;
  aliasesToAdd: number;
  cargoErrors: number;
}

export interface PayrollPlan {
  rows: PlannedRow[];
  cargos: CargoPlan[];
  summary: PayrollSummary;
}

// -----------------------------------------------------------------------------
//  Análisis de filas (sin base de datos)
// -----------------------------------------------------------------------------

/** Salario por encima del cual se pide verificar (probable error de digitación). */
const SALARY_CHECK = 50_000;

export interface AnalyzeOptions {
  today: string;
  /** Remuneración mínima vital (S/) y % de asignación familiar (10 %) */
  rmv: number;
  familyAllowancePct: number;
}

const money = (n: number) => `S/ ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

export function analyzePayrollRows(rows: readonly PayrollRow[], opts: AnalyzeOptions): AnalyzedRow[] {
  const firstByDni = new Map<string, number>();
  const familyDefault = r2(opts.rmv * opts.familyAllowancePct);

  return rows.map((r) => {
    const errors: string[] = [];
    const warnings: string[] = [];

    const doc = parseDocument(r.dni);
    if (doc.error) errors.push(doc.error);
    if (doc.warning) warnings.push(doc.warning);
    if (doc.value) {
      const first = firstByDni.get(doc.value);
      if (first != null) errors.push(`DNI ${doc.value} repetido: ya figura en la fila ${first}.`);
      else firstByDni.set(doc.value, r.row);
    }

    const name = splitFullName(r.name);
    if ("error" in name) errors.push(name.error);

    const cargoRaw = cleanText(r.jobTitle);
    const key = cargoKey(cargoRaw);
    if (!key) errors.push("Cargo vacío.");

    const hire = parseDateCell(r.hireDate);
    if (hire.error) errors.push(`Fecha de ingreso: ${hire.error}`);
    const end = parseDateCell(r.endDate);
    if (end.error) errors.push(`Fecha de cese: ${end.error}`);
    if (hire.iso && end.iso && end.iso < hire.iso) errors.push(`La fecha de cese (${dmy(end.iso)}) es anterior a la de ingreso (${dmy(hire.iso)}).`);
    if (!hire.iso && !hire.error) warnings.push("Sin fecha de ingreso.");
    if (hire.iso && hire.iso > opts.today) warnings.push(`Ingreso futuro (${dmy(hire.iso)}).`);

    const salary = parseAmount(r.salary);
    if (salary == null) errors.push("Sueldo vacío.");
    else if (Number.isNaN(salary)) errors.push(`Sueldo «${cleanText(r.salary)}» no es numérico.`);
    else if (salary <= 0) errors.push("El sueldo debe ser mayor que cero.");
    else {
      if (salary < opts.rmv) warnings.push(`Sueldo menor a la RMV (${money(opts.rmv)}): ¿medio tiempo o practicante?`);
      if (salary > SALARY_CHECK) warnings.push(`Sueldo de ${money(salary)}: verifique el monto.`);
    }
    const okSalary = salary != null && !Number.isNaN(salary) && salary > 0 ? r2(salary) : null;

    const flag = parseYesNo(r.familyFlag);
    if (flag.unknown) warnings.push(`Asignación familiar «${flag.unknown}» no reconocida: se toma NO.`);
    const amountRaw = parseAmount(r.familyAmount);
    let familyAmount = 0;
    if (amountRaw != null && Number.isNaN(amountRaw)) errors.push(`Monto de asignación familiar «${cleanText(r.familyAmount)}» no es numérico.`);
    else if (flag.value) {
      if (amountRaw == null || amountRaw === 0) {
        familyAmount = familyDefault;
        warnings.push(`Asignación familiar sin monto: se usa el 10 % de la RMV (${money(familyDefault)}).`);
      } else if (amountRaw < 0) errors.push("El monto de la asignación familiar no puede ser negativo.");
      else {
        familyAmount = r2(amountRaw);
        if (Math.abs(familyAmount - familyDefault) > 0.005) warnings.push(`Asignación familiar ${money(familyAmount)} distinta del 10 % de la RMV (${money(familyDefault)}).`);
      }
    } else if (amountRaw != null && amountRaw > 0) warnings.push(`Asignación familiar «NO» con monto ${money(amountRaw)}: el monto se ignora.`);

    const pension = parsePension(r.pension);
    if (pension.error) errors.push(pension.error);
    else if (!pension.system) warnings.push("Sin sistema de pensiones (AFP / ONP).");
    const cuspp = parseCuspp(r.cuspp);
    if (pension.system && pension.system !== "ONP") {
      if (cuspp.warning) warnings.push(cuspp.warning);
      if (!cuspp.value) warnings.push("AFP sin CUSPP.");
    }
    const bankName = normalizeBank(r.bank);
    const account = parseAccount(r.account);
    if (account.error) errors.push(account.error);
    if (account.warning) warnings.push(account.warning);
    if (!account.value && !account.error) warnings.push("Sin cuenta de abono.");
    else if (account.value && !bankName) warnings.push("Cuenta sin entidad bancaria.");

    const legend = cleanText(r.legend);
    const ceasedByLegend = !!legend && /\b(BAJA|CESAD[OA]S?|CESE)\b/.test(foldText(legend));

    return {
      id: r.id,
      row: r.row,
      dni: doc.value,
      docKind: doc.kind,
      fullName: cleanText(r.name),
      lastName: "error" in name ? null : name.lastName,
      firstName: "error" in name ? null : name.firstName,
      cargoRaw,
      cargoKey: key || null,
      hireDate: hire.iso,
      endDate: end.iso,
      salary: okSalary,
      familyAllowance: flag.value,
      familyAmount,
      pensionSystem: pension.system,
      afpCommission: pension.system && pension.system !== "ONP" ? pension.commission : null,
      // El CUSPP solo corresponde a las AFP
      cuspp: pension.system === "ONP" ? null : cuspp.value,
      bankName,
      bankAccount: account.value,
      legend,
      ceasedByLegend,
      errors,
      warnings,
    };
  });
}

// -----------------------------------------------------------------------------
//  Cargos
// -----------------------------------------------------------------------------

/** Cargo del ERP que corresponde al texto del archivo: por nombre, código o alias (activos primero). */
export function matchJobTitle(key: string, jobs: readonly ContextJobTitle[]): CargoPlan["match"] {
  const ordered = [...jobs].sort((a, b) => Number(b.isActive) - Number(a.isActive));
  for (const j of ordered) if (cargoKey(j.name) === key) return { id: j.id, name: j.name, via: "NOMBRE" };
  for (const j of ordered) if (cargoKey(j.code) === key) return { id: j.id, name: j.name, via: "CODIGO" };
  for (const j of ordered) if (j.aliases.includes(key)) return { id: j.id, name: j.name, via: "ALIAS" };
  const core = cargoCoreKey(key);
  if (core) for (const j of ordered) if (cargoCoreKey(cargoKey(j.name)) === core || j.aliases.some((a) => cargoCoreKey(a) === core)) return { id: j.id, name: j.name, via: "PARECIDO" };
  return null;
}

/** Recurso de mano de obra del tarifario con el mismo nombre o puesto (prefiere MYPE y activos). */
export function suggestLaborResource(key: string, resources: readonly ContextLaborResource[]): ContextLaborResource | null {
  const keys = new Set(cargoKeysFor(key).map(cargoCoreKey));
  const hits = resources.filter((r) => r.isActive && (keys.has(cargoCoreKey(cargoKey(r.name))) || (r.position != null && keys.has(cargoCoreKey(cargoKey(r.position))))));
  hits.sort((a, b) => Number(b.rates?.regime === "MYPE") - Number(a.rates?.regime === "MYPE") || a.code.localeCompare(b.code));
  return hits[0] ?? null;
}

function planCargos(analyzed: readonly AnalyzedRow[], ctx: PayrollContext, choices: Record<string, CargoChoice>): CargoPlan[] {
  const byKey = new Map<string, { raw: string; rows: number }>();
  for (const r of analyzed) {
    if (!r.cargoKey) continue;
    const e = byKey.get(r.cargoKey);
    if (e) e.rows++;
    else byKey.set(r.cargoKey, { raw: r.cargoRaw ?? r.cargoKey, rows: 1 });
  }
  const jobs = new Map(ctx.jobTitles.map((j) => [j.id, j] as const));
  const resources = new Map(ctx.laborResources.map((r) => [r.id, r] as const));
  const takenCodes = new Set(ctx.jobTitles.map((j) => j.code.toUpperCase()));
  const takenNames = new Set(ctx.jobTitles.map((j) => cargoKey(j.name)));
  const resourceOf = (id: string | null | undefined) => {
    const r = id ? resources.get(id) : null;
    return r ? { id: r.id, code: r.code, name: r.name, unitPrice: r.unitPrice } : null;
  };

  return [...byKey.entries()]
    .sort((a, b) => a[1].raw.localeCompare(b[1].raw, "es"))
    .map(([key, info]) => {
      const errors: string[] = [];
      const warnings: string[] = [];
      const match = matchJobTitle(key, ctx.jobTitles);
      const suggested = suggestLaborResource(key, ctx.laborResources);
      const choice = choices[key];
      // Elección explícita del usuario; si no, la coincidencia; si no, crear
      let jobId = choice ? choice.jobTitleId : (match?.id ?? null);
      if (jobId && !jobs.has(jobId)) {
        errors.push("El cargo elegido ya no existe: elija otro.");
        jobId = null;
      }
      if (jobId) {
        const j = jobs.get(jobId)!;
        if (!j.isActive) warnings.push(`El cargo «${j.name}» está inactivo en el ERP.`);
        if (!choice && match?.via === "PARECIDO") warnings.push(`Se asocia a «${j.name}» por nombre parecido: si no es el mismo cargo, elija otro o «Crear».`);
        const addAlias = cargoKey(j.name) !== key && cargoKey(j.code) !== key && !j.aliases.includes(key);
        const lr = resourceOf(j.laborResourceId);
        if (!lr) warnings.push(`El cargo «${j.name}» no está vinculado a una tarifa de mano de obra: el costo se calcula con valores por defecto.`);
        return {
          key, raw: info.raw, rows: info.rows, match, suggestedResourceId: suggested?.id ?? null,
          action: "EXISTENTE" as const,
          jobTitle: { id: j.id, code: j.code, name: j.name, isActive: j.isActive },
          laborResource: lr,
          addAlias,
          errors,
          warnings,
        };
      }
      const name = cargoDisplayName(info.raw);
      if (takenNames.has(cargoKey(name))) errors.push(`Ya existe un cargo llamado «${name}»: elíjalo en la lista.`);
      takenNames.add(cargoKey(name));
      const code = cargoCode(info.raw, takenCodes);
      takenCodes.add(code);
      const resId = choice && "laborResourceId" in choice ? (choice.laborResourceId ?? null) : (suggested?.id ?? null);
      const lr = resourceOf(resId);
      if (resId && !lr) errors.push("La tarifa de mano de obra elegida ya no existe.");
      if (!lr) warnings.push("Cargo nuevo sin tarifa de mano de obra vinculada: el costo se calcula con valores por defecto.");
      return {
        key, raw: info.raw, rows: info.rows, match, suggestedResourceId: suggested?.id ?? null,
        action: "CREAR" as const,
        jobTitle: { id: null, code, name, isActive: true },
        laborResource: lr,
        addAlias: false,
        errors,
        warnings,
      };
    });
}

// -----------------------------------------------------------------------------
//  Plan
// -----------------------------------------------------------------------------

const yesNo = (b: boolean, amount: number | null) => (b ? `Sí${amount ? ` (${money(amount)})` : ""}` : "No");
const opt = (v: string | null | undefined) => (v == null || v === "" ? "—" : v);
const dateOpt = (v: string | null | undefined) => (v ? dmy(v) : "—");
const same = (a: number | null | undefined, b: number | null | undefined) => (a == null && b == null) || (a != null && b != null && Math.abs(a - b) < 0.00005);

export function planPayroll(analyzed: readonly AnalyzedRow[], ctx: PayrollContext, choices: PayrollChoices = {}): PayrollPlan {
  const cargos = planCargos(analyzed, ctx, choices.cargos ?? {});
  const cargoBy = new Map(cargos.map((c) => [c.key, c] as const));
  const byDni = new Map(ctx.employees.map((e) => [e.dni.toUpperCase(), e] as const));
  const jobs = new Map(ctx.jobTitles.map((j) => [j.id, j] as const));
  const resources = new Map(ctx.laborResources.map((r) => [r.id, r] as const));
  const excluded = new Set(choices.excluded ?? []);
  const newRegime: LaborRegimeCode = choices.regime ?? "MYPE";
  const today = ctx.today;

  const rows: PlannedRow[] = analyzed.map((a) => {
    const existing = a.dni ? (byDni.get(a.dni) ?? null) : null;
    const cargo = a.cargoKey ? (cargoBy.get(a.cargoKey) ?? null) : null;
    const errors = [...a.errors, ...(cargo?.errors.length ? [`Cargo: ${cargo.errors[0]}`] : [])];
    const warnings = [...a.warnings];
    const regime: LaborRegimeCode = existing?.laborRegime ?? newRegime;
    const resource = cargo?.laborResource ? (resources.get(cargo.laborResource.id) ?? null) : null;

    // Estado resultante
    let active = true;
    let terminationDate: string | null | undefined;
    if (a.endDate) {
      terminationDate = a.endDate;
      if (a.endDate <= today) active = false;
      else warnings.push(`Cese programado para el ${dmy(a.endDate)}: sigue activo hasta entonces.`);
    } else if (a.ceasedByLegend) {
      active = false;
      warnings.push(`Marcado «${a.legend}» en la leyenda de la planilla, sin fecha de cese: se registra cesado.`);
    } else if (existing && (!existing.isActive || (existing.terminationDate != null && existing.terminationDate <= today))) {
      // Figura en la planilla sin cese: reingreso
      terminationDate = null;
      warnings.push("Reingreso: estaba cesado en el ERP y vuelve a activo.");
    }
    if (!existing && !active && a.endDate) warnings.push(`Se registra cesado (cese el ${dmy(a.endDate)}).`);
    if (existing && a.lastName && a.firstName && foldText(`${existing.lastName} ${existing.firstName}`) !== foldText(`${a.lastName} ${a.firstName}`)) {
      warnings.push(`En el ERP figura como «${existing.lastName}, ${existing.firstName}»: se conservan los nombres del ERP.`);
    }

    const cost =
      a.salary != null
        ? payrollCost({ regime, baseSalary: a.salary, familyAllowance: a.familyAmount, rates: resource?.rates ?? null, remype: ctx.remype })
        : null;
    const apuRate = resource ? { code: resource.code, name: resource.name, hourly: resource.unitPrice } : null;
    const base: Omit<PlannedRow, "status" | "write" | "changes"> = {
      ...a,
      errors,
      warnings,
      existing: existing ? { id: existing.id, name: `${existing.lastName}, ${existing.firstName}`, isActive: existing.isActive } : null,
      jobTitleName: cargo?.jobTitle.name ?? null,
      regime,
      active,
      cost,
      apuRate,
      releasesAssignments: 0,
    };

    if (errors.length > 0 || !a.dni || !a.cargoKey || a.salary == null || !cost) return { ...base, status: "ERROR", write: null, changes: [] };
    if (excluded.has(a.id)) return { ...base, status: "EXCLUIDA", write: null, changes: [] };

    const wage = payrollWage(a.salary, a.familyAmount);
    const write: EmployeeWrite = {
      dni: a.dni,
      cargoKey: a.cargoKey,
      baseSalary: a.salary,
      familyAllowance: a.familyAllowance,
      familyAllowanceAmount: a.familyAllowance ? a.familyAmount : null,
      hourlyRate: wage.wageHourly,
      dailyRate: wage.wageDaily,
      isActive: active,
      ...(terminationDate !== undefined ? { terminationDate } : {}),
      ...(a.hireDate ? { hireDate: a.hireDate } : {}),
      ...(a.pensionSystem ? { pensionSystem: a.pensionSystem, afpCommission: a.afpCommission } : {}),
      ...(a.cuspp ? { cuspp: a.cuspp } : {}),
      ...(a.bankName ? { bankName: a.bankName } : {}),
      ...(a.bankAccount ? { bankAccount: a.bankAccount } : {}),
    };

    if (!existing) {
      return {
        ...base,
        status: "NUEVO",
        write: { ...write, firstName: a.firstName!, lastName: a.lastName!, laborRegime: newRegime, hireDate: a.hireDate ?? null, terminationDate: terminationDate ?? null },
        changes: [],
      };
    }

    // Cambios frente a la ficha
    const changes: RowChange[] = [];
    const add = (field: string, label: string, from: string, to: string) => {
      if (from !== to) changes.push({ field, label, from, to });
    };
    const oldJob = jobs.get(existing.jobTitleId)?.name ?? "—";
    if (cargo!.jobTitle.id !== existing.jobTitleId) add("jobTitleId", "Cargo", oldJob, cargo!.jobTitle.id ? cargo!.jobTitle.name : `${cargo!.jobTitle.name} (nuevo)`);
    if (!same(existing.baseSalary, write.baseSalary)) add("baseSalary", "Sueldo", existing.baseSalary == null ? "—" : money(existing.baseSalary), money(write.baseSalary));
    if (existing.familyAllowance !== write.familyAllowance || !same(existing.familyAllowance ? existing.familyAllowanceAmount : null, write.familyAllowanceAmount))
      add("familyAllowance", "Asignación familiar", yesNo(existing.familyAllowance, existing.familyAllowanceAmount), yesNo(write.familyAllowance, write.familyAllowanceAmount));
    if (!same(existing.hourlyRate, write.hourlyRate) || !same(existing.dailyRate, write.dailyRate))
      add("hourlyRate", "Tarifa de planilla (h / día)", `${existing.hourlyRate.toFixed(4)} / ${existing.dailyRate.toFixed(2)}`, `${write.hourlyRate.toFixed(4)} / ${write.dailyRate.toFixed(2)}`);
    if (write.hireDate && write.hireDate !== existing.hireDate) add("hireDate", "Fecha de ingreso", dateOpt(existing.hireDate), dateOpt(write.hireDate));
    if (write.terminationDate !== undefined && write.terminationDate !== existing.terminationDate) add("terminationDate", "Fecha de cese", dateOpt(existing.terminationDate), dateOpt(write.terminationDate));
    if (write.isActive !== existing.isActive) add("isActive", "Estado", existing.isActive ? "Activo" : "Cesado", write.isActive ? "Activo (reingreso)" : "Cesado");
    if (write.pensionSystem && (write.pensionSystem !== existing.pensionSystem || (write.afpCommission ?? null) !== existing.afpCommission))
      add("pensionSystem", "Pensiones", pensionLabel(existing.pensionSystem, existing.afpCommission), pensionLabel(write.pensionSystem, write.afpCommission));
    if (write.cuspp && write.cuspp !== existing.cuspp) add("cuspp", "CUSPP", opt(existing.cuspp), write.cuspp);
    if (write.bankName && write.bankName !== existing.bankName) add("bankName", "Banco", opt(existing.bankName), write.bankName);
    if (write.bankAccount && write.bankAccount !== existing.bankAccount) add("bankAccount", "Cuenta", opt(existing.bankAccount), write.bankAccount);

    const releases = existing.isActive && !write.isActive ? existing.openAssignments : 0;
    if (releases) warnings.push(`Queda cesado: se liberan ${releases} asignación(es) a OT abiertas.`);
    return { ...base, warnings, status: changes.length ? "ACTUALIZA" : "SIN_CAMBIOS", write, changes, releasesAssignments: releases };
  });

  const counted = rows.filter((r) => r.status !== "ERROR" && r.status !== "EXCLUIDA");
  const usedCargoKeys = new Set(counted.map((r) => r.cargoKey));
  const usedCargos = cargos.filter((c) => usedCargoKeys.has(c.key));
  const summary: PayrollSummary = {
    rows: rows.length,
    valid: rows.filter((r) => r.status !== "ERROR").length,
    errors: rows.filter((r) => r.status === "ERROR").length,
    excluded: rows.filter((r) => r.status === "EXCLUIDA").length,
    create: counted.filter((r) => r.status === "NUEVO").length,
    update: counted.filter((r) => r.status === "ACTUALIZA").length,
    unchanged: counted.filter((r) => r.status === "SIN_CAMBIOS").length,
    ceased: counted.filter((r) => !r.active && (r.status === "NUEVO" || r.changes.some((c) => c.field === "isActive"))).length,
    rehired: counted.filter((r) => r.active && r.changes.some((c) => c.field === "isActive")).length,
    withWarnings: counted.filter((r) => r.warnings.length > 0).length,
    jobTitlesToCreate: usedCargos.filter((c) => c.action === "CREAR").length,
    aliasesToAdd: usedCargos.filter((c) => c.addAlias).length,
    cargoErrors: cargos.filter((c) => c.errors.length > 0).length,
  };
  return { rows, cargos, summary };
}

/** «Hoja!fila» legible. */
export function payrollRowLabel(r: { row: number }) {
  return `Fila ${r.row}`;
}

// -----------------------------------------------------------------------------
//  Confirmación (lo que envía el navegador junto con el archivo)
// -----------------------------------------------------------------------------

const idSchema = z.string().min(1).max(64);

export const confirmPayrollSchema = z.object({
  sha256: z.string().regex(/^[0-9a-f]{64}$/, "Huella del archivo inválida"),
  sheet: z.string().min(1).max(120),
  regime: z.enum(["MYPE", "REGIMEN_GENERAL", "CONSTRUCCION_CIVIL", "LOCACION_SERVICIOS"]),
  cargos: z.record(z.string().max(160), z.object({ jobTitleId: idSchema.nullable(), laborResourceId: idSchema.nullable().optional() })).default({}),
  excluded: z.array(z.string().max(200)).max(5000).default([]),
  expected: z.object({ create: z.number().int().min(0), update: z.number().int().min(0), jobTitles: z.number().int().min(0) }).optional(),
});
export type ConfirmPayrollInput = z.input<typeof confirmPayrollSchema>;
