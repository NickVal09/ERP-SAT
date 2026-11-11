import "server-only";
import { cache } from "react";
import { auth } from "@/auth";
import { prisma } from "@/server/db";

export type PermissionAction = "VIEW" | "CREATE" | "UPDATE" | "DELETE" | "APPROVE" | "EXPORT";

export class ForbiddenError extends Error {
  constructor(message = "No tiene permisos para esta operación") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export interface CurrentUser {
  id: string;
  name?: string | null;
  roles: string[];
  permissions: string[];
}

/**
 * Estado vigente del usuario, leído de la base una vez por solicitud. La sesión es un JWT de
 * 8 h que solo se valida al iniciar sesión: sin esta consulta, desactivar a alguien o cambiar
 * sus roles (Administración › Usuarios o npm run users) no afectaría la sesión que ya tiene
 * abierta. Devuelve null si el usuario fue desactivado o eliminado.
 */
const loadLiveUser = cache(async (id: string) => {
  const u = await prisma.user.findUnique({
    where: { id },
    select: {
      isActive: true,
      name: true,
      roles: { select: { role: { select: { code: true, permissions: { select: { permission: { select: { resource: true, action: true } } } } } } } },
    },
  });
  if (!u?.isActive) return null;
  return {
    name: u.name,
    roles: u.roles.map((r) => r.role.code),
    permissions: [...new Set(u.roles.flatMap((r) => r.role.permissions.map((p) => `${p.permission.resource}:${p.permission.action}`)))],
  };
});

/** Usuario de la sesión con sus roles y permisos vigentes, o null si no hay sesión o si fue desactivado o eliminado. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return null;
  const live = await loadLiveUser(id);
  if (!live) return null;
  return { id, name: live.name, roles: live.roles, permissions: live.permissions };
}

export function hasPermission(user: CurrentUser, resource: string, action: PermissionAction): boolean {
  return user.roles.includes("ADMIN") || user.permissions.includes(`${resource}:${action}`);
}

/** Úsese al inicio de cada Server Action / Route Handler. */
export async function requirePermission(resource: string, action: PermissionAction): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new ForbiddenError("Sesión expirada. Inicie sesión nuevamente.");
  if (!hasPermission(user, resource, action)) throw new ForbiddenError();
  return user;
}

export async function requireRole(role: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user || !(user.roles.includes(role) || user.roles.includes("ADMIN"))) throw new ForbiddenError();
  return user;
}
