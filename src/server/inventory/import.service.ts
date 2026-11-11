import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { BusinessError, toFailure } from "@/server/quotes/budget.service";
import { loadTiers, nextResourceCode, type Db } from "@/server/masters/resources.data";
import { loadPricingContext } from "@/server/masters/pricing-context";
import { nextNumber } from "@/server/sequence";
import { d, roundTo, toNum } from "@/lib/engine/decimal";
import { priceResource } from "@/lib/masters/pricing";
import { outstanding } from "@/lib/inventory/valuation";
import { parseInventoryWorkbook } from "@/lib/inventory/import-parse";
import {
  analyzeRows,
  confirmImportSchema,
  planImport,
  rowLabel,
  type ImportLine,
  type ImportPreview,
  type ImportSummary,
  type PlanContext,
  type StockSnapshot,
} from "@/lib/inventory/import-plan";
import { equipmentKey, materialKey } from "@/lib/inventory/import-rules";
import { postMovement } from "./stock.service";

/**
 * Importación del inventario institucional (Excel «INVENTARIO GENERAL
 * OUTSOURCING») a un almacén:
 *   1. Vista previa: lee el archivo y arma el plan, sin escribir nada.
 *   2. Confirmación: con las filas revisadas (categoría por fila) vuelve a
 *      validar y a planificar con datos frescos, y en UNA transacción crea los
 *      recursos que faltan, registra saldos iniciales / ajustes en el kardex,
 *      fichas de equipo, ubicaciones y la traza del lote (INV-AA-NNNN).
 */

type Failure = { ok: false; error: string };

/** Tamaño máximo del Excel (el institucional pesa ~14 MB por las fotos). */
export const MAX_IMPORT_BYTES = 30 * 1024 * 1024;

const dec = (n: number) => new Prisma.Decimal(n.toString());
const r4 = (n: number) => toNum(roundTo(d(n), 4));
const num = (v: Prisma.Decimal | null | undefined) => (v == null ? 0 : v.toNumber());

// -----------------------------------------------------------------------------
//  Datos del ERP para el plan
// -----------------------------------------------------------------------------

/**
 * Recursos del maestro que coinciden con algún ítem del archivo (por material
 * y por equipo, para que el usuario pueda cambiar la categoría) y su stock. Con
 * `lockWarehouseId` bloquea (FOR UPDATE) las filas de stock de ese almacén.
 */
async function loadPlanContext(db: Db, lines: readonly ImportLine[], opts: { warehouseId?: string; lock?: boolean } = {}): Promise<PlanContext> {
  const matKeys = new Set(lines.filter((l) => l.description).map((l) => l.materialKey));
  const eqKeys = new Set(lines.filter((l) => l.description).map((l) => l.equipmentKey));

  const [units, materialRows, equipmentRows] = await Promise.all([
    db.unitOfMeasure.findMany({ select: { code: true } }),
    db.resource.findMany({
      where: { category: "MATERIAL" },
      select: { id: true, code: true, name: true, isActive: true, baseCost: true, unit: { select: { code: true } }, material: { select: { brand: true, model: true } } },
    }),
    db.resource.findMany({
      where: { category: "EQUIPO_HERRAMIENTA", equipment: { isNot: null } },
      select: {
        id: true, code: true, name: true, isActive: true,
        equipment: { select: { brand: true, model: true, serialNumber: true, location: true, units: true } },
      },
    }),
  ]);

  const materials = materialRows
    .filter((m) => matKeys.has(materialKey(m.name, m.material?.brand, m.material?.model)))
    .map((m) => ({
      id: m.id, code: m.code, name: m.name, unit: m.unit.code, baseCost: num(m.baseCost), isActive: m.isActive,
      brand: m.material?.brand ?? null, model: m.material?.model ?? null,
    }));
  const equipment = equipmentRows
    .filter((e) => eqKeys.has(equipmentKey(e.name, e.equipment!.brand, e.equipment!.model, e.equipment!.serialNumber)))
    .map((e) => ({
      id: e.id, code: e.code, name: e.name, isActive: e.isActive,
      brand: e.equipment!.brand, model: e.equipment!.model, serial: e.equipment!.serialNumber, location: e.equipment!.location, units: e.equipment!.units,
    }));

  const ids = materials.map((m) => m.id);
  const stock: StockSnapshot[] = [];
  if (ids.length) {
    if (opts.lock && opts.warehouseId) {
      // El conteo se compara contra un saldo que nadie puede mover hasta el fin de la transacción
      await db.$queryRaw`SELECT 1 FROM inventory_balances WHERE "warehouseId" = ${opts.warehouseId} AND "resourceId" IN (${Prisma.join(ids)}) FOR UPDATE`;
    }
    const wh = opts.warehouseId ? { warehouseId: opts.warehouseId } : {};
    const [items, moves, reservations] = await Promise.all([
      db.stockItem.findMany({ where: { resourceId: { in: ids }, ...wh }, select: { warehouseId: true, resourceId: true, quantity: true, avgCost: true } }),
      db.inventoryMovement.groupBy({ by: ["warehouseId", "resourceId"], where: { resourceId: { in: ids }, ...wh }, _count: { _all: true } }),
      db.reservation.findMany({ where: { status: "ACTIVA", resourceId: { in: ids }, ...wh }, select: { warehouseId: true, resourceId: true, quantity: true, issuedQty: true } }),
    ]);
    const byKey = new Map<string, StockSnapshot>();
    const at = (warehouseId: string, resourceId: string) => {
      const k = `${warehouseId}|${resourceId}`;
      let s = byKey.get(k);
      if (!s) byKey.set(k, (s = { warehouseId, resourceId, quantity: 0, avgCost: 0, reserved: 0, movements: 0 }));
      return s;
    };
    for (const i of items) Object.assign(at(i.warehouseId, i.resourceId), { quantity: num(i.quantity), avgCost: num(i.avgCost) });
    for (const m of moves) at(m.warehouseId, m.resourceId).movements = m._count._all;
    for (const r of reservations) at(r.warehouseId, r.resourceId).reserved += outstanding(r.quantity.toString(), r.issuedQty.toString());
    stock.push(...byKey.values());
  }
  return { units: units.map((u) => u.code), materials, equipment, stock };
}

