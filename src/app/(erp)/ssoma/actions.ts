"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import type { GateItem } from "@/lib/ssoma/gate";
import { actionError } from "@/server/action-error";
import { ForbiddenError, getCurrentUser, hasPermission, requirePermission } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { dailyLogGate } from "@/server/ssoma/gate.service";
import {
  closePermit,
  createAcknowledgements,
  createAts,
  createInduction,
  createInspection,
  createPermit,
  createPpeDelivery,
  saveColorCode,
  saveTalk,
  signPermit,
} from "@/server/ssoma/records.service";
import { deleteIpercRow, recompileSafetyFile, saveIpercRow, setTaskProcedures } from "@/server/ssoma/safety-file.service";

const id = z.string().min(1).max(64);
const SHIFT_LABEL = { DIA: "día", NOCHE: "noche" } as const;

function refresh(...extra: string[]) {
  revalidatePath("/ssoma", "layout");
  revalidatePath("/dashboard");
  for (const p of extra) revalidatePath(p, "layout");
}

// --- Legajo e IPERC -------------------------------------------------------------

export async function recompileSafetyFileAction(workOrderId: string, resetIperc: boolean): Promise<ActionResult> {
  try {
    const user = await requirePermission("ssoma", "UPDATE");
    const res = await recompileSafetyFile(user, id.parse(workOrderId), resetIperc === true);
    if (!res.ok) return res;
    refresh();
    return {
      ok: true,
      message: `Legajo actualizado: ${res.procedures} PETS / instructivos, ${res.petar.length} tipo(s) de PETAR${res.ipercAdded ? `, ${res.ipercAdded} fila(s) IPERC nuevas` : ""}.`,
    };
  } catch (e) {
    return actionError(e);
  }
}

export async function setTaskProceduresAction(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission("ssoma", "UPDATE");
    const res = await setTaskProcedures(user, input);
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: res.codes.length ? `PETS de la partida: ${res.codes.join(", ")}.` : "La partida quedó sin PETS vinculados." };
  } catch (e) {
    return actionError(e);
  }
}

export async function saveIpercRowAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("ssoma", "UPDATE");
    const res = await saveIpercRow(user, input);
    if (!res.ok) return res;
    refresh();
    return { ok: true, id: res.id, message: "Fila IPERC guardada." };
  } catch (e) {
    return actionError(e);
  }
}

export async function deleteIpercRowAction(rowId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("ssoma", "UPDATE");
    const res = await deleteIpercRow(user, id.parse(rowId));
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: "Fila IPERC eliminada." };
  } catch (e) {
    return actionError(e);
  }
}

// --- PETAR ----------------------------------------------------------------------

export async function createPermitAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("ssoma", "CREATE");
    const res = await createPermit(user, input);
    if (!res.ok) return res;
    refresh();
    return { ok: true, id: res.id, message: `Se emitió el ${res.number}. Falta la firma del supervisor SSOMA y del residente.` };
  } catch (e) {
    return actionError(e);
  }
}

export async function signPermitAction(input: unknown): Promise<ActionResult<{ status: string }>> {
  try {
    const user = await requirePermission("ssoma", "CREATE");
    const res = await signPermit(user, input);
    if (!res.ok) return res;
    refresh("/operaciones");
    return { ok: true, status: res.status, message: res.status === "AUTORIZADO" ? "Firma registrada: el PETAR quedó AUTORIZADO." : "Firma registrada. Falta la otra firma para autorizar." };
  } catch (e) {
    return actionError(e);
  }
}

export async function closePermitAction(input: unknown): Promise<ActionResult<{ status: string }>> {
  try {
    const user = await requirePermission("ssoma", "CREATE");
    const res = await closePermit(user, input);
    if (!res.ok) return res;
    refresh("/operaciones");
    return { ok: true, status: res.status, message: res.status === "CERRADO" ? "PETAR cerrado (trabajo terminado)." : "PETAR anulado." };
  } catch (e) {
    return actionError(e);
  }
}

// --- ATS y charla ---------------------------------------------------------------

