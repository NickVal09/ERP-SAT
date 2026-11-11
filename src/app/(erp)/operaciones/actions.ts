"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { dailyLogReviewSchema, dailyLogSchema, invoiceSchema } from "@/lib/validation/operations";
import { actionError } from "@/server/action-error";
import { requirePermission } from "@/server/auth/rbac";
import { deleteDailyLog, reviewDailyLog, saveDailyLog } from "@/server/operations/daily-log.service";
import { preparePhoto, type PreparedPhoto } from "@/server/operations/evidence";
import { initScheduleForExisting, rebaseline, replanSchedule } from "@/server/operations/schedule.service";
import { assignWorkOrderTeam, changeWorkOrderStatus, generateWorkOrder, registerInvoice } from "@/server/operations/work-order.service";
import { BusinessError } from "@/server/quotes/budget.service";

const id = z.string().min(1).max(64);

/** Lo que cambia con una OT: su panel, la lista, el tablero, el stock (reservas) y la cotización. */
function refresh() {
  revalidatePath("/operaciones", "layout");
  revalidatePath("/dashboard");
  revalidatePath("/almacen", "layout");
  revalidatePath("/cotizaciones", "layout");
}

export async function generateWorkOrderAction(quoteId: string): Promise<ActionResult<{ workOrderId: string }>> {
  try {
    const user = await requirePermission("work_order", "CREATE");
    const res = await generateWorkOrder(id.parse(quoteId), user);
    if (!res.ok) return res;
    refresh();
    revalidatePath("/logistica", "layout");
    if (!res.created) return { ok: true, workOrderId: res.id, message: `La cotización ya tenía la orden de trabajo ${res.number}.` };
    const extra = [
      res.reservations > 0 ? `${res.reservations} reserva(s) de stock` : "sin stock que reservar",
      res.requisition ? `SolPed ${res.requisition} con los materiales faltantes` : null,
    ]
      .filter(Boolean)
      .join(" y ");
    return { ok: true, workOrderId: res.id, message: `Se generó la orden de trabajo ${res.number} (${res.tasks} partidas), ${extra}.` };
  } catch (e) {
    return actionError(e);
  }
}

const statusSchema = z.object({
  workOrderId: id,
  action: z.enum(["INICIAR", "CONCLUIR", "CERRAR"]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida").nullable().optional(),
});

const STATUS_MESSAGE = {
  INICIAR: "Orden de trabajo en ejecución.",
  CONCLUIR: "Orden de trabajo concluida.",
  CERRAR: "Orden de trabajo cerrada.",
} as const;

export async function workOrderStatusAction(input: z.input<typeof statusSchema>): Promise<ActionResult> {
  try {
    const { workOrderId, action, date } = statusSchema.parse(input);
    // Iniciar y concluir: el residente; cerrar (libera reservas y cierra la cotización): aprobación
    const user = await requirePermission("work_order", action === "CERRAR" ? "APPROVE" : "UPDATE");
    const res = await changeWorkOrderStatus(user, workOrderId, action, { date });
    if (!res.ok) return res;
    refresh();
    const released = action === "CERRAR" && res.released ? ` Se liberaron ${res.released} reserva(s) de stock.` : "";
    return { ok: true, message: STATUS_MESSAGE[action] + released };
  } catch (e) {
    return actionError(e);
  }
}

export async function registerInvoiceAction(input: z.input<typeof invoiceSchema>): Promise<ActionResult> {
  try {
    const user = await requirePermission("billing", "UPDATE");
    const data = invoiceSchema.parse(input);
    const res = await registerInvoice(user, data);
    if (!res.ok) return res;
    refresh();
    const ref = data.invoiceRef.trim().toUpperCase();
    const parts = [
      res.firstInvoice ? `Factura ${ref} registrada: la OT y su cotización quedaron «Facturadas».` : `Factura corregida: ${ref}.`,
      res.released ? `Se liberaron ${res.released} reserva(s) de stock.` : null,
      res.pendingLogs ? `Quedan ${res.pendingLogs} parte(s) enviados por revisar.` : null,
    ];
    return { ok: true, message: parts.filter(Boolean).join(" ") };
  } catch (e) {
    return actionError(e);
  }
}

// -----------------------------------------------------------------------------
//  Parte diario (Informe Diario de Obra)
// -----------------------------------------------------------------------------

/**
 * Guarda o envía un parte. El FormData lleva `payload` (JSON del parte) y un
 * archivo por cada foto nueva, con la clave indicada en `photos[i].upload`.
 */
export async function saveDailyLogAction(form: FormData): Promise<ActionResult<{ id: string; status: string }>> {
  try {
    const raw = form.get("payload");
    if (typeof raw !== "string") return { ok: false, error: "Solicitud inválida." };
    const data = dailyLogSchema.parse(JSON.parse(raw));
    const user = await requirePermission("daily_log", data.id ? "UPDATE" : "CREATE");
    const uploads = new Map<string, PreparedPhoto>();
    for (const [i, p] of data.photos.entries()) {
      if (p.id || !p.upload) continue;
      const file = form.get(p.upload);
      if (!(file instanceof File)) return { ok: false, error: `Falta el archivo de la foto ${i + 1}.` };
      uploads.set(p.upload, preparePhoto(Buffer.from(await file.arrayBuffer()), `Foto ${i + 1}`));
    }
    const res = await saveDailyLog(user, data, uploads);
    if (!res.ok) return res;
    refresh();
    const what = res.number ? `Parte ${res.number}` : "Parte diario";
    const message =
      res.status === "ENVIADO"
        ? `${what} enviado para aprobación.`
        : res.previousStatus === "ENVIADO"
          ? `${what} guardado como borrador: volvió a «Borrador» y debe enviarse otra vez para su aprobación.`
          : `${what} guardado como borrador.`;
    return { ok: true, id: res.id, status: res.status, message };
  } catch (e) {
    if (e instanceof BusinessError) return { ok: false, error: e.message };
    return actionError(e);
  }
}

export async function reviewDailyLogAction(input: z.input<typeof dailyLogReviewSchema>): Promise<ActionResult> {
  try {
    const user = await requirePermission("daily_log", "APPROVE");
    const data = dailyLogReviewSchema.parse(input);
    const res = await reviewDailyLog(user, data);
    if (!res.ok) return res;
    refresh();
    revalidatePath("/rrhh", "layout");
    if (res.status === "OBSERVADO") return { ok: true, message: "Parte observado: el supervisor debe corregirlo y reenviarlo." };
    const extra = [res.materials ? `consumo de ${res.materials} material(es) despachado(s)` : null, res.attendance ? `${res.attendance} asistencia(s) en el tareo` : null].filter(Boolean);
    return { ok: true, message: `Parte aprobado: cuenta en el avance y la Curva S${extra.length ? `; ${extra.join(" y ")}` : ""}.` };
  } catch (e) {
    return actionError(e);
  }
}

export async function deleteDailyLogAction(dailyLogId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("daily_log", "UPDATE");
    const res = await deleteDailyLog(user, id.parse(dailyLogId));
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: "Parte diario eliminado." };
  } catch (e) {
    return actionError(e);
  }
}