// -----------------------------------------------------------------------------
//  Vista previa
// -----------------------------------------------------------------------------

export async function previewInventoryImport(fileName: string, data: Buffer): Promise<ImportPreview> {
  if (data.byteLength === 0) throw new BusinessError("El archivo está vacío.");
  if (data.byteLength > MAX_IMPORT_BYTES) throw new BusinessError("El archivo pasa de 30 MB.");
  const sha256 = createHash("sha256").update(data).digest("hex");

  let parsed;
  try {
    parsed = await parseInventoryWorkbook(data);
  } catch {
    throw new BusinessError("No se pudo leer el archivo. Verifique que sea un Excel .xlsx (si es .xls, ábralo y guárdelo como .xlsx).");
  }
  if (!parsed.sheets.some((s) => s.headerRow != null)) {
    throw new BusinessError("Ninguna hoja visible tiene la fila de encabezados con UBICACIÓN y DESCRIPCIÓN. ¿Es el formato de inventario institucional?");
  }
  if (parsed.rows.length === 0) throw new BusinessError("El archivo no tiene filas de inventario debajo de los encabezados.");

  const lines = analyzeRows(parsed.rows);
  const [context, warehouses, previous] = await Promise.all([
    loadPlanContext(prisma, lines),
    prisma.warehouse.findMany({ where: { isActive: true }, orderBy: [{ type: "asc" }, { code: "asc" }], select: { id: true, code: true, name: true, type: true } }),
    prisma.inventoryImport.findMany({
      where: { sha256 },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { number: true, createdAt: true, warehouseId: true, createdBy: { select: { name: true } } },
    }),
  ]);
  const whCode = new Map((await prisma.warehouse.findMany({ where: { id: { in: previous.map((p) => p.warehouseId) } }, select: { id: true, code: true } })).map((w) => [w.id, w.code]));

  return {
    fileName,
    sha256,
    size: data.byteLength,
    sheets: parsed.sheets,
    hiddenSheets: parsed.hiddenSheets,
    rows: parsed.rows,
    context,
    warehouses,
    previous: previous.map((p) => ({ number: p.number, createdAt: p.createdAt.toISOString(), warehouse: whCode.get(p.warehouseId) ?? "—", user: p.createdBy.name })),
  };
}

// -----------------------------------------------------------------------------
//  Confirmación
// -----------------------------------------------------------------------------

export interface ImportResultSummary extends ImportSummary {
  created: { materials: number; equipment: number };
  updatedEquipment: number;
  movementsByType: Record<string, number>;
  /** Valor ingresado al kardex (S/) */
  value: number;
  skipped: number;
}

const NOTE_INITIAL = "Saldo inicial — importación de inventario";
const NOTE_COUNT = "Conteo físico — importación de inventario";
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/**
 * Registra la importación revisada. Todo o nada: una sola transacción con el
 * correlativo INV (que además serializa importaciones simultáneas).
 * `canAdjust`: el usuario puede ajustar stock existente (Almacén › Modificar).
 */
