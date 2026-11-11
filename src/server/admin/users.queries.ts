import "server-only";
import { prisma } from "@/server/db";

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  jobTitle: string | null;
  isActive: boolean;
  roles: string[];
  createdAt: string;
  lastLoginAt: string | null;
  employee: string | null;
}

export interface RoleOption {
  code: string;
  name: string;
  /** Recursos con al menos un permiso (para describir el alcance del rol) */
  resources: string[];
}

/** Usuarios con sus roles y su último inicio de sesión (de la auditoría). */
export async function loadUsersAdmin(): Promise<{ users: AdminUserRow[]; roles: RoleOption[] }> {
  const [users, logins, roles] = await Promise.all([
    prisma.user.findMany({
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
      select: {
        id: true, name: true, email: true, jobTitle: true, isActive: true, createdAt: true,
        roles: { select: { role: { select: { code: true } } } },
        employee: { select: { firstName: true, lastName: true } },
      },
    }),
    prisma.auditLog.groupBy({ by: ["userId"], where: { action: "LOGIN", entity: "User" }, _max: { createdAt: true } }),
    prisma.role.findMany({ orderBy: { name: "asc" }, select: { code: true, name: true, permissions: { select: { permission: { select: { resource: true } } } } } }),
  ]);
  const lastLogin = new Map(logins.map((l) => [l.userId, l._max.createdAt]));
  return {
    users: users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      jobTitle: u.jobTitle,
      isActive: u.isActive,
      roles: u.roles.map((r) => r.role.code).sort(),
      createdAt: u.createdAt.toISOString(),
      lastLoginAt: lastLogin.get(u.id)?.toISOString() ?? null,
      employee: u.employee ? `${u.employee.firstName} ${u.employee.lastName}`.trim() : null,
    })),
    roles: roles.map((r) => ({ code: r.code, name: r.name, resources: [...new Set(r.permissions.map((p) => p.permission.resource))].sort() })),
  };
}
