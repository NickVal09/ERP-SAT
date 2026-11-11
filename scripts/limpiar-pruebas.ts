/**
 * Limpieza de los datos de prueba del ERP SAT: deja la base lista para cargar datos reales.
 *
 *   npm run tsx scripts/limpiar-pruebas.ts             → SIMULACIÓN: ejecuta todo en una transacción y la
 *                                                         deshace; muestra qué se borraría (no cambia nada)
 *   npm run tsx scripts/limpiar-pruebas.ts confirmar   → borra de verdad (una sola transacción)
 *
 * ¡Borra TODAS las cotizaciones y OT, no solo las de prueba! Úselo solo antes de cargar datos
 * reales y con un respaldo previo (npm run backup, con la aplicación detenida).
 *
 * BORRA
 *   - Cotizaciones con todas sus revisiones: partidas (WBS), APU, gastos generales, márgenes,
 *     firmas de aprobación y documentos generados (FCC).
 *   - Órdenes de trabajo: cronograma, dependencias, líneas base, curva S, cuadrillas, reservas y
 *     todo el SSOMA de obra (legajo, IPERC, PETAR, ATS, charlas).
 *   - Partes diarios con fotos, avance, mano de obra, equipos, materiales y tareo.
 *   - Compras: SolPed, cuadros comparativos, OC y recepciones (notas de ingreso).
 *   - Kardex de prueba: todo movimiento que no pertenece a una importación de inventario, y los
 *     saldos que quedan sin movimientos.
 *   - SSOMA sin OT (inspecciones de herramientas, entregas de EPP, cargos de PETS, firmas).
 *   - Maestros de demostración: «Cliente Demo S.A.C.», proveedores «(demo)» y el personal demo
 *     (DNI 99000xxx) con sus capacitaciones.
 *   - Notificaciones y la auditoría de todo lo anterior (se agrega una entrada con el resumen).
 *   - Correlativos (OT, SolPed, OC, NI, VS, PD, PETAR, FCC…): la siguiente numeración empieza en
 *     0001. El código de cotización se calcula de las existentes: la siguiente será SAT-AA-PE-0001.
 *   - Archivos de prueba en disco: fotos de partes (storage/evidencias) y PDF de FCC
 *     (storage/documents/fcc).
 *
 * CONSERVA
 *   Usuarios, roles y permisos; catálogo (recursos, materiales, equipos, tarifas, subcontratos,
 *   historial de precios); unidades; almacenes; inventario importado (movimientos de las
 *   importaciones y sus saldos/ubicaciones); clientes y proveedores reales; cargos; calendario y
 *   feriados; configuración y logo; biblioteca técnica (storage/documents/biblioteca), fotos de
 *   equipos y manuales.
 *
 * No imprime credenciales ni la cadena de conexión.
 */
import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";

const app = process.cwd();
if (!existsSync(path.join(app, "prisma", "schema.prisma"))) {
  console.error("Ejecute el script desde la carpeta ERP-SAT (npm run tsx scripts/limpiar-pruebas.ts).");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  try {
    process.loadEnvFile(path.join(app, ".env"));
  } catch {
    /* sin .env: falla abajo con un mensaje claro */
  }
}
if (!process.env.DATABASE_URL) {
  console.error("Falta DATABASE_URL (archivo .env de ERP-SAT).");
  process.exit(1);
}

const args = process.argv.slice(2).map((a) => a.replace(/^-+/, "").toLowerCase());
const CONFIRM = args.includes("confirmar");

const DEMO_CLIENTS = ["Cliente Demo S.A.C."];
const DEMO_SUPPLIER_SUFFIX = "(demo)";
const DEMO_EMPLOYEE_DNI_PREFIX = "99000";

/** Triggers de bloqueo / inmutabilidad que impiden borrar (se reactivan en la misma transacción). */
const GUARD_TRIGGERS: [table: string, trigger: string][] = [
  ["project_quotes", "trg_project_quotes_lock"],
  ["wbs_items", "trg_wbs_items_lock"],
  ["apu_headers", "trg_apu_headers_lock"],
  ["apu_details", "trg_apu_details_lock"],
  ["overhead_items", "trg_overhead_items_lock"],
  ["quote_markups", "trg_quote_markups_lock"],
  ["inventory_movements", "trg_inventory_movements_immutable"],
];

