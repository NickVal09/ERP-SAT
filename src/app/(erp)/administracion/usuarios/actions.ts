"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import type { CreateUserInput, UpdateUserInput } from "@/lib/validation/users";
import { actionError } from "@/server/action-error";
import { requireRole } from "@/server/auth/rbac";
import { createUser, deleteUser, setUserActive, updateUser, userDependencies, type UserDependency } from "@/server/admin/users.service";

const id = z.string().min(1).max(64);
const refresh = () => revalidatePath("/administracion/usuarios");

export async function createUserAction(input: CreateUserInput): Promise<ActionResult<{ id: string }>> {
  try {
    const admin = await requireRole("ADMIN");
    const res = await createUser(admin, input);
    if (!res.ok) return res;
    refresh();
    return { ok: true, id: res.id, message: `Usuario ${res.email} creado. Entréguele su contraseña inicial por un canal seguro.` };
  } catch (e) {
    return actionError(e);
  }
}

export async function updateUserAction(input: UpdateUserInput): Promise<ActionResult> {
  try {
    const admin = await requireRole("ADMIN");
    const res = await updateUser(admin, input);
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: `Usuario actualizado${res.passwordChanged ? " con la nueva contraseña" : ""}. Los roles aplican desde su siguiente clic.` };
  } catch (e) {
    return actionError(e);
  }
}

export async function setUserActiveAction(userId: string, active: boolean): Promise<ActionResult> {
  try {
    const admin = await requireRole("ADMIN");
    const res = await setUserActive(admin, id.parse(userId), z.boolean().parse(active));
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: active ? `${res.email} activado: ya puede iniciar sesión.` : `${res.email} desactivado: su sesión abierta se cortó y no podrá volver a ingresar.` };
  } catch (e) {
    return actionError(e);
  }
}

export async function userDependenciesAction(userId: string): Promise<ActionResult<{ dependencies: UserDependency[] }>> {
  try {
    await requireRole("ADMIN");
    return { ok: true, dependencies: await userDependencies(id.parse(userId)) };
  } catch (e) {
    return actionError(e);
  }
}

export async function deleteUserAction(userId: string, force: boolean): Promise<ActionResult> {
  try {
    const admin = await requireRole("ADMIN");
    const res = await deleteUser(admin, id.parse(userId), z.boolean().parse(force));
    if (!res.ok) return res;
    refresh();
    return { ok: true, message: `Usuario ${res.email} eliminado${res.reassigned ? `; ${res.reassigned} registro(s) quedaron a su nombre` : ""}.` };
  } catch (e) {
    return actionError(e);
  }
}