export async function confirmInventoryImport(
  user: CurrentUser,
  raw: unknown,
  opts: { canAdjust: boolean },
): Promise<{ ok: true; number: string; warehouseId: string; summary: ImportResultSummary } | Failure> {
  const input = confirmImportSchema.parse(raw);
  const lines = analyzeRows(input.rows);
  try {
    return await prisma.$transaction(
      async (tx) => {
        const warehouse = await tx.warehouse.findUnique({ where: { id: input.warehouseId }, select: { id: true, code: true, isActive: true } });
        if (!warehouse) throw new BusinessError("El almacén elegido ya no existe.");
        if (!warehouse.isActive) throw new BusinessError(`El almacén ${warehouse.code} está inactivo.`);

        // El correlativo bloquea su fila hasta el fin: dos importaciones no se cruzan
        const number = await nextNumber(tx, "INV");
        const ctx = await loadPlanContext(tx, lines, { warehouseId: warehouse.id, lock: true });
        const { lines: plan, summary } = planImport(lines, warehouse.id, ctx);

        if (summary.errors > 0) {
          const first = plan.filter((l) => l.category !== "OMITIR" && l.errors.length).slice(0, 3);
          const detail = first.map((l) => `${rowLabel(l.refs[0]!)}: ${l.errors[0]}`).join(" ");
          throw new BusinessError(`Hay ${summary.errors} ítem(s) con error; corríjalos en el archivo o márquelos Omitir. ${detail}`);
        }
        if (summary.materials + summary.equipment === 0) throw new BusinessError("Todas las filas están marcadas Omitir: no hay nada que importar.");
        // Los ajustes de conteo sobre stock existente piden el mismo permiso que en Movimientos
        const adjustments = plan.filter((l) => l.category === "MATERIAL" && l.movement && l.movement.type !== "SALDO_INICIAL").length;
        if (adjustments > 0 && !opts.canAdjust) {
          throw new BusinessError(`El conteo implica ${adjustments} ajuste(s) sobre stock ya registrado en ${warehouse.code}: requiere permiso para ajustar inventario.`);
        }
        if (input.expected && (input.expected.newItems !== summary.newItems || input.expected.movements !== summary.movements)) {
          throw new BusinessError(
            `El inventario cambió desde la vista previa (ahora: ${summary.newItems} ítem(s) nuevos y ${summary.movements} movimiento(s)). ` +
              "Otro usuario registró recursos o movimientos: vuelva a previsualizar el archivo.",
          );
        }

        // Unidades que faltan (kit, lt, g, rll, jgo…)
        for (const u of summary.unitsToCreate) await tx.unitOfMeasure.upsert({ where: { code: u.code }, create: { code: u.code, name: u.name }, update: {} });
        const unitId = new Map((await tx.unitOfMeasure.findMany({ select: { id: true, code: true } })).map((u) => [u.code, u.id] as const));
        const unitOf = (code: string) => {
          const id = unitId.get(code);
          if (!id) throw new BusinessError(`La unidad «${code}» no existe.`);
          return id;
        };

        const [tiers, pricing] = await Promise.all([loadTiers(tx, "MATERIAL"), loadPricingContext(tx)]);
        const created = { materials: 0, equipment: 0 };
        const movementsByType: Record<string, number> = {};
        let updatedEquipment = 0;
        let value = 0;

        for (const line of plan) {
          if (line.category === "OMITIR" || line.status === "SUMADO") continue;
          const name = line.description!;

          if (line.category === "EQUIPO") {
            if (line.match) {
              if (line.equipmentUpdate) {
                await tx.equipment.update({ where: { resourceId: line.match.id }, data: { location: line.equipmentUpdate.location, units: line.equipmentUpdate.units } });
                updatedEquipment++;
              }
              continue;
            }
            const code = await nextResourceCode(tx, "EQUIPO_HERRAMIENTA");
            await tx.resource.create({
              data: {
                code, name, category: "EQUIPO_HERRAMIENTA", unitId: unitOf(line.unitCode), baseCost: dec(0), unitPrice: dec(0),
                equipment: {
                  create: {
                    ownership: "PROPIO",
                    rateMode: "DIRECTA",
                    status: "OPERATIVO",
                    brand: line.brand,
                    model: line.model,
                    serialNumber: line.serial,
                    location: line.location,
                    units: line.equipmentUnits ?? 1,
                    notes: line.notes,
                    // Costo del archivo = valor de adquisición; la tarifa horaria se define en Maestros
                    acquisitionValue: dec(line.unitCost ?? 0),
                    cacheHourlyRate: dec(0),
                  },
                },
              },
            });
            created.equipment++;
            continue;
          }

          // MATERIAL (dueño del grupo: su movimiento ya incluye las líneas sumadas)
          let resourceId = line.match?.id ?? null;
          if (!resourceId) {
            const code = await nextResourceCode(tx, "MATERIAL");
            const listCost = line.unitCost ?? 0;
            const price = priceResource({ category: "MATERIAL", listCost, marginOverride: null }, tiers, pricing.context);
            const r = await tx.resource.create({
              data: {
                code, name, category: "MATERIAL", unitId: unitOf(line.unitCode), baseCost: dec(price.baseCost), unitPrice: dec(price.unitPrice),
                material: { create: { brand: line.brand, model: line.model } },
              },
              select: { id: true, baseCost: true, unitPrice: true },
            });
            if (listCost > 0) {
              await tx.resourcePriceHistory.create({
                data: { resourceId: r.id, baseCost: r.baseCost, unitPrice: r.unitPrice, source: "MANUAL", reference: `Importación ${number}`, validFrom: new Date() },
              });
            }
            resourceId = r.id;
            created.materials++;
          }

          if (line.movement) {
            const m = line.movement;
            const note = `${m.type === "SALDO_INICIAL" ? NOTE_INITIAL : NOTE_COUNT}${line.notes ? ` · ${line.notes}` : ""}`;
            const res = await postMovement(tx, user.id, {
              warehouseId: warehouse.id,
              resourceId,
              type: m.type,
              quantity: m.quantity,
              unitCost: m.type === "AJUSTE_NEGATIVO" ? null : m.unitCost,
              documentRef: number,
              notes: clip(note, 500),
            });
            movementsByType[m.type] = (movementsByType[m.type] ?? 0) + 1;
            value += m.type === "AJUSTE_NEGATIVO" ? -res.totalCost : res.totalCost;
          }
          if (line.location) {
            const key = { warehouseId_resourceId: { warehouseId: warehouse.id, resourceId } };
            await tx.stockItem.upsert({ where: key, create: { warehouseId: warehouse.id, resourceId, location: line.location }, update: { location: line.location } });
          }
        }

        const result: ImportResultSummary = { ...summary, created, updatedEquipment, movementsByType, value: r4(value), skipped: summary.omitted };
        const imp = await tx.inventoryImport.create({
          data: {
            number,
            warehouseId: warehouse.id,
            fileName: clip(input.fileName, 255),
            sha256: input.sha256,
            summary: result as unknown as Prisma.InputJsonValue,
            createdById: user.id,
          },
        });
        await tx.auditLog.create({
          data: {
            userId: user.id,
            action: "CREATE",
            entity: "InventoryImport",
            entityId: imp.id,
            after: { number, warehouse: warehouse.code, fileName: imp.fileName, sha256: input.sha256, summary: result as unknown as Prisma.InputJsonValue },
          },
        });
        return { ok: true as const, number, warehouseId: warehouse.id, summary: result };
      },
      // 200 filas ≈ 2 000 consultas: margen amplio
      { timeout: 180_000, maxWait: 20_000 },
    );
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { ok: false, error: "Otro usuario registró recursos o una importación al mismo tiempo. Vuelva a previsualizar y confirme de nuevo." };
    }
    return toFailure(e);
  }
}