export async function createAtsAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("ssoma", "CREATE");
    const res = await createAts(user, input);
    if (!res.ok) return res;
    refresh();
    return { ok: true, id: res.id, message: `Se registró el ${res.number}.` };
  } catch (e) {
    return actionError(e);
  }
}

export async function saveTalkAction(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission("ssoma", "CREATE");
    const res = await saveTalk(user, input);
    if (!res.ok) return res;
    refresh("/operaciones");
    return { ok: true, message: res.updated ? "Charla actualizada (y el parte del día)." : "Charla de 5 minutos registrada." };
  } catch (e) {
    return actionError(e);
  }
}

// --- Inspecciones y código de colores ------------------------------------------

export async function createInspectionAction(input: unknown): Promise<ActionResult<{ result: string }>> {
  try {
    const user = await requirePermission("ssoma", "CREATE");
    const res = await createInspection(user, input);
    if (!res.ok) return res;
    refresh("/almacen");
    return {
      ok: true,
      result: res.result,
      message:
        res.result === "APTO"
          ? `APTO: coloque la cinta ${res.color.toLowerCase()} del mes.`
          : `NO APTO: retire el equipo de servicio${res.withdrawn ? " (quedó en mantenimiento y no se despacha)" : ""}.`,
    };
  } catch (e) {
    return actionError(e);
  }
}

export async function saveColorCodeAction(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission("ssoma", "UPDATE");
    const res = await saveColorCode(user, input);
    if (!res.ok) return res;
    refresh("/almacen");
    return { ok: true, message: "Código de colores guardado." };
  } catch (e) {
    return actionError(e);
  }
}

// --- EPP, inducción y difusión de PETS -----------------------------------------

export async function createPpeAction(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission("ssoma", "CREATE");
    const res = await createPpeDelivery(user, input);
    if (!res.ok) return res;
    refresh("/rrhh");
    return { ok: true, message: "Entrega de EPP registrada con la firma del trabajador." };
  } catch (e) {
    return actionError(e);
  }
}

export async function createInductionAction(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission("ssoma", "CREATE");
    const res = await createInduction(user, input);
    if (!res.ok) return res;
    refresh("/rrhh");
    return { ok: true, message: "Inducción registrada en la ficha del trabajador." };
  } catch (e) {
    return actionError(e);
  }
}

export async function createAcksAction(input: unknown): Promise<ActionResult<{ created: number }>> {
  try {
    const user = await getCurrentUser();
    if (!user) throw new ForbiddenError("Sesión expirada. Inicie sesión nuevamente.");
    const res = await createAcknowledgements(user, input);
    if (!res.ok) return res;
    refresh("/biblioteca");
    const skipped = res.skipped.length ? ` Ya habían firmado: ${res.skipped.join(", ")}.` : "";
    return { ok: true, created: res.created, message: `${res.created} firma(s) de difusión registradas.${skipped}` };
  } catch (e) {
    return actionError(e);
  }
}

// --- Verificación SSOMA del parte diario (en vivo, desde el formulario) ------------

const gateSchema = z.object({
  workOrderId: id,
  logDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  shift: z.enum(["DIA", "NOCHE"]),
  employeeIds: z.array(id).max(300),
  wbsItemIds: z.array(id).max(500),
});

export async function checkDailyLogGateAction(input: unknown): Promise<ActionResult<{ items: GateItem[]; gateOk: boolean; talk: { topic: string; attendeeCount: number } | null }>> {
  try {
    const user = await getCurrentUser();
    if (!user) throw new ForbiddenError("Sesión expirada. Inicie sesión nuevamente.");
    if (!hasPermission(user, "daily_log", "VIEW") && !hasPermission(user, "ssoma", "VIEW")) throw new ForbiddenError();
    const a = gateSchema.parse(input);
    const gate = await dailyLogGate(prisma, a);
    return {
      ok: true,
      items: gate.items,
      gateOk: gate.ok,
      talk: gate.talk,
      message: gate.ok ? `SSOMA conforme para el ${a.logDate} (turno ${SHIFT_LABEL[a.shift]}).` : undefined,
    };
  } catch (e) {
    return actionError(e);
  }
}
