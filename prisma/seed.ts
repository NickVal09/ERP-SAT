/**
 * Datos iniciales: roles y permisos (RBAC), unidades, calendario Perú 2026–2027,
 * recursos de ejemplo con costos calculados por el motor, proveedores demo,
 * un cliente con contacto, las cotizaciones demo SAT-26-PE-0001/0002 Rev A, cargos y
 * personal demo de RR. HH. (prisma/seed-field.ts).
 * Idempotente (upsert).
 *
 *   SEED_ADMIN_PASSWORD="..." npm run db:seed
 */
import { PrismaClient, Prisma, type ResourceCategory } from "@prisma/client";
import { hashPassword, seedDemoUsers, seedRbac } from "./seed-rbac";
import { seedFieldData } from "./seed-field";
import { equipmentHourlyRate, laborCost } from "../src/lib/engine/apu-engine";
import { peruNationalHolidays } from "../src/lib/masters/holidays-pe";

const prisma = new PrismaClient();
const dec = (n: number) => new Prisma.Decimal(n.toString());

// Feriados nacionales Perú 2026 — verificar contra el calendario oficial publicado en El Peruano
/** Calendario precargado: feriados nacionales del año en curso y el siguiente (editables en Maestros → Calendario). */
const HOLIDAY_YEARS = [2026, 2027];

const UNITS: [string, string][] = [
  ["hh", "Hora hombre"], ["hm", "Hora máquina"], ["und", "Unidad"], ["m", "Metro"], ["m2", "Metro cuadrado"], ["m3", "Metro cúbico"],
  ["kg", "Kilogramo"], ["gal", "Galón"], ["glb", "Global"], ["dia", "Día"], ["mes", "Mes"], ["%MO", "Porcentaje de mano de obra"], ["pto", "Punto"],
];

