import "server-only";
import { Prisma } from "@prisma/client";
import type { CurrentUser } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import type { PreparedPhoto } from "@/server/operations/evidence";
import { BusinessError, toFailure } from "@/server/quotes/budget.service";
import { todayInLima } from "@/lib/quotes/new-quote";
import { periodOf } from "@/lib/ssoma/catalog";
import { equipmentDispatchSchema } from "@/lib/validation/ssoma";
import { equipmentFieldSchema, type EquipmentFieldInput, type EquipmentPhotoKind } from "@/lib/inventory/equipment";
import { removeEquipmentPhotos, writeEquipmentPhoto } from "./equipment-photos";

/**
 * Guarda la ficha de almacén de un equipo (estado, serie, horómetro, marca,
 * modelo) y sus fotos. Los archivos nuevos se escriben antes de la transacción;
 * si la transacción falla se borran. Los reemplazados se borran al final.
 */
export async function saveEquipmentField(user: CurrentUser, raw: EquipmentFieldInput, uploads: Partial<Record<EquipmentPhotoKind, PreparedPhoto>>) {
  const input = equipmentFieldSchema.parse(raw);
  const current = await prisma.equipment.findFirst({
    where: { resourceId: input.resourceId, resource: { category: "EQUIPO_HERRAMIENTA" } },
    select: {
      id: true, status: true, serialNumber: true, hourMeter: true, brand: true, model: true,
      imageKey: true, imageUrl: true, plateImageKey: true, plateImageUrl: true,
      resource: { select: { code: true } },
    },
  });
  if (!current) throw new BusinessError("El equipo no existe o no tiene ficha de equipo.");
  if (input.status === "EN_OBRA" && current.status !== "EN_OBRA") {
    throw new BusinessError("Para enviar el equipo a obra use «Despachar a OT» (exige la inspección pre-uso APTA del mes).");
  }

  const written: string[] = [];
  const photo: Partial<Record<EquipmentPhotoKind, { key: string | null; url: string | null }>> = {};
  try {
    for (const kind of ["principal", "placa"] as const) {
      const file = uploads[kind];
      if (file) {
        const saved = await writeEquipmentPhoto(current.resource.code, input.resourceId, kind, file);
        written.push(saved.key);
        photo[kind] = saved;
      } else if (input.removePhotos.includes(kind)) {
        photo[kind] = { key: null, url: null };
      }
    }

    const data: Prisma.EquipmentUpdateInput = {
      status: input.status,
      ...(input.status !== "EN_OBRA" ? { currentWorkOrder: { disconnect: true } } : {}),
      serialNumber: input.serialNumber,
      brand: input.brand,
      model: input.model,
      hourMeter: input.hourMeter == null ? null : new Prisma.Decimal(input.hourMeter.toString()),
      ...(photo.principal ? { imageKey: photo.principal.key, imageUrl: photo.principal.url } : {}),
      ...(photo.placa ? { plateImageKey: photo.placa.key, plateImageUrl: photo.placa.url } : {}),
    };
    await prisma.$transaction(async (tx) => {
      await tx.equipment.update({ where: { id: current.id }, data });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: "UPDATE",
          entity: "Equipment",
          entityId: input.resourceId,
          before: {
            status: current.status, serialNumber: current.serialNumber, hourMeter: current.hourMeter?.toString() ?? null,
            brand: current.brand, model: current.model, imageUrl: current.imageUrl, plateImageUrl: current.plateImageUrl,
          },
          after: {
            status: input.status, serialNumber: input.serialNumber, hourMeter: input.hourMeter, brand: input.brand, model: input.model,
            imageUrl: photo.principal ? photo.principal.url : current.imageUrl,
            plateImageUrl: photo.placa ? photo.placa.url : current.plateImageUrl,
          },
        },
      });
    });
  } catch (e) {
    // Las fotos escritas que no quedaron registradas se borran (salvo que sean las mismas de antes)
    await removeEquipmentPhotos(written.filter((k) => k !== current.imageKey && k !== current.plateImageKey));
    throw e;
  }

  // Archivos reemplazados o quitados
  const stale = [
    photo.principal && photo.principal.key !== current.imageKey ? current.imageKey : null,
    photo.placa && photo.placa.key !== current.plateImageKey ? current.plateImageKey : null,
  ];
  await removeEquipmentPhotos(stale);
  return { code: current.resource.code };
}

