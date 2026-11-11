"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import type { AssignmentInput, AttendanceInput, EmployeeInput, JobTitleInput, TrainingInput } from "@/lib/validation/hr";
import { actionError } from "@/server/action-error";
import { requirePermission } from "@/server/auth/rbac";
import { addTraining, assignEmployees, deleteAttendance, deleteTraining, recordAttendance, releaseAssignment, saveEmployee, saveJobTitle } from "@/server/hr/hr.service";

const id = z.string().min(1).max(64);

function refresh() {
  revalidatePath("/rrhh", "layout");
  revalidatePath("/operaciones", "layout");
}

export async function saveEmployeeAction(input: EmployeeInput): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("hr", input.id ? "UPDATE" : "CREATE");
    const res = await saveEmployee(user, input);
    if (!res.ok) return res;
    refresh();
    return { ok: true, id: res.id, message: input.id ? "Ficha del colaborador actualizada." : "Colaborador registrado." };
  } catch (e) {
    return actionError(e);
  }
}

export async function addTrainingAction(input: TrainingInput): Promise<ActionResult> {
  try {
    const user = await requirePermission("hr", "UPDATE");
    const res = await addTraining(user, input);
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: "Capacitación registrada." };
  } catch (e) {
    return actionError(e);
  }
}

export async function deleteTrainingAction(trainingId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("hr", "UPDATE");
    const res = await deleteTraining(user, id.parse(trainingId));
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: "Capacitación eliminada." };
  } catch (e) {
    return actionError(e);
  }
}

export async function assignEmployeesAction(input: AssignmentInput): Promise<ActionResult> {
  try {
    const user = await requirePermission("hr", "UPDATE");
    const res = await assignEmployees(user, input);
    if (!res.ok) return res;
    refresh();
    const warn = res.warnings.length ? ` Atención: ${res.warnings.join(" · ")}` : "";
    return { ok: true, message: `${res.created} colaborador(es) asignado(s) a la OT.${warn}` };
  } catch (e) {
    return actionError(e);
  }
}

export async function releaseAssignmentAction(assignmentId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("hr", "UPDATE");
    const res = await releaseAssignment(user, id.parse(assignmentId));
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: "Colaborador liberado de la OT." };
  } catch (e) {
    return actionError(e);
  }
}

export async function recordAttendanceAction(input: AttendanceInput): Promise<ActionResult> {
  try {
    const user = await requirePermission("hr", "UPDATE");
    const res = await recordAttendance(user, input);
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: "Asistencia registrada en el tareo." };
  } catch (e) {
    return actionError(e);
  }
}

export async function deleteAttendanceAction(recordId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("hr", "UPDATE");
    const res = await deleteAttendance(user, id.parse(recordId));
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: "Registro manual eliminado." };
  } catch (e) {
    return actionError(e);
  }
}

export async function saveJobTitleAction(input: JobTitleInput): Promise<ActionResult> {
  try {
    const user = await requirePermission("hr", "UPDATE");
    const res = await saveJobTitle(user, input);
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: "Cargo guardado." };
  } catch (e) {
    return actionError(e);
  }
}
