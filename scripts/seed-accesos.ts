/**
 * Carga SOLO roles, permisos y usuarios demo en una instalación con datos reales.
 * A diferencia de `npm run db:seed`, no crea clientes, proveedores, personal ni
 * cotizaciones demo (no deshace la limpieza de datos de prueba).
 *
 *   - agrega los roles y permisos nuevos de prisma/seed-rbac.ts (p. ej. RRHH) sin quitar nada;
 *   - crea los usuarios demo que falten (p. ej. rrhh@sat.local), activos, con la contraseña de
 *     SEED_DEMO_PASSWORD del archivo .env. No cambia la contraseña ni el estado de los que ya existen.
 *
 *   D:\Sat\Sat\tools\npm.cmd run db:seed-accesos
 *
 * Nunca imprime contraseñas.
 */
import { PrismaClient } from "@prisma/client";
import { DEMO_USERS, ROLES, seedDemoUsers, seedRbac } from "../prisma/seed-rbac";

const prisma = new PrismaClient();

async function main() {
  const rbac = await seedRbac(prisma, "add");
  console.log(`Roles: ${Object.keys(ROLES).join(", ")} · permisos agregados: ${rbac.added}`);
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  if (!demoPassword) {
    console.log("SEED_DEMO_PASSWORD no está definido en .env: no se crean usuarios demo.");
    return;
  }
  const created = await seedDemoUsers(prisma, demoPassword);
  console.log(created.length ? `Usuarios demo creados (contraseña: la de SEED_DEMO_PASSWORD): ${created.join(", ")}` : "Usuarios demo: ya existían todos.");
  const inactive = await prisma.user.findMany({ where: { email: { in: DEMO_USERS.map(([e]) => e) }, isActive: false }, select: { email: true } });
  if (inactive.length) console.log(`Siguen desactivados (no se reactivan solos): ${inactive.map((u) => u.email).join(", ")}`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message.replace(/postgres(ql)?:\/\/\S+/g, "<url>") : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