// -----------------------------------------------------------------------------
//  Historial
// -----------------------------------------------------------------------------

export interface ImportHistoryRow {
  id: string;
  number: string;
  createdAt: string;
  warehouseId: string;
  warehouse: string;
  fileName: string;
  user: string | null;
  created: number;
  movements: number;
  rows: number;
}

/** Últimas importaciones (para la página /almacen/importar). */
export async function listRecentImports(limit = 10): Promise<ImportHistoryRow[]> {
  const rows = await prisma.inventoryImport.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true, number: true, createdAt: true, warehouseId: true, fileName: true, summary: true, createdBy: { select: { name: true } } },
  });
  const codes = new Map((await prisma.warehouse.findMany({ where: { id: { in: rows.map((r) => r.warehouseId) } }, select: { id: true, code: true } })).map((w) => [w.id, w.code]));
  return rows.map((r) => {
    const s = (r.summary ?? {}) as Partial<ImportResultSummary>;
    return {
      id: r.id,
      number: r.number,
      createdAt: r.createdAt.toISOString(),
      warehouseId: r.warehouseId,
      warehouse: codes.get(r.warehouseId) ?? "—",
      fileName: r.fileName,
      user: r.createdBy.name,
      created: (s.created?.materials ?? 0) + (s.created?.equipment ?? 0),
      movements: typeof s.movements === "number" ? s.movements : 0,
      rows: typeof s.rows === "number" ? s.rows : 0,
    };
  });
}
