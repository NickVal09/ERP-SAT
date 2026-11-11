/**
 * Importa el catálogo del libro maestro APU.xlsx de SAT INDUSTRIALES:
 *
 *   Personal      P-xxx    → mano de obra, pequeña empresa REMYPE (costo hh y día por la hoja Personal)
 *   Materiales    M-xxxxx  → precio de lista; precio APU = lista × factor de margen (Materiales!B7)
 *   Equipos       E-xxxxx  → tarifa directa (hm); E-00000 = herramientas como % de la mano de obra
 *   Subcontratos  S-xxxxx
 *   Parámetros    RMV, asignación familiar, CTS y gratificación (Personal, bloque PARÁMETROS),
 *                 feriados y vacaciones (fila 8) y factor de materiales (Materiales!B7)
 *
 * Crea o actualiza cada recurso por su código, con el mismo servicio que la
 * pantalla de Maestros (precio calculado por el motor, historial de precios y
 * bitácora). No borra nada y no cambia las cotizaciones existentes (sus APU
 * guardan el precio con el que se cotizó). Las filas «Sin …» del libro se omiten.
 *
 *   npm run db:importar-apu -- "C:\ruta\APU.xlsx"            (solo muestra lo que haría)
 *   npm run db:importar-apu -- "C:\ruta\APU.xlsx" --aplicar  (importa)
 */
import ExcelJS from "exceljs";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { REMYPE_DEFAULTS, type RemypeParams } from "@/lib/engine/labor-remype";
import { priceResource, type PricingContext } from "@/lib/masters/pricing";
import { resourceInputSchema, type ResourceFormInput, type ResourceInput } from "@/lib/validation/resources";
import { saveResource } from "@/server/masters/resources.service";
import { saveMaterialMargin, saveRemypeParams } from "@/server/masters/margins.service";
import { loadTiers } from "@/server/masters/resources.data";

type Cell = ExcelJS.CellValue;
const plain = (v: Cell): string | number | null => {
  if (v == null) return null;
  if (typeof v === "number" || typeof v === "string") return v;
  if (typeof v === "boolean") return Number(v);
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object" && "result" in v) return plain(v.result as Cell);
  if (typeof v === "object" && "richText" in v) return v.richText.map((t) => t.text).join("");
  return null;
};
const str = (ws: ExcelJS.Worksheet, addr: string) => String(plain(ws.getCell(addr).value) ?? "").trim();
const num = (ws: ExcelJS.Worksheet, addr: string, fallback = 0) => {
  const v = plain(ws.getCell(addr).value);
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) && String(v ?? "").trim() !== "" ? n : fallback;
};

/** Filas de datos: código con el prefijo de la hoja y descripción (sin las filas «Sin …»). */
function dataRows(ws: ExcelJS.Worksheet, prefix: string) {
  const rows: number[] = [];
  const re = new RegExp(`^${prefix}-\\d+$`);
  ws.eachRow((_, r) => {
    if (re.test(str(ws, `A${r}`)) && str(ws, `B${r}`) && !/^sin\s/i.test(str(ws, `B${r}`))) rows.push(r);
  });
  return rows;
}

const DISCIPLINES: Record<string, ResourceInput["discipline"]> = { CIVIL: "CIVIL", MECANICA: "MECANICA", ELECTRICA: "ELECTRICA", INSTRUMENTACION: "INSTRUMENTACION" };
const discipline = (text: string) => DISCIPLINES[text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase()] ?? "GENERAL";

function laborCategory(category: string, name: string) {
  const c = category.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/^ingenier/i.test(name)) return "INGENIERO" as const;
  if (c.startsWith("supervisor")) return "SUPERVISOR" as const;
  if (c.startsWith("asistente")) return "ADMINISTRATIVO" as const;
  if (c.startsWith("ayudante")) return /^oficial/i.test(name) ? ("OFICIAL" as const) : ("AYUDANTE" as const);
  if (/^operario/i.test(name)) return "OPERARIO" as const;
  return "TECNICO" as const;
}