async function main() {
  // --- RBAC ------------------------------------------------------------------
  await seedRbac(prisma, "reset");

  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!adminPassword || adminPassword.length < 12) throw new Error("Defina SEED_ADMIN_PASSWORD (mín. 12 caracteres) en .env");
  const admin = await prisma.user.upsert({
    where: { email: (process.env.SEED_ADMIN_EMAIL ?? "admin@sat.local").toLowerCase() },
    create: { email: (process.env.SEED_ADMIN_EMAIL ?? "admin@sat.local").toLowerCase(), name: "Administrador", passwordHash: hashPassword(adminPassword) },
    update: {},
  });
  const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: "ADMIN" } });
  await prisma.userRole.upsert({ where: { userId_roleId: { userId: admin.id, roleId: adminRole.id } }, create: { userId: admin.id, roleId: adminRole.id }, update: {} });

  // Usuarios demo: uno por etapa de firma, más almacén, residente y supervisor de campo
  // (solo si se define SEED_DEMO_PASSWORD). La segregación de funciones impide que una
  // misma persona firme dos etapas.
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  if (demoPassword) await seedDemoUsers(prisma, demoPassword);

  // --- Unidades y calendario ---------------------------------------------------
  for (const [code, name] of UNITS) await prisma.unitOfMeasure.upsert({ where: { code }, create: { code, name }, update: { name } });
  const unit = Object.fromEntries((await prisma.unitOfMeasure.findMany()).map((u) => [u.code, u.id]));

  const calendar = await prisma.workCalendar.upsert({
    where: { name: "Obra Lun–Sáb (Perú)" },
    create: { name: "Obra Lun–Sáb (Perú)", weekendMask: "0000001", isDefault: true },
    update: {},
  });
  // Solo crea los que faltan: no pisa los feriados editados en Maestros → Calendario
  for (const { date, name } of HOLIDAY_YEARS.flatMap(peruNationalHolidays)) {
    await prisma.holiday.upsert({
      where: { calendarId_date: { calendarId: calendar.id, date: new Date(`${date}T00:00:00Z`) } },
      create: { calendarId: calendar.id, date: new Date(`${date}T00:00:00Z`), name },
      update: {},
    });
  }

  // --- Márgenes por umbral de costo ----------------------------------------------
  if ((await prisma.marginTier.count()) === 0) {
    await prisma.marginTier.createMany({
      data: [
        { category: "MATERIAL", minCost: dec(0), maxCost: dec(100), factor: dec(1.3) },
        { category: "MATERIAL", minCost: dec(100), maxCost: dec(1000), factor: dec(1.2) },
        { category: "MATERIAL", minCost: dec(1000), maxCost: null, factor: dec(1.12) },
      ],
    });
  }

  // --- Recursos ------------------------------------------------------------------
  async function resource(code: string, name: string, category: ResourceCategory, unitCode: string, baseCost: number, unitPrice = baseCost) {
    return prisma.resource.upsert({
      where: { code },
      create: { code, name, category, unitId: unit[unitCode]!, baseCost: dec(baseCost), unitPrice: dec(unitPrice) },
      update: { name, baseCost: dec(baseCost), unitPrice: dec(unitPrice) },
    });
  }

  const labor: [string, string, "OPERARIO" | "OFICIAL" | "AYUDANTE" | "INGENIERO" | "SUPERVISOR", number][] = [
    ["MO-0001", "Operario electricista", "OPERARIO", 3000],
    ["MO-0002", "Oficial electricista", "OFICIAL", 2400],
    ["MO-0003", "Ayudante", "AYUDANTE", 1800],
    ["MO-0010", "Ingeniero residente", "INGENIERO", 7500],
    ["MO-0011", "Supervisor SSOMA", "SUPERVISOR", 5000],
  ];
  const res: Record<string, string> = {};
  for (const [code, position, laborCategory, salary] of labor) {
    const c = laborCost({ monthlySalary: salary, sctrHealthRate: 0.0123, sctrPensionRate: 0.0117 });
    const r = await resource(code, position, "MANO_DE_OBRA", "hh", c.hourlyCost);
    res[code] = r.id;
    await prisma.laborRate.upsert({
      where: { resourceId: r.id },
      create: {
        resourceId: r.id, position, laborCategory, monthlySalary: dec(salary), sctrHealthRate: dec(0.0123), sctrPensionRate: dec(0.0117),
        cacheLegalHourlyWage: dec(c.legalHourlyWage), cacheMonthlyCost: dec(c.monthlyCost), cacheHourlyCost: dec(c.hourlyCost),
      },
      update: { monthlySalary: dec(salary), cacheMonthlyCost: dec(c.monthlyCost), cacheHourlyCost: dec(c.hourlyCost) },
    });
  }

  const materials: [string, string, string, number][] = [
    ["MT-0001", "Cable NYY 3×10 mm²", "m", 9.8],
    ["MT-0002", "Tablero de distribución 400 A autosoportado", "und", 3500],
    ["MT-0003", "Tubo conduit EMT 3/4\"", "und", 18.5],
  ];
  for (const [code, name, u, cost] of materials) {
    const factor = cost < 100 ? 1.3 : cost < 1000 ? 1.2 : 1.12;
    const r = await resource(code, name, "MATERIAL", u, cost, Math.round(cost * factor * 100) / 100);
    res[code] = r.id;
    await prisma.material.upsert({ where: { resourceId: r.id }, create: { resourceId: r.id }, update: {} });
  }

  // La grúa guarda sus parámetros IMA (tarifa calculada); los demás usan tarifa directa
  const craneParams = { acquisitionValue: 380000, fuelGalPerHour: 3, fuelPricePerGal: 16, lubricantFactor: 0.1 };
  const crane = equipmentHourlyRate({ ownership: "PROPIO", ...craneParams });
  for (const [code, name, u, cost, ownership] of [
    ["EQ-0001", "Herramientas manuales", "%MO", 0, "HERRAMIENTA_MENOR"],
    ["EQ-0002", "Megómetro 5 kV", "hm", 6.5, "PROPIO"],
    ["EQ-0003", "Camión grúa 12 t", "hm", crane.hourlyRate, "PROPIO"],
  ] as const) {
    const r = await resource(code, name, "EQUIPO_HERRAMIENTA", u, cost);
    res[code] = r.id;
    const calculated =
      code === "EQ-0003"
        ? {
            rateMode: "CALCULADA" as const,
            acquisitionValue: dec(craneParams.acquisitionValue),
            fuelGalPerHour: dec(craneParams.fuelGalPerHour),
            fuelPricePerGal: dec(craneParams.fuelPricePerGal),
            lubricantFactor: dec(craneParams.lubricantFactor),
          }
        : { rateMode: "DIRECTA" as const };
    await prisma.equipment.upsert({
      where: { resourceId: r.id },
      create: { resourceId: r.id, ownership, cacheHourlyRate: dec(cost), ...calculated },
      update: {},
    });
  }

  const sub = await resource("SC-0001", "Pruebas de aislamiento y protocolos", "SUBCONTRATO", "glb", 150);
  res["SC-0001"] = sub.id;
  await prisma.subcontract.upsert({ where: { resourceId: sub.id }, create: { resourceId: sub.id, scope: "Megado y protocolos de pruebas", baseCost: dec(150) }, update: {} });

  // --- Proveedores demo (RUC ficticios con dígito verificador válido) -------------------
  // Se asocian a los recursos solo si estos aún no tienen proveedor.
  const DEMO_SUPPLIERS = [
    {
      ruc: "20600000005", businessName: "Distribuidora Eléctrica del Norte S.A.C. (demo)", contactName: "Ventas corporativas",
      paymentTerms: "Crédito 30 días", rating: 4.5, materials: ["MT-0001", "MT-0003"], subcontracts: [] as string[],
    },
    {
      ruc: "20600000013", businessName: "Tableros y Control Industrial S.A.C. (demo)", contactName: "Área comercial",
      paymentTerms: "Adelanto 50 % y saldo contra entrega", rating: 4, materials: ["MT-0002"], subcontracts: [] as string[],
    },
    {
      ruc: "20600000021", businessName: "Servicios de Pruebas Eléctricas E.I.R.L. (demo)", contactName: "Jefe de servicios",
      paymentTerms: "Crédito 15 días", rating: 4, materials: [] as string[], subcontracts: ["SC-0001"],
    },
  ];
  for (const s of DEMO_SUPPLIERS) {
    const supplier = await prisma.supplier.upsert({
      where: { ruc: s.ruc },
      create: { ruc: s.ruc, businessName: s.businessName, contactName: s.contactName, paymentTerms: s.paymentTerms, rating: dec(s.rating), address: "Chiclayo" },
      update: {},
    });
    const ids = (codes: string[]) => codes.map((c) => res[c]!);
    await prisma.material.updateMany({ where: { resourceId: { in: ids(s.materials) }, suggestedSupplierId: null }, data: { suggestedSupplierId: supplier.id } });
    await prisma.subcontract.updateMany({ where: { resourceId: { in: ids(s.subcontracts) }, supplierId: null }, data: { supplierId: supplier.id } });
  }

  // --- Almacén central con stock inicial (para "stock vs compra" en la explosión) ----
  // Saldo y kardex se crean juntos, como lo haría un ajuste de inventario real.
  const warehouse = await prisma.warehouse.upsert({
    where: { code: "ALM-CEN" },
    create: { code: "ALM-CEN", name: "Almacén Central Chiclayo", type: "CENTRAL" },
    update: {},
  });
  const INITIAL_STOCK: [code: string, quantity: number][] = [["MT-0001", 120], ["MT-0002", 1], ["MT-0003", 40]];
  for (const [code, quantity] of INITIAL_STOCK) {
    const resourceId = res[code]!;
    const key = { warehouseId_resourceId: { warehouseId: warehouse.id, resourceId } };
    if (await prisma.stockItem.findUnique({ where: key })) continue;
    const cost = materials.find(([c]) => c === code)![3];
    await prisma.$transaction([
      prisma.inventoryMovement.create({
        data: {
          warehouseId: warehouse.id, resourceId, type: "AJUSTE_POSITIVO", quantity: dec(quantity), unitCost: dec(cost), totalCost: dec(quantity * cost),
          balanceQty: dec(quantity), balanceAvgCost: dec(cost), documentRef: "Inventario inicial", createdById: admin.id,
        },
      }),
      prisma.stockItem.create({ data: { warehouseId: warehouse.id, resourceId, quantity: dec(quantity), avgCost: dec(cost) } }),
    ]);
  }

  // --- Datos de la empresa para el FCC (se completan desde la pantalla FCC) ---------
  await prisma.companySetting.upsert({
    where: { key: "company.profile" },
    create: {
      key: "company.profile",
      value: { legalName: "SAT INDUSTRIALES S.A.C.", ruc: "20539249640", address: "", phone: "", email: "", website: "", area: "Área de Ingeniería", signatoryName: "", signatoryTitle: "" },
    },
    update: {},
  });

  // --- Cotizaciones demo ------------------------------------------------------------
  const client = await prisma.client.upsert({
    where: { ruc: "20100000001" },
    create: { ruc: "20100000001", businessName: "Cliente Demo S.A.C.", sector: "Agroindustria" },
    update: {},
  });
  const contact =
    (await prisma.clientContact.findFirst({ where: { clientId: client.id } })) ??
    (await prisma.clientContact.create({ data: { clientId: client.id, name: "Responsable de Mantenimiento (demo)", position: "Jefe de Mantenimiento" } }));
  const DEMO_TERMS = {
    scope:
      "Suministro e instalación de tablero general de distribución 400 A autosoportado y tendido de alimentadores NYY 3×10 mm² en bandeja existente.\n" +
      "- Pruebas de aislamiento con megómetro y protocolos firmados.\n" +
      "- Personal propio acreditado y supervisión SSOMA permanente.",
    paymentTerms: "30 % de adelanto con la orden de compra; 70 % contra valorización y conformidad, factura a 30 días.",
    deliveryTerms: "Suministro de tablero en 4 semanas; instalación según cronograma, desde la entrega del frente de trabajo.",
    warrantyTerms: "Doce (12) meses luego de la instalación.",
    exclusions: "Obras civiles, bases y canalizaciones nuevas.\nTrámites ante la concesionaria eléctrica.",
    notes: "Trabajos en horario diurno de lunes a sábado.",
  };

  async function demoQuote(code: string, title: string, extra: { contactId?: string; terms?: typeof DEMO_TERMS } = {}) {
    if (await prisma.projectQuote.findUnique({ where: { code_revision: { code, revision: "A" } } })) return;
    const quote = await prisma.projectQuote.create({
      data: {
        code, revision: "A", title, clientId: client.id, contactId: extra.contactId,
        location: "Planta Chiclayo", discipline: "ELECTRICA", calendarId: calendar.id, createdById: admin.id, ownerId: admin.id,
        startDate: new Date("2026-11-16T00:00:00Z"), endDate: new Date("2026-11-28T00:00:00Z"),
        ...extra.terms,
        markup: { create: { utilityPct: dec(0.1) } },
        overheadItems: {
          create: [
            { group: "PERSONAL_TECNICO", nature: "VARIABLE", basis: "DIAS_HABILES", description: "Ingeniero residente", resourceId: res["MO-0010"], participation: dec(0.5), unitCost: dec(350), isSupervision: true, sortOrder: 0 },
            { group: "SSOMA", nature: "VARIABLE", basis: "DIAS_HABILES", description: "Supervisor SSOMA", resourceId: res["MO-0011"], unitCost: dec(250), isSupervision: true, sortOrder: 1 },
            { group: "SEGUROS_Y_FIANZAS", nature: "FIJO", basis: "GLOBAL", description: "Carta fianza de fiel cumplimiento", unitCost: dec(500), sortOrder: 2 },
          ],
        },
      },
    });
    const t1 = await prisma.wbsItem.create({ data: { quoteId: quote.id, code: "01.00.00", itemType: "TITULO", description: "Instalaciones eléctricas", level: 0, sortOrder: 1 } });
    const price = async (resourceCode: string) => (await prisma.resource.findUniqueOrThrow({ where: { code: resourceCode } })).unitPrice;
    await prisma.wbsItem.create({
      data: {
        quoteId: quote.id, parentId: t1.id, code: "01.01.00", itemType: "PARTIDA", description: "Tendido de cable NYY 3×10 mm² en bandeja",
        unitId: unit.m, quantity: dec(250), level: 1, sortOrder: 1,
        apu: {
          create: {
            dailyOutput: dec(100),
            details: {
              create: [
                { resourceId: res["MO-0001"]!, category: "MANO_DE_OBRA", quantityMode: "CUADRILLA", crew: dec(1), unitPrice: await price("MO-0001"), sortOrder: 0 },
                { resourceId: res["MO-0003"]!, category: "MANO_DE_OBRA", quantityMode: "CUADRILLA", crew: dec(2), unitPrice: await price("MO-0003"), sortOrder: 1 },
                { resourceId: res["EQ-0001"]!, category: "EQUIPO_HERRAMIENTA", quantityMode: "PORCENTAJE", percent: dec(0.03), percentBase: "MANO_DE_OBRA", unitPrice: dec(0), sortOrder: 2 },
                { resourceId: res["MT-0001"]!, category: "MATERIAL", quantityMode: "CANTIDAD_FIJA", quantity: dec(1), wastePct: dec(0.05), unitPrice: await price("MT-0001"), sortOrder: 3 },
                { resourceId: res["SC-0001"]!, category: "SUBCONTRATO", quantityMode: "CANTIDAD_FIJA", quantity: dec(0.01), unitPrice: await price("SC-0001"), sortOrder: 4 },
              ],
            },
          },
        },
      },
    });
    await prisma.wbsItem.create({
      data: {
        quoteId: quote.id, parentId: t1.id, code: "01.02.00", itemType: "PARTIDA", description: "Montaje de tablero de distribución 400 A",
        unitId: unit.und, quantity: dec(2), level: 1, sortOrder: 2,
        apu: {
          create: {
            dailyOutput: dec(1),
            details: {
              create: [
                { resourceId: res["MO-0001"]!, category: "MANO_DE_OBRA", quantityMode: "CUADRILLA", crew: dec(2), unitPrice: await price("MO-0001"), sortOrder: 0 },
                { resourceId: res["EQ-0003"]!, category: "EQUIPO_HERRAMIENTA", quantityMode: "CUADRILLA", crew: dec(0.25), unitPrice: await price("EQ-0003"), sortOrder: 1 },
                { resourceId: res["MT-0002"]!, category: "MATERIAL", quantityMode: "CANTIDAD_FIJA", quantity: dec(1), unitPrice: await price("MT-0002"), sortOrder: 2 },
              ],
            },
          },
        },
      },
    });
    console.log(`Cotización demo ${code} Rev A creada. Abra el editor y presione Guardar para poblar los totales.`);
  }
  await demoQuote("SAT-26-PE-0001", "Instalación de tablero general y alimentadores", { contactId: contact.id, terms: DEMO_TERMS });
  await demoQuote("SAT-26-PE-0002", "Ampliación de alimentadores y tablero de distribución", { contactId: contact.id, terms: DEMO_TERMS });
  // --- Operaciones de campo y RR. HH. (cargos, personal demo, supervisor en una OT) ---
  const lima = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const field = await seedFieldData(prisma, lima);
  console.log(`Cargos: +${field.jobTitles} · personal demo: +${field.employees}${field.assignedWorkOrder ? ` · supervisor demo en ${field.assignedWorkOrder}` : ""}`);
  console.log("Seed completado.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