/** Entidades de auditoría cuyos registros se borran por completo. */
const AUDIT_WIPED_ENTITIES = [
  "ProjectQuote",
  "ProjectQuote.budget",
  "WbsItemProcedure",
  "GeneratedDocument",
  "WorkOrder",
  "WorkOrderSchedule",
  "ScheduleBaseline",
  "Assignment",
  "DailyWorkLog",
  "AttendanceRecord",
  "Tareo",
  "PurchaseRequisition",
  "PurchaseOrder",
  "PurchaseOrderReceipt",
  "InventoryMovement",
  "Reservation",
  "SafetyFile",
  "IpercRow",
  "WorkPermit",
  "SafetyAnalysis",
  "SafetyTalk",
  "ToolInspection",
  "PpeDelivery",
  "ProcedureAck",
];

/** Tablas que NO deben cambiar: si su conteo varía, se deshace todo. */
const KEPT_TABLES = [
  "users",
  "roles",
  "permissions",
  "role_permissions",
  "user_roles",
  "resources",
  "materials",
  "equipment",
  "labor_rates",
  "subcontracts",
  "resource_price_history",
  "units_of_measure",
  "warehouses",
  "inventory_imports",
  "job_titles",
  "work_calendars",
  "holidays",
  "company_settings",
  "margin_tiers",
  "library_documents",
  "apu_templates",
  "apu_template_details",
];

class Simulated extends Error {}