type Tx = Prisma.TransactionClient;

/** Última inspección pre-uso del mes en curso (la vigente para la cinta de color). */
export async function currentInspection(db: Tx | typeof prisma, resourceId: string, today = todayInLima()) {
  return db.toolInspection.findFirst({
    where: { resourceId, period: periodOf(today) },
    orderBy: [{ inspectedOn: "desc" }, { createdAt: "desc" }],
    select: { result: true, color: true, inspectedOn: true },
  });
}

/**
 * Despacho de un equipo a una OT (EN_OBRA) o su retorno al almacén (OPERATIVO).
 * Almacén bloquea el despacho si el equipo no tiene la inspección pre-uso APTA del
 * mes (cinta de color vigente), si está en mantenimiento o dado de baja.
 */
export async function dispatchEquipment(user: CurrentUser, raw: unknown): Promise<{ ok: true; status: string; workOrder: string | null } | { ok: false; error: string }> {
  try {
    const input = equipmentDispatchSchema.parse(raw);
    return await prisma.$transaction(async (tx) => {
      const eq = await tx.equipment.findFirst({
        where: { resourceId: input.resourceId, resource: { category: "EQUIPO_HERRAMIENTA", unit: { code: { not: "%MO" } } } },
        select: { id: true, status: true, currentWorkOrder: { select: { number: true } }, resource: { select: { code: true, name: true } } },
      });
      if (!eq) throw new BusinessError("El equipo no existe, no tiene ficha o es una línea de «% de la mano de obra» (no se despacha).");
      const label = `${eq.resource.code} ${eq.resource.name}`;
      if (input.workOrderId) {
        if (eq.status === "BAJA") throw new BusinessError(`${label} está dado de baja.`);
        if (eq.status === "EN_MANTENIMIENTO") throw new BusinessError(`${label} está en mantenimiento: no se despacha hasta repararlo y aprobar su inspección.`);
        const insp = await currentInspection(tx, input.resourceId);
        if (!insp) throw new BusinessError(`${label} no tiene la inspección pre-uso de este mes: inspecciónelo en SSOMA › Inspecciones pre-uso (cinta de color del mes) antes de despacharlo.`);
        if (insp.result !== "APTO") throw new BusinessError(`${label} resultó NO APTO en su última inspección: no se despacha.`);
        const wo = await tx.workOrder.findUnique({ where: { id: input.workOrderId }, select: { id: true, number: true, status: true } });
        if (!wo) throw new BusinessError("Orden de trabajo inexistente.");
        if (!["PLANIFICADA", "LIBERADA", "EN_EJECUCION"].includes(wo.status)) throw new BusinessError(`La ${wo.number} está ${wo.status.toLowerCase()}: no recibe equipos.`);
        await tx.equipment.update({ where: { id: eq.id }, data: { status: "EN_OBRA", currentWorkOrderId: wo.id } });
        await tx.auditLog.create({
          data: { userId: user.id, action: "STATUS_CHANGE", entity: "Equipment", entityId: input.resourceId, before: { status: eq.status, workOrder: eq.currentWorkOrder?.number ?? null }, after: { status: "EN_OBRA", workOrder: wo.number, inspection: insp.color } },
        });
        return { ok: true as const, status: "EN_OBRA", workOrder: wo.number };
      }
      if (eq.status !== "EN_OBRA") throw new BusinessError(`${label} no está en obra.`);
      await tx.equipment.update({ where: { id: eq.id }, data: { status: "OPERATIVO", currentWorkOrderId: null } });
      await tx.auditLog.create({
        data: { userId: user.id, action: "STATUS_CHANGE", entity: "Equipment", entityId: input.resourceId, before: { status: eq.status, workOrder: eq.currentWorkOrder?.number ?? null }, after: { status: "OPERATIVO", workOrder: null } },
      });
      return { ok: true as const, status: "OPERATIVO", workOrder: null };
    });
  } catch (e) {
    return toFailure(e);
  }
}