/** Unidad del libro → código del ERP (crea la unidad si falta). */
const UNIT_ALIASES: Record<string, string> = { "%m.o.": "%MO", "%mo": "%MO", día: "dia", dias: "dia", días: "dia", und: "und", unid: "und" };
const UNIT_NAMES: Record<string, string> = { par: "Par", pza: "Pieza", jgo: "Juego", kit: "Kit", rll: "Rollo", lt: "Litro", bls: "Bolsa", cja: "Caja", psj: "Pasaje" };

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  const apply = args.includes("--aplicar");
  if (!file) throw new Error('Indique la ruta del libro: npm run db:importar-apu -- "C:\\ruta\\APU.xlsx" [--aplicar]');

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const sheet = (name: string) => {
    const ws = wb.getWorksheet(name);
    if (!ws) throw new Error(`El libro no tiene la hoja «${name}».`);
    return ws;
  };
  const per = sheet("Personal");
  const mat = sheet("Materiales");
  const eq = sheet("Equipos");
  const sub = sheet("Subcontratos");

  // --- Parámetros de la empresa -------------------------------------------------------------
  const paramRow = (label: RegExp) => {
    let found = 0;
    per.eachRow((_, r) => {
      if (!found && label.test(str(per, `A${r}`))) found = r;
    });
    return found;
  };
  const p = (label: RegExp, fallback: number) => {
    const r = paramRow(label);
    return r ? num(per, `D${r}`, fallback) : fallback;
  };
  const remype: RemypeParams = {
    rmv: p(/^RMV/i, REMYPE_DEFAULTS.rmv),
    familyAllowancePct: p(/^Asignaci[oó]n familiar/i, REMYPE_DEFAULTS.familyAllowancePct),
    ctsFactor: p(/^CTS/i, REMYPE_DEFAULTS.ctsFactor),
    gratificationFactor: p(/^Gratificaci/i, REMYPE_DEFAULTS.gratificationFactor),
    holidayDaysPerYear: Math.round(num(per, "K8", REMYPE_DEFAULTS.holidayDaysPerYear / 12) * 12 * 1e6) / 1e6,
    vacationDaysPerYear: num(per, "N8", REMYPE_DEFAULTS.vacationDaysPerYear),
    ordinaryHours: REMYPE_DEFAULTS.ordinaryHours,
  };
  const gratiBonus = p(/^Bonif/i, 0.09);
  const materialFactor = num(mat, "B7", 1.3);
  const rates = {
    ot1: num(per, "F7", 0.25),
    ot2: num(per, "H7", 0.35),
    essalud: num(per, "O8", 0.09),
    sctrP: num(per, "P8", 0.0092),
    sctrS: num(per, "Q8", 0.0077),
    vida: num(per, "R8", 0.005),
    senati: num(per, "S8", 0.0075),
  };

  // --- Usuario de la bitácora (administrador activo) ----------------------------------------
  const admin = await prisma.user.findFirst({
    where: { isActive: true, roles: { some: { role: { code: "ADMIN" } } } },
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
  });
  if (!admin) throw new Error("No hay un usuario administrador activo para registrar la importación.");
  const user: CurrentUser = { id: admin.id, name: admin.name, roles: ["ADMIN"], permissions: [] };

  // --- Unidades -----------------------------------------------------------------------------
  const units = new Map((await prisma.unitOfMeasure.findMany({ select: { id: true, code: true } })).map((u) => [u.code.toLowerCase(), u] as const));
  const missingUnits = new Set<string>();
  const unitCode = (text: string) => {
    const t = text.trim();
    const code = UNIT_ALIASES[t.toLowerCase()] ?? t.toLowerCase();
    if (!units.has(code.toLowerCase())) missingUnits.add(code);
    return code;
  };

  // --- Recursos del libro ---------------------------------------------------------------------
  type Planned = { input: ResourceFormInput; unit: string; label: string };
  const planned: Planned[] = [];
  const common = (code: string, name: string, unit: string, disc: string) => ({
    id: null,
    code,
    name,
    unitId: "",
    discipline: discipline(disc),
    expectedUpdatedAt: null,
    priceSource: "LISTA" as const,
    priceReference: "APU.xlsx",
  });

  for (const r of dataRows(per, "P")) {
    const name = str(per, `B${r}`);
    planned.push({
      unit: "hh",
      label: "Personal",
      input: {
        ...common(str(per, `A${r}`), name, "hh", ""),
        category: "MANO_DE_OBRA",
        labor: {
          laborCategory: laborCategory(str(per, `C${r}`), name),
          monthlySalary: num(per, `D${r}`),
          familyAllowance: num(per, `J${r}`),
          dailyHours: num(per, `E${r}`, 8),
          weeklyHours: 48,
          gratificationRate: 0.166667,
          gratificationBonusRate: gratiBonus,
          ctsRate: 0.097222,
          vacationRate: 0.083333,
          essaludRate: rates.essalud,
          sctrHealthRate: rates.sctrS,
          sctrPensionRate: rates.sctrP,
          lifeInsuranceRate: rates.vida,
          otherChargesRate: rates.senati,
          monthlyFixedAllowances: 0,
          overtimeTier1Hours: 2,
          overtimeTier1Factor: rates.ot1,
          overtimeTier2Factor: rates.ot2,
          regime: "MYPE",
          eppMonthly: num(per, `T${r}`),
          eppSpecialMonthly: num(per, `U${r}`),
          covidMonthly: num(per, `V${r}`),
          medicalExamMonthly: num(per, `W${r}`),
        },
      },
    });
  }
  for (const r of dataRows(mat, "M")) {
    planned.push({
      unit: unitCode(str(mat, `G${r}`) || "und"),
      label: "Material",
      input: {
        ...common(str(mat, `A${r}`), str(mat, `B${r}`), "", str(mat, `E${r}`)),
        category: "MATERIAL",
        material: {
          listCost: num(mat, `H${r}`),
          marginOverride: null,
          sku: "",
          brand: str(mat, `C${r}`),
          model: str(mat, `D${r}`),
          specification: str(mat, `F${r}`),
          minStock: 0,
          leadTimeDays: 0,
          suggestedSupplierId: null,
        },
      },
    });
  }
  for (const r of dataRows(eq, "E")) {
    const unit = unitCode(str(eq, `E${r}`) || "hm");
    const percent = unit === "%MO";
    const name = str(eq, `B${r}`);
    const type = str(eq, `C${r}`).toLowerCase();
    planned.push({
      unit,
      label: percent ? "Herramientas (% M.O.)" : "Equipo",
      input: {
        ...common(str(eq, `A${r}`), name, unit, str(eq, `D${r}`)),
        category: "EQUIPO_HERRAMIENTA",
        equipment: {
          ownership: percent || /herramienta/.test(type) ? "HERRAMIENTA_MENOR" : /^alquiler/i.test(name) || /alquil/.test(type) ? "ALQUILADO" : "PROPIO",
          rateMode: "DIRECTA",
          // El % de mano de obra (5 %) se fija en cada APU; la tarifa del recurso queda en 0, como en el maestro
          directCost: percent ? 0 : num(eq, `F${r}`),
          capacity: "",
          brand: "",
          model: "",
          acquisitionValue: 0,
          residualValuePct: 0.2,
          usefulLifeYears: 5,
          annualHours: 2000,
          interestRate: 0.12,
          insuranceRate: 0.03,
          maintenanceFactor: 0.8,
          fuelGalPerHour: 0,
          fuelPricePerGal: 0,
          lubricantFactor: 0,
          wearCostPerHour: 0,
          rentalRatePerHour: null,
        },
      },
    });
  }
  for (const r of dataRows(sub, "S")) {
    const name = str(sub, `B${r}`);
    planned.push({
      unit: unitCode(str(sub, `E${r}`) || "und"),
      label: "Subcontrato",
      input: {
        ...common(str(sub, `A${r}`), name, "", str(sub, `D${r}`)),
        category: "SUBCONTRATO",
        subcontract: { scope: name.length >= 3 ? name : `Subcontrato ${name}`, supplierId: null, baseCost: num(sub, `F${r}`), marginFactor: 1 },
      },
    });
  }

  // --- Vista previa -----------------------------------------------------------------------------
  const ctx: PricingContext = { materialFactor, remype };
  const tiers = new Map(await Promise.all((["MANO_DE_OBRA", "MATERIAL", "EQUIPO_HERRAMIENTA", "SUBCONTRATO"] as const).map(async (c) => [c, await loadTiers(prisma, c)] as const)));
  const existing = new Map(
    (await prisma.resource.findMany({ where: { code: { in: planned.map((x) => x.input.code) } }, select: { id: true, code: true, category: true, unitPrice: true } })).map(
      (r) => [r.code, r] as const,
    ),
  );
  console.log(`Libro: ${file}`);
  console.log(
    `Parámetros: RMV S/ ${remype.rmv} · AF ${Number(remype.familyAllowancePct) * 100} % · CTS ×${remype.ctsFactor} · gratificación ×${remype.gratificationFactor} · feriados ${remype.holidayDaysPerYear}/año · vacaciones ${remype.vacationDaysPerYear} días · factor de materiales ${materialFactor}`,
  );
  if (missingUnits.size) console.log(`Unidades nuevas: ${[...missingUnits].join(", ")}`);
  const conflicts: string[] = [];
  const valid = new Map<Planned, ResourceInput>();
  for (const x of planned) valid.set(x, resourceInputSchema.parse({ ...x.input, unitId: "pendiente" }));
  for (const x of planned) {
    const v = valid.get(x)!;
    const before = existing.get(x.input.code);
    if (before && before.category !== x.input.category) conflicts.push(`${x.input.code}: ya existe como ${before.category}; se omite.`);
    const pricing = priceResource(
      v.category === "MANO_DE_OBRA"
        ? { category: "MANO_DE_OBRA", labor: v.labor }
        : v.category === "MATERIAL"
          ? { category: "MATERIAL", listCost: v.material.listCost, marginOverride: null }
          : v.category === "EQUIPO_HERRAMIENTA"
            ? { category: "EQUIPO_HERRAMIENTA", rateMode: "DIRECTA", equipment: v.equipment, directCost: v.equipment.directCost }
            : { category: "SUBCONTRATO", baseCost: v.subcontract.baseCost, marginFactor: 1 },
      tiers.get(x.input.category)!,
      ctx,
    );
    const action = !before ? "crear" : before.category !== x.input.category ? "OMITIR" : "actualizar";
    const was = before && action === "actualizar" ? ` (antes S/ ${before.unitPrice.toNumber()})` : "";
    console.log(`  ${action.padEnd(10)} ${x.input.code.padEnd(8)} ${x.label.padEnd(22)} ${x.input.name.slice(0, 55).padEnd(55)} ${x.unit.padEnd(5)} S/ ${pricing.unitPrice}${was}`);
  }
  console.log(`Total: ${planned.length} recursos (${planned.filter((x) => !existing.has(x.input.code)).length} nuevos).`);
  if (conflicts.length) console.log(`Conflictos:\n  ${conflicts.join("\n  ")}`);
  if (!apply) {
    console.log("\nVista previa: no se guardó nada. Agregue --aplicar para importar.");
    return;
  }

  // --- Importación --------------------------------------------------------------------------------
  for (const code of missingUnits) {
    const u = await prisma.unitOfMeasure.create({ data: { code, name: UNIT_NAMES[code] ?? code } });
    units.set(code.toLowerCase(), { id: u.id, code: u.code });
  }
  const steps = [
    await saveMaterialMargin(user, { mode: "FACTOR_UNICO", factor: materialFactor }),
    await saveRemypeParams(user, remype),
  ];
  for (const s of steps) if (!s.ok) throw new Error(s.error);
  let ok = 0;
  const errors: string[] = [];
  for (const x of planned) {
    const before = existing.get(x.input.code);
    if (before && before.category !== x.input.category) continue;
    const input = { ...valid.get(x)!, id: before?.id ?? null, unitId: units.get(x.unit.toLowerCase())!.id };
    const res = await saveResource(user, input);
    if (res.ok) ok++;
    else errors.push(`${x.input.code}: ${res.error}`);
  }
  console.log(`\nImportados ${ok} de ${planned.length} recursos.${steps.map((s) => (s.ok ? ` ${s.message}` : "")).join("")}`);
  if (errors.length) {
    console.log(`Errores:\n  ${errors.join("\n  ")}`);
    process.exitCode = 1;
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
