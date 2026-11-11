import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { hashPassword } from "@/server/auth/password";
import { createUserSchema, updateUserSchema, type CreateUserInput, type UpdateUserInput } from "@/lib/validation/users";
import { BusinessError, toFailure } from "@/server/quotes/budget.service";

/**
 * Gestión de usuarios desde la web (solo ADMIN): alta, edición de roles / contraseña,
 * activar / desactivar y eliminar.
 *
 * - Desactivar corta la sesión abierta en la siguiente solicitud (getCurrentUser lee el estado
 *   vigente de la base) sin tocar el historial.
 * - Eliminar borra físicamente al usuario. Si tiene registros a su nombre (cotizaciones, partes,
 *   firmas, movimientos…), solo se permite «forzando»: la autoría pasa al administrador que
 *   elimina, la auditoría conserva las entradas (sin usuario) y queda una entrada con el detalle.
 */

type Tx = Prisma.TransactionClient;
type Failure = { ok: false; error: string };

/** Nombre legible de las tablas que guardan autoría (las demás se muestran con su nombre). */
const TABLE_LABEL: Record<string, string> = {
  project_quotes: "cotizaciones creadas",
  quote_approvals: "firmas de aprobación de cotizaciones",
  generated_documents: "documentos generados (FCC)",
  purchase_requisitions: "solicitudes de pedido (SolPed)",
  purchase_orders: "órdenes de compra",
  inventory_movements: "movimientos de almacén (kardex)",
  stock_reservations: "reservas de stock",
  daily_work_logs: "partes diarios",
  daily_log_photos: "fotos de partes diarios",
  schedule_baselines: "líneas base de cronograma",
  crew_assignments: "asignaciones de cuadrilla",
  attendance_records: "registros de tareo",
  library_documents: "documentos de la biblioteca",
  safety_files: "legajos SSOMA",
  work_permits: "permisos PETAR",
  safety_analyses: "análisis ATS",
  safety_talks: "charlas de seguridad",
  tool_inspections: "inspecciones de herramientas",
  ppe_deliveries: "entregas de EPP",
  procedure_acks: "cargos de PETS",
  inventory_imports: "importaciones de inventario",
  employee_imports: "cargas masivas de personal",
  quote_tdr_documents: "TDR subidos",
  field_visits: "visitas técnicas",
  field_visit_photos: "fotos de visitas técnicas",
};

export interface UserDependency {
  table: string;
  column: string;
  label: string;
  count: number;
}

/** Columnas con llave foránea a users que IMPIDEN borrar (ON DELETE RESTRICT / NO ACTION). */
async function restrictingColumns(tx: Tx | typeof prisma) {
  return tx.$queryRaw<{ tbl: string; col: string }[]>`
    SELECT rel.relname AS tbl, att.attname AS col
    FROM pg_constraint c
    JOIN pg_class rel ON rel.oid = c.conrelid
    JOIN pg_namespace ns ON ns.oid = rel.relnamespace AND ns.nspname = current_schema()
    JOIN pg_attribute att ON att.attrelid = c.conrelid AND att.attnum = ANY (c.conkey)
    WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass AND c.confdeltype IN ('r', 'a')
    ORDER BY 1, 2`;
}

const ident = (s: string) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(s)) throw new Error(`Identificador inválido: ${s}`);
  return `"${s}"`;
};