type Tx = Prisma.TransactionClient;
const count = async (tx: Tx, table: string) => Number((await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${table}"`))[0]!.n);

async function clean(tx: Tx) {
  const deleted: Record<string, number> = {};
  const del = async (label: string, sql: string, ...params: unknown[]) => {
    deleted[label] = (deleted[label] ?? 0) + (await tx.$executeRawUnsafe(sql, ...params));
  };

  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '15s'`);
  const keptBefore = Object.fromEntries(await Promise.all(KEPT_TABLES.map(async (t) => [t, await count(tx, t)] as const)));
  const importNumbers = (await tx.inventoryImport.findMany({ select: { number: true } })).map((i) => i.number);
  const importMovementsBefore = await tx.inventoryMovement.count({ where: { documentRef: { in: importNumbers } } });

  // Registros demo que se borran: sus ids sirven para limpiar solo SU auditoría
  const demoClients = await tx.client.findMany({ where: { businessName: { in: DEMO_CLIENTS } }, select: { id: true } });
  const demoSuppliers = await tx.supplier.findMany({ where: { businessName: { endsWith: DEMO_SUPPLIER_SUFFIX } }, select: { id: true } });
  const demoEmployees = await tx.employee.findMany({ where: { dni: { startsWith: DEMO_EMPLOYEE_DNI_PREFIX } }, select: { id: true } });
  const demoTrainings = await tx.employeeTraining.findMany({ where: { employeeId: { in: demoEmployees.map((e) => e.id) } }, select: { id: true } });
  const demoIds = [...demoClients, ...demoSuppliers, ...demoEmployees, ...demoTrainings].map((x) => x.id);
  const counted = {
    cotizaciones: await tx.projectQuote.count(),
    ordenesDeTrabajo: await tx.workOrder.count(),
    partesDiarios: await tx.dailyWorkLog.count(),
    solped: await tx.purchaseRequisition.count(),
    ordenesDeCompra: await tx.purchaseOrder.count(),
  };

  for (const [table, trigger] of GUARD_TRIGGERS) await tx.$executeRawUnsafe(`ALTER TABLE "${table}" DISABLE TRIGGER "${trigger}"`);

  // 1. Firmas SSOMA (polimórficas, sin llave foránea) y partes diarios con todo su detalle
  await del("firmas SSOMA", `DELETE FROM safety_signatures`);
  await del("tareo (asistencia)", `DELETE FROM attendance_records`);
  await del("fotos de partes", `DELETE FROM daily_log_photos`);
  await del("partes diarios", `DELETE FROM daily_work_logs`); // avance, MO, equipos y materiales en cascada

  // 2. SSOMA sin OT
  await del("cargos de PETS", `DELETE FROM procedure_acks`);
  await del("entregas de EPP", `DELETE FROM ppe_deliveries`);
  await del("inspecciones de herramientas", `DELETE FROM tool_inspections`);

  // 3. Kardex de prueba (se conservan los movimientos de las importaciones de inventario) y reservas
  await del("movimientos de almacén de prueba", `DELETE FROM inventory_movements WHERE "documentRef" IS NULL OR NOT ("documentRef" = ANY($1::text[]))`, importNumbers);
  await del(
    "saldos sin movimientos",
    `DELETE FROM inventory_balances b WHERE NOT EXISTS (SELECT 1 FROM inventory_movements m WHERE m."warehouseId" = b."warehouseId" AND m."resourceId" = b."resourceId")`,
  );
  await del("reservas de stock", `DELETE FROM stock_reservations`);

  // 4. Compras (las OC antes que las SolPed: la OC referencia a la SolPed)
  await del("documentos generados (FCC…)", `DELETE FROM generated_documents`);
  await del("líneas de OC", `DELETE FROM purchase_order_lines`);
  await del("órdenes de compra", `DELETE FROM purchase_orders`);
  await del("cuadros comparativos", `DELETE FROM supplier_quote_reviews`); // cotizaciones de proveedor en cascada
  await del("líneas de SolPed", `DELETE FROM purchase_requisition_lines`);
  await del("SolPed", `DELETE FROM purchase_requisitions`);

  // 5. Órdenes de trabajo (cronograma, líneas base, cuadrillas y SSOMA de obra en cascada)
  for (const t of ["s_curve_snapshots", "crew_assignments", "iperc_rows", "work_permits", "safety_analyses", "safety_talks", "safety_files", "schedule_baseline_tasks", "schedule_baselines", "task_dependencies", "work_order_tasks"]) {
    await del(t, `DELETE FROM "${t}"`);
  }
  await del("órdenes de trabajo", `DELETE FROM work_orders`);

  // 6. Cotizaciones (revisiones enlazadas entre sí: primero se sueltan)
  await tx.$executeRawUnsafe(`UPDATE project_quotes SET "previousRevisionId" = NULL WHERE "previousRevisionId" IS NOT NULL`);
  await del("firmas de aprobación", `DELETE FROM quote_approvals`);
  await del("procedimientos por partida", `DELETE FROM wbs_item_procedures`);
  await del("detalle de APU", `DELETE FROM apu_details`);
  await del("APU", `DELETE FROM apu_headers`);
  await del("partidas (WBS)", `DELETE FROM wbs_items`);
  await del("gastos generales", `DELETE FROM overhead_items`);
  await del("márgenes de cotización", `DELETE FROM quote_markups`);
  await del("cotizaciones", `DELETE FROM project_quotes`);
  await del("notificaciones", `DELETE FROM notifications`);

  // 7. Maestros y personal de demostración
  await del("capacitaciones demo", `DELETE FROM employee_trainings WHERE "employeeId" = ANY($1::text[])`, demoEmployees.map((e) => e.id));
  await del("empleados demo", `DELETE FROM employees WHERE id = ANY($1::text[])`, demoEmployees.map((e) => e.id));
  await del("contactos de clientes demo", `DELETE FROM client_contacts WHERE "clientId" = ANY($1::text[])`, demoClients.map((c) => c.id));
  await del("clientes demo", `DELETE FROM clients WHERE id = ANY($1::text[])`, demoClients.map((c) => c.id));
  await del("proveedores demo", `DELETE FROM suppliers WHERE id = ANY($1::text[])`, demoSuppliers.map((s) => s.id));

  // 8. Correlativos: se conserva el de importaciones de inventario (sus documentos siguen en el kardex)
  const keepPrefixes = importNumbers.length ? ["INV"] : [];
  await del("correlativos reiniciados", `DELETE FROM document_sequences WHERE NOT (prefix = ANY($1::text[]))`, keepPrefixes);

  // 9. Auditoría de lo borrado
  await del("auditoría de registros borrados", `DELETE FROM audit_logs WHERE entity = ANY($1::text[]) OR "entityId" = ANY($2::text[])`, AUDIT_WIPED_ENTITIES, demoIds);

  for (const [table, trigger] of GUARD_TRIGGERS) await tx.$executeRawUnsafe(`ALTER TABLE "${table}" ENABLE TRIGGER "${trigger}"`);

  // Verificaciones: si algo no cuadra se lanza un error y la transacción se deshace
  const keptAfter = Object.fromEntries(await Promise.all(KEPT_TABLES.map(async (t) => [t, await count(tx, t)] as const)));
  const changed = KEPT_TABLES.filter((t) => keptBefore[t] !== keptAfter[t]);
  if (changed.length) throw new Error(`Cambió una tabla que debía conservarse: ${changed.map((t) => `${t} ${keptBefore[t]}→${keptAfter[t]}`).join(", ")}`);
  const importMovementsAfter = await tx.inventoryMovement.count();
  if (importMovementsAfter !== importMovementsBefore) throw new Error(`El kardex debía quedar con ${importMovementsBefore} movimientos de importación y quedó con ${importMovementsAfter}.`);
  // Cada saldo conservado debe coincidir con el último movimiento de su kardex
  const mismatched = await tx.$queryRawUnsafe<{ n: bigint }[]>(`
    SELECT count(*) AS n FROM inventory_balances b
    JOIN LATERAL (SELECT "balanceQty" FROM inventory_movements m WHERE m."warehouseId" = b."warehouseId" AND m."resourceId" = b."resourceId" ORDER BY "movedAt" DESC, id DESC LIMIT 1) last ON true
    WHERE last."balanceQty" <> b.quantity`);
  if (Number(mismatched[0]!.n) > 0) throw new Error(`${mismatched[0]!.n} saldos no coinciden con su kardex: revise antes de limpiar.`);
  for (const t of ["project_quotes", "work_orders", "daily_work_logs", "purchase_orders", "purchase_requisitions", "stock_reservations"]) {
    if ((await count(tx, t)) !== 0) throw new Error(`La tabla ${t} no quedó vacía.`);
  }

  await tx.auditLog.create({
    data: {
      action: "DELETE",
      entity: "LimpiezaPruebas",
      entityId: new Date().toISOString().slice(0, 10),
      before: counted,
      after: { borrados: deleted, conservados: { ...keptAfter, movimientosImportacion: importMovementsAfter, saldos: await count(tx, "inventory_balances") } } as Prisma.InputJsonValue,
    },
  });

  return { counted, deleted, keptAfter, importMovementsAfter, balances: await count(tx, "inventory_balances") };
}

/** Borra los archivos (no las carpetas) dentro de `dir`; devuelve cuántos y cuánto pesaban. */
function emptyDir(dir: string, dryRun: boolean) {
  let files = 0;
  let bytes = 0;
  if (!existsSync(dir)) return { files, bytes };
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      const r = emptyDir(p, dryRun);
      files += r.files;
      bytes += r.bytes;
      if (!dryRun) rmSync(p, { recursive: true, force: true });
    } else {
      files++;
      bytes += statSync(p).size;
      if (!dryRun) rmSync(p, { force: true });
    }
  }
  return { files, bytes };
}

async function main() {
  console.log(CONFIRM ? "LIMPIEZA DE DATOS DE PRUEBA — se borrará de verdad." : "SIMULACIÓN (no se cambia nada). Para borrar: npm run tsx scripts/limpiar-pruebas.ts confirmar");
  const prisma = new PrismaClient();
  let result: Awaited<ReturnType<typeof clean>> | null = null;
  try {
    await prisma.$transaction(
      async (tx) => {
        result = await clean(tx);
        if (!CONFIRM) throw new Simulated();
      },
      { timeout: 180_000, maxWait: 15_000 },
    );
  } catch (e) {
    if (!(e instanceof Simulated)) {
      const msg = e instanceof Error ? e.message.replace(/postgres(ql)?:\/\/\S+/g, "<url>") : String(e);
      console.error(`ERROR: ${msg}\nLa transacción se deshizo: la base quedó exactamente como estaba.`);
      process.exitCode = 1;
      return;
    }
  } finally {
    await prisma.$disconnect();
  }
  const r = result!;

  console.log("\nAntes de limpiar:", r.counted);
  console.log(`\n${CONFIRM ? "Borrado" : "Se borraría"} (filas):`);
  for (const [k, v] of Object.entries(r.deleted)) if (v > 0) console.log(`  ${k.padEnd(36)} ${v}`);
  console.log("\nSe conserva:", {
    usuarios: r.keptAfter.users,
    roles: r.keptAfter.roles,
    recursos: r.keptAfter.resources,
    materiales: r.keptAfter.materials,
    equipos: r.keptAfter.equipment,
    almacenes: r.keptAfter.warehouses,
    importaciones: r.keptAfter.inventory_imports,
    movimientosImportados: r.importMovementsAfter,
    saldosDeStock: r.balances,
    bibliotecaSubida: r.keptAfter.library_documents,
  });

  // Archivos de prueba (las mismas carpetas que usa la aplicación)
  const evidence = path.resolve(process.env.EVIDENCE_STORAGE_DIR || path.join(app, "storage", "evidencias"));
  const fcc = path.join(path.resolve(process.env.DOCUMENT_STORAGE_DIR || path.join(app, "storage", "documents")), "fcc");
  for (const [label, dir] of [["fotos de partes", evidence], ["PDF de FCC", fcc]] as const) {
    const f = emptyDir(dir, !CONFIRM);
    console.log(`${CONFIRM ? "Archivos borrados" : "Archivos a borrar"} · ${label}: ${f.files} (${(f.bytes / 1024).toFixed(0)} KB) en ${path.relative(app, dir) || dir}`);
  }
  console.log(CONFIRM ? "\nListo: la base quedó sin cotizaciones ni registros de prueba." : "\nSimulación terminada: no se cambió nada.");
}

main().catch((e) => {
  // Solo llega aquí un fallo fuera de la transacción (p. ej. al borrar archivos)
  console.error("ERROR:", e instanceof Error ? e.message.replace(/postgres(ql)?:\/\/\S+/g, "<url>") : e);
  process.exit(1);
});
