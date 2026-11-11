/**
 * Gestión de usuarios por consola (administración).
 *
 *   npm run users -- list
 *   npm run users -- create <correo> "<Nombre>" <ROL[,ROL2]>
 *   npm run users -- roles <correo> <ROL[,ROL2]>
 *   npm run users -- reset-password <correo>
 *   npm run users -- disable <correo> | enable <correo>
 *
 * Al crear o restablecer, muestra UNA vez una contraseña temporal aleatoria.
 * Formato de contraseña igual al de src/auth.ts: scrypt$<salt>$<hash>.
 */
import { randomBytes, scryptSync } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString("hex")}`;
}

/** 16 caracteres sin ambigüedades (sin 0/O, 1/l/I). */
function tempPassword() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  return [...randomBytes(16)].map((b) => alphabet[b % alphabet.length]).join("");
}

function fail(message: string): never {
  console.error(`[users] ${message}`);
  process.exit(1);
}

async function rolesByCode(list: string) {
  const codes = [...new Set(list.split(",").map((c) => c.trim().toUpperCase()).filter(Boolean))];
  if (codes.length === 0) fail("Indique al menos un rol.");
  const roles = await prisma.role.findMany({ where: { code: { in: codes } } });
  const missing = codes.filter((c) => !roles.some((r) => r.code === c));
  if (missing.length) {
    const all = await prisma.role.findMany({ select: { code: true }, orderBy: { code: "asc" } });
    fail(`Roles inexistentes: ${missing.join(", ")}. Disponibles: ${all.map((r) => r.code).join(", ")}.`);
  }
  return roles;
}

async function findUser(email?: string) {
  if (!email) fail("Indique el correo del usuario.");
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user) fail(`No existe el usuario ${email}.`);
  return user;
}

async function audit(action: string, entityId: string, after: object) {
  await prisma.auditLog.create({ data: { action, entity: "User", entityId, after: { ...after, via: "scripts/users.ts" } } });
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case "list": {
      const users = await prisma.user.findMany({ orderBy: { email: "asc" }, include: { roles: { include: { role: true } } } });
      console.table(users.map((u) => ({ correo: u.email, nombre: u.name, activo: u.isActive ? "sí" : "no", roles: u.roles.map((r) => r.role.code).join(", ") })));
      break;
    }
    case "create": {
      const [email, name, roleList] = args;
      if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail("Correo inválido.");
      if (!name?.trim()) fail('Indique el nombre entre comillas: "Juan Pérez".');
      const roles = await rolesByCode(roleList ?? "");
      if (await prisma.user.findUnique({ where: { email: email.toLowerCase() } })) fail(`Ya existe ${email}.`);
      const password = tempPassword();
      const user = await prisma.user.create({
        data: { email: email.toLowerCase(), name: name.trim(), passwordHash: hashPassword(password), roles: { create: roles.map((r) => ({ roleId: r.id })) } },
      });
      await audit("CREATE", user.id, { email: user.email, roles: roles.map((r) => r.code) });
      console.log(`[users] Usuario creado: ${user.email} (${roles.map((r) => r.code).join(", ")}).`);
      console.log(`[users] Contraseña temporal (se muestra una sola vez): ${password}`);
      break;
    }
    case "roles": {
      const user = await findUser(args[0]);
      const roles = await rolesByCode(args[1] ?? "");
      await prisma.$transaction([
        prisma.userRole.deleteMany({ where: { userId: user.id } }),
        prisma.userRole.createMany({ data: roles.map((r) => ({ userId: user.id, roleId: r.id })) }),
      ]);
      await audit("UPDATE", user.id, { roles: roles.map((r) => r.code) });
      console.log(`[users] Roles de ${user.email}: ${roles.map((r) => r.code).join(", ")}. Aplican desde su próximo inicio de sesión.`);
      break;
    }
    case "reset-password": {
      const user = await findUser(args[0]);
      const password = tempPassword();
      await prisma.user.update({ where: { id: user.id }, data: { passwordHash: hashPassword(password) } });
      await audit("UPDATE", user.id, { passwordReset: true });
      console.log(`[users] Contraseña temporal de ${user.email} (se muestra una sola vez): ${password}`);
      break;
    }
    case "disable":
    case "enable": {
      const user = await findUser(args[0]);
      if (command === "disable") {
        const admins = await prisma.user.count({ where: { isActive: true, id: { not: user.id }, roles: { some: { role: { code: "ADMIN" } } } } });
        const isAdmin = await prisma.userRole.count({ where: { userId: user.id, role: { code: "ADMIN" } } });
        if (isAdmin && admins === 0) fail("No se puede desactivar al último administrador activo.");
      }
      await prisma.user.update({ where: { id: user.id }, data: { isActive: command === "enable" } });
      await audit("UPDATE", user.id, { isActive: command === "enable" });
      console.log(`[users] ${user.email} ${command === "enable" ? "activado" : "desactivado"}.`);
      break;
    }
    default:
      fail('Uso: list | create <correo> "<Nombre>" <ROL[,ROL2]> | roles <correo> <ROLES> | reset-password <correo> | disable <correo> | enable <correo>');
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