// -----------------------------------------------------------------------------
//  Equipo de la OT y cronograma
// -----------------------------------------------------------------------------

const teamSchema = z.object({ workOrderId: id, residentId: id.nullable(), supervisorId: id.nullable() });

export async function assignTeamAction(input: z.input<typeof teamSchema>): Promise<ActionResult> {
  try {
    const user = await requirePermission("work_order", "UPDATE");
    const res = await assignWorkOrderTeam(user, teamSchema.parse(input));
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: "Residente y supervisor actualizados." };
  } catch (e) {
    return actionError(e);
  }
}

const replanSchema = z.object({
  workOrderId: id,
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida"),
  tasks: z
    .array(
      z.object({
        taskId: id,
        crews: z.number().int().min(1).max(50),
        durationDays: z.number().int().min(1).max(2000),
        predecessorIds: z.array(id).max(50),
        lagDays: z.number().int().min(-365).max(365),
        type: z.enum(["FS", "SS"]),
      }),
    )
    .max(2000),
});

export async function replanScheduleAction(input: z.input<typeof replanSchema>): Promise<ActionResult<{ end: string }>> {
  try {
    const user = await requirePermission("work_order", "UPDATE");
    const res = await replanSchedule(user, replanSchema.parse(input));
    if (!res.ok) return res;
    refresh();
    return { ok: true, end: res.end, message: `Cronograma reprogramado: ${res.workingDays} días hábiles, del ${res.start} al ${res.end}. La línea base no cambia.` };
  } catch (e) {
    return actionError(e);
  }
}

export async function rebaselineAction(input: { workOrderId: string; reason: string }): Promise<ActionResult> {
  try {
    const user = await requirePermission("work_order", "APPROVE");
    const res = await rebaseline(user, id.parse(input.workOrderId), z.string().max(500).parse(input.reason));
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: `Línea base v${res.version} fijada con la programación vigente.` };
  } catch (e) {
    return actionError(e);
  }
}

export async function initScheduleAction(workOrderId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("work_order", "UPDATE");
    const res = await initScheduleForExisting(user, id.parse(workOrderId));
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: "Cronograma generado desde el APU y línea base contractual fijada." };
  } catch (e) {
    return actionError(e);
  }
}