/** Registros a nombre del usuario que impiden un borrado simple. */
export async function userDependencies(userId: string, tx: Tx | typeof prisma = prisma): Promise<UserDependency[]> {
  const cols = await restrictingColumns(tx);
  const out: UserDependency[] = [];
  for (const { tbl, col } of cols) {
    const [row] = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM ${ident(tbl)} WHERE ${ident(col)} = $1`, userId);
    const count = Number(row?.n ?? 0);
    if (count > 0) out.push({ table: tbl, column: col, label: TABLE_LABEL[tbl] ?? tbl.replace(/_/g, " "), count });
  }
  return out;
}

async function rolesByCode(tx: Tx, codes: string[]) {
  const unique = [...new Set(codes)];
  const roles = await tx.role.findMany({ where: { code: { in: unique } }, select: { id: true, code: true } });
  const missing = unique.filter((c) => !roles.some((r) => r.code === c));
  if (missing.length) throw new BusinessError(`Roles inexistentes: ${missing.join(", ")}.`);
  return roles;
}

/** ¿Quedaría el sistema sin un administrador activo si `userId` deja de serlo? */
async function isLastActiveAdmin(tx: Tx, userId: string) {
  const isAdmin = await tx.userRole.count({ where: { userId, role: { code: "ADMIN" }, user: { isActive: true } } });
  if (!isAdmin) return false;
  const others = await tx.user.count({ where: { isActive: true, id: { not: userId }, roles: { some: { role: { code: "ADMIN" } } } } });
  return others === 0;
}

export async function createUser(admin: CurrentUser, raw: CreateUserInput): Promise<{ ok: true; id: string; email: string } | Failure> {
  try {
    const input = createUserSchema.parse(raw);
    return await prisma.$transaction(async (tx) => {
      if (await tx.user.findUnique({ where: { email: input.email }, select: { id: true } })) throw new BusinessError(`Ya existe un usuario con el correo ${input.email}.`);
      const roles = await rolesByCode(tx, input.roles);
      const u = await tx.user.create({
        data: {
          email: input.email,
          name: input.name,
          jobTitle: input.jobTitle || null,
          passwordHash: hashPassword(input.password),
          roles: { create: roles.map((r) => ({ roleId: r.id })) },
        },
        select: { id: true, email: true },
      });
      await tx.auditLog.create({ data: { userId: admin.id, action: "CREATE", entity: "User", entityId: u.id, after: { email: u.email, name: input.name, roles: roles.map((r) => r.code), via: "Administración › Usuarios" } } });
      return { ok: true as const, id: u.id, email: u.email };
    });
  } catch (e) {
    return toFailure(e);
  }
}

export async function updateUser(admin: CurrentUser, raw: UpdateUserInput): Promise<{ ok: true; passwordChanged: boolean } | Failure> {
  try {
    const input = updateUserSchema.parse(raw);
    return await prisma.$transaction(async (tx) => {
      const before = await tx.user.findUnique({ where: { id: input.id }, select: { email: true, name: true, jobTitle: true, roles: { select: { role: { select: { code: true } } } } } });
      if (!before) throw new BusinessError("El usuario ya no existe.");
      const roles = await rolesByCode(tx, input.roles);
      const beforeRoles = before.roles.map((r) => r.role.code).sort();
      if (beforeRoles.includes("ADMIN") && !roles.some((r) => r.code === "ADMIN") && (await isLastActiveAdmin(tx, input.id))) {
        throw new BusinessError("No se puede quitar el rol Administrador al último administrador activo.");
      }
      await tx.userRole.deleteMany({ where: { userId: input.id } });
      await tx.userRole.createMany({ data: roles.map((r) => ({ userId: input.id, roleId: r.id })) });
      await tx.user.update({
        where: { id: input.id },
        data: { name: input.name, jobTitle: input.jobTitle || null, ...(input.password ? { passwordHash: hashPassword(input.password) } : {}) },
      });
      await tx.auditLog.create({
        data: {
          userId: admin.id, action: "UPDATE", entity: "User", entityId: input.id,
          before: { name: before.name, jobTitle: before.jobTitle, roles: beforeRoles },
          after: { name: input.name, jobTitle: input.jobTitle || null, roles: roles.map((r) => r.code).sort(), ...(input.password ? { passwordReset: true } : {}), via: "Administración › Usuarios" },
        },
      });
      return { ok: true as const, passwordChanged: !!input.password };
    });
  } catch (e) {
    return toFailure(e);
  }
}

export async function setUserActive(admin: CurrentUser, userId: string, active: boolean): Promise<{ ok: true; email: string } | Failure> {
  try {
    return await prisma.$transaction(async (tx) => {
      const u = await tx.user.findUnique({ where: { id: userId }, select: { email: true, isActive: true } });
      if (!u) throw new BusinessError("El usuario ya no existe.");
      if (!active && userId === admin.id) throw new BusinessError("No puede desactivar su propio usuario.");
      if (!active && (await isLastActiveAdmin(tx, userId))) throw new BusinessError("No se puede desactivar al último administrador activo.");
      if (u.isActive !== active) {
        await tx.user.update({ where: { id: userId }, data: { isActive: active } });
        await tx.auditLog.create({ data: { userId: admin.id, action: "UPDATE", entity: "User", entityId: userId, before: { isActive: u.isActive }, after: { isActive: active, via: "Administración › Usuarios" } } });
      }
      return { ok: true as const, email: u.email };
    });
  } catch (e) {
    return toFailure(e);
  }
}

/**
 * Elimina al usuario. Sin registros a su nombre: borrado directo. Con registros: solo con
 * `force`, reasignando la autoría al administrador que elimina (los triggers de bloqueo se
 * suspenden solo dentro de esta transacción y se reactivan antes de confirmar).
 */
export async function deleteUser(admin: CurrentUser, userId: string, force: boolean): Promise<{ ok: true; email: string; reassigned: number } | Failure> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '15s'`);
        const u = await tx.user.findUnique({ where: { id: userId }, select: { email: true, name: true, isActive: true, roles: { select: { role: { select: { code: true } } } } } });
        if (!u) throw new BusinessError("El usuario ya no existe.");
        if (userId === admin.id) throw new BusinessError("No puede eliminar su propio usuario.");
        if (await isLastActiveAdmin(tx, userId)) throw new BusinessError("No se puede eliminar al último administrador activo.");
        const deps = await userDependencies(userId, tx);
        const total = deps.reduce((s, d) => s + d.count, 0);
        if (total > 0 && !force) {
          throw new BusinessError(`${u.email} tiene ${total} registro(s) a su nombre (${deps.map((d) => `${d.count} ${d.label}`).join(", ")}). Desactívelo, o elimínelo forzando la reasignación de autorías.`);
        }
        const reassigned: Record<string, number> = {};
        for (const table of [...new Set(deps.map((d) => d.table))]) {
          await tx.$executeRawUnsafe(`ALTER TABLE ${ident(table)} DISABLE TRIGGER USER`);
          for (const d of deps.filter((x) => x.table === table)) {
            reassigned[`${d.table}.${d.column}`] = await tx.$executeRawUnsafe(`UPDATE ${ident(d.table)} SET ${ident(d.column)} = $1 WHERE ${ident(d.column)} = $2`, admin.id, userId);
          }
          await tx.$executeRawUnsafe(`ALTER TABLE ${ident(table)} ENABLE TRIGGER USER`);
        }
        // Firmas SSOMA (sin llave foránea): se conserva el nombre del firmante
        await tx.$executeRaw`UPDATE safety_signatures SET "userId" = NULL WHERE "userId" = ${userId}`;
        await tx.user.delete({ where: { id: userId } }); // roles, sesiones y notificaciones en cascada; auditoría y fichas quedan sin usuario
        await tx.auditLog.create({
          data: {
            userId: admin.id, action: "DELETE", entity: "User", entityId: userId,
            before: { email: u.email, name: u.name, isActive: u.isActive, roles: u.roles.map((r) => r.role.code) },
            after: { forced: total > 0, reassignedTo: admin.id, reassigned, via: "Administración › Usuarios" } as Prisma.InputJsonValue,
          },
        });
        return { ok: true as const, email: u.email, reassigned: total };
      },
      { timeout: 60_000, maxWait: 15_000 },
    );
  } catch (e) {
    return toFailure(e);
  }
}
