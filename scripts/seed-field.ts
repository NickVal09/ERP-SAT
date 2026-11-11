/**
 * Carga incremental para una instalación existente (no toca precios, cotizaciones
 * ni datos ya cargados):
 *   - agrega los permisos nuevos (hr, library) y el rol SUPERVISOR, sin quitar nada;
 *   - crea los usuarios demo que falten (supervisor@sat.local) con SEED_DEMO_PASSWORD;
 *   - crea cargos, personal demo y asigna el supervisor demo a una OT abierta.
 *
 *   node --env-file=.env --import tsx scripts/seed-field.ts
 *
 * Nunca imprime contraseñas.
 */
import { PrismaClient } from "@prisma/client";
import { seedDemoUsers, seedRbac } from "../prisma/seed-rbac";
import { seedFieldData } from "../prisma/seed-field";

const prisma = new PrismaClient();

async function main() {
  const rbac = await seedRbac(prisma, "add");
  console.log(`Permisos agregados a roles: ${rbac.added}`);
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  if (demoPassword) {
    const created = await seedDemoUsers(prisma, demoPassword);
    console.log(created.length ? `Usuarios demo creados: ${created.join(", ")} (contraseña: la de SEED_DEMO_PASSWORD)` : "Usuarios demo: ya existían todos.");
  } else console.log("SEED_DEMO_PASSWORD no definido: no se crean usuarios demo.");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const field = await seedFieldData(prisma, today);
  console.log(`Cargos creados: ${field.jobTitles} · personal demo creado: ${field.employees}`);
  console.log(field.assignedWorkOrder ? `Supervisor demo asignado a ${field.assignedWorkOrder}${field.crew ? ` con ${field.crew} trabajador(es) habilitados` : ""}.` : "No hay OT abierta para asignar al supervisor demo.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
