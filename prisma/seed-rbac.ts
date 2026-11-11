/**
 * Roles, permisos y usuarios del ERP (compartido por prisma/seed.ts y por la
 * carga incremental scripts/seed-field.ts).
 */
import type { PermissionAction, PrismaClient } from "@prisma/client";
import { randomBytes, scryptSync } from "node:crypto";

export const ACTIONS: PermissionAction[] = ["VIEW", "CREATE", "UPDATE", "DELETE", "APPROVE", "EXPORT"];
export const RESOURCES = ["quote", "apu", "resource", "requisition", "purchase_order", "inventory", "work_order", "daily_log", "report", "user", "settings", "billing", "hr", "library", "ssoma"];
const ALL = "VIEW,CREATE,UPDATE,DELETE,APPROVE,EXPORT";

/** Matriz rol → recurso → acciones */
export const ROLES: Record<string, { name: string; grants: Record<string, string> }> = {
  ADMIN: { name: "Administrador", grants: Object.fromEntries(RESOURCES.map((r) => [r, ALL])) },
  GERENTE_TECNICO: {
    name: "Gerente Técnico",
    grants: {
      quote: ALL,
      apu: ALL,
      resource: "VIEW,UPDATE",
      requisition: "VIEW,APPROVE",
      purchase_order: "VIEW",
      work_order: "VIEW,APPROVE",
      daily_log: "VIEW,APPROVE",
      report: "VIEW,EXPORT",
      billing: "VIEW",
      hr: "VIEW,CREATE,UPDATE,EXPORT",
      library: ALL,
      ssoma: "VIEW,APPROVE,EXPORT",
    },
  },
  COMERCIAL: { name: "Comercial / Ventas", grants: { quote: "VIEW,CREATE,UPDATE,APPROVE,EXPORT", apu: "VIEW,CREATE,UPDATE", resource: "VIEW", report: "VIEW", library: "VIEW" } },
  LOGISTICA: {
    name: "Logística / Compras",
    grants: { quote: "VIEW", apu: "VIEW", resource: "VIEW,CREATE,UPDATE", requisition: ALL, purchase_order: "VIEW,CREATE,UPDATE,EXPORT", inventory: ALL, report: "VIEW", library: "VIEW", ssoma: "VIEW,CREATE" },
  },
  RESIDENTE: {
    name: "Ingeniero Residente / Mantenimiento",
    grants: {
      quote: "VIEW",
      apu: "VIEW",
      requisition: "VIEW,CREATE",
      inventory: "VIEW,CREATE",
      work_order: "VIEW,UPDATE",
      daily_log: "VIEW,CREATE,UPDATE,APPROVE",
      hr: "VIEW,CREATE,UPDATE,EXPORT",
      library: "VIEW,CREATE",
      ssoma: "VIEW,CREATE,UPDATE,APPROVE,EXPORT",
    },
  },
  SUPERVISOR: {
    name: "Supervisor de Campo",
    grants: { work_order: "VIEW", daily_log: "VIEW,CREATE,UPDATE", library: "VIEW", ssoma: "VIEW,CREATE" },
  },
  SSOMA: { name: "SSOMA", grants: { work_order: "VIEW", daily_log: "VIEW,UPDATE", hr: "VIEW,UPDATE", library: "VIEW,CREATE,UPDATE", inventory: "VIEW", ssoma: ALL } },
  /** Recursos Humanos: solo el módulo RR. HH. (personal, importador de planillas, cargos, tareo,
   *  cuadrillas, SCTR / EMO) y la Biblioteca en consulta. Barra lateral: Dashboard, RR. HH., Biblioteca y Ayuda. */
  RRHH: { name: "Recursos Humanos", grants: { hr: ALL, library: "VIEW" } },
  FINANZAS: {
    name: "Finanzas",
    grants: { quote: "VIEW,APPROVE,EXPORT", apu: "VIEW", purchase_order: "VIEW,APPROVE", work_order: "VIEW", report: "VIEW,EXPORT", billing: "VIEW,UPDATE", hr: "VIEW,EXPORT", library: "VIEW" },
  },
};

/** Usuarios demo: uno por etapa de firma, más almacén, residente y supervisor de campo. */
export const DEMO_USERS: [email: string, name: string, role: string, jobTitle: string][] = [
  ["comercial@sat.local", "Usuario Comercial (demo)", "COMERCIAL", "Ejecutivo comercial"],
  ["gerencia@sat.local", "Gerente Técnico (demo)", "GERENTE_TECNICO", "Gerente técnico"],
  ["finanzas@sat.local", "Usuario Finanzas (demo)", "FINANZAS", "Analista de finanzas"],
  ["almacen@sat.local", "Usuario Logística y Almacén (demo)", "LOGISTICA", "Jefe de almacén"],
  ["residente@sat.local", "Ingeniero Residente (demo)", "RESIDENTE", "Ingeniero residente"],
  ["supervisor@sat.local", "Supervisor de Campo (demo)", "SUPERVISOR", "Supervisor de campo"],
  ["rrhh@sat.local", "Usuario Recursos Humanos (demo)", "RRHH", "Analista de recursos humanos"],
];

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString("hex")}`;
}

/**
 * Crea permisos y roles del sistema.
 *   mode "reset": cada rol queda exactamente con su matriz (instalación nueva).
 *   mode "add":   solo agrega lo que falta; no quita permisos ya otorgados (actualización).
 */
export async function seedRbac(prisma: PrismaClient, mode: "reset" | "add" = "reset") {
  for (const resource of RESOURCES) {
    for (const action of ACTIONS) {
      await prisma.permission.upsert({ where: { resource_action: { resource, action } }, create: { resource, action }, update: {} });
    }
  }
  const perms = await prisma.permission.findMany();
  let added = 0;
  for (const [code, def] of Object.entries(ROLES)) {
    const role = await prisma.role.upsert({ where: { code }, create: { code, name: def.name, isSystem: true }, update: { name: def.name } });
    const wanted = perms.filter((p) => def.grants[p.resource]?.split(",").includes(p.action));
    if (mode === "reset") await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    const res = await prisma.rolePermission.createMany({ data: wanted.map((p) => ({ roleId: role.id, permissionId: p.id })), skipDuplicates: true });
    added += res.count;
  }
  return { added };
}

/** Usuarios demo (no cambia la contraseña de los que ya existen). Devuelve los creados. */
export async function seedDemoUsers(prisma: PrismaClient, demoPassword: string) {
  if (demoPassword.length < 12) throw new Error("SEED_DEMO_PASSWORD debe tener al menos 12 caracteres");
  const created: string[] = [];
  for (const [email, name, roleCode, jobTitle] of DEMO_USERS) {
    const existing = await prisma.user.findUnique({ where: { email } });
    const u = existing ?? (await prisma.user.create({ data: { email, name, jobTitle, passwordHash: hashPassword(demoPassword) } }));
    if (!existing) created.push(email);
    const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
    await prisma.userRole.upsert({ where: { userId_roleId: { userId: u.id, roleId: role.id } }, create: { userId: u.id, roleId: role.id }, update: {} });
  }
  return created;
}
