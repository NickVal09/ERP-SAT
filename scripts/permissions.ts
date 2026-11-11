/**
 * Aplica la matriz de permisos de prisma/seed-rbac.ts (ROLES) a los roles del
 * sistema: cada rol queda exactamente con lo que dice la matriz. No toca
 * usuarios, contraseñas, precios ni datos.
 *
 *   D:\Sat\Sat\tools\npm.cmd run db:permisos
 */
import { PrismaClient } from "@prisma/client";
import { ROLES, seedRbac } from "../prisma/seed-rbac";

const prisma = new PrismaClient();

seedRbac(prisma, "reset")
  .then(() => console.log(`Permisos aplicados a ${Object.keys(ROLES).length} roles: ${Object.keys(ROLES).join(", ")}. Los usuarios deben volver a iniciar sesión.`))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
