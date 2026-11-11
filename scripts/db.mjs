/**
 * Motor PostgreSQL local del proyecto, autocontenido en D:\Sat\Sat:
 *   binarios  D:\Sat\Sat\tools\pgsql17\bin
 *   datos     D:\Sat\Sat\db_data   (registro en db_data\postgres.log)
 *   puerto    5432, solo localhost
 *
 *   node scripts/db.mjs start | stop | status
 *
 * `npm run dev` lo arranca solo (predev) si no está en marcha.
 * Se pueden cambiar las rutas con ERP_PG_BIN, ERP_PG_DATA y ERP_PG_PORT (variables
 * de entorno o líneas del .env). Sin ERP_PG_PORT, el puerto es el de DATABASE_URL:
 * para mover PostgreSQL a otro puerto basta cambiarlo en DATABASE_URL y DATABASE_ADMIN_URL.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // D:\Sat\Sat\ERP-SAT
const root = path.resolve(app, ".."); // D:\Sat\Sat
try {
  process.loadEnvFile(path.join(app, ".env")); // no pisa variables ya definidas en el entorno
} catch {
  /* sin .env: valores por defecto */
}
const urlPort = (url) => {
  try {
    return url ? new URL(url).port || null : null;
  } catch {
    return null;
  }
};
const bin = process.env.ERP_PG_BIN ?? path.join(root, "tools", "pgsql17", "bin");
const data = process.env.ERP_PG_DATA ?? path.join(root, "db_data");
const port = process.env.ERP_PG_PORT ?? urlPort(process.env.DATABASE_URL) ?? "5432";
const pgCtl = path.join(bin, process.platform === "win32" ? "pg_ctl.exe" : "pg_ctl");

function fail(message) {
  console.error(`[db] ${message}`);
  process.exit(1);
}

// Sin motor local embebido (p. ej. PostgreSQL externo/instalado): `start` no es necesario, no bloquea `npm run dev`.
if (process.argv[2] === "start" && (!existsSync(pgCtl) || !existsSync(path.join(data, "PG_VERSION")))) {
  console.log("[db] Sin PostgreSQL local embebido; se usa el servidor de DATABASE_URL.");
  process.exit(0);
}
if (!existsSync(pgCtl)) fail(`No se encuentra ${pgCtl}.`);
if (!existsSync(path.join(data, "PG_VERSION"))) fail(`No hay un clúster en ${data}.`);

const ctl = (args, stdio = "pipe") => spawnSync(pgCtl, ["-D", data, ...args], { stdio, encoding: "utf8", windowsHide: true });
const running = () => ctl(["status"]).status === 0;

const command = process.argv[2] ?? "status";
switch (command) {
  case "start": {
    if (running()) {
      console.log(`[db] PostgreSQL ya está en marcha (puerto ${port}).`);
      break;
    }
    console.log(`[db] Iniciando PostgreSQL en el puerto ${port} (${data})…`);
    // Sin heredar la consola: el servidor sigue vivo después y retendría la salida
    // de quien lo llamó (npm, la terminal). Su registro va a postgres.log.
    const r = ctl(["-l", path.join(data, "postgres.log"), "-o", `-p ${port} -c listen_addresses=localhost`, "-w", "-t", "60", "start"], "ignore");
    if (r.status !== 0 || !running()) fail(`No arrancó; revise ${path.join(data, "postgres.log")}.`);
    console.log("[db] Listo.");
    break;
  }
  case "stop": {
    if (!running()) {
      console.log("[db] PostgreSQL no está en marcha.");
      break;
    }
    const r = ctl(["-m", "fast", "-w", "stop"], "inherit");
    if (r.status !== 0) fail("No se pudo detener.");
    break;
  }
  case "status":
    console.log(running() ? `[db] En marcha (puerto ${port}, ${data}).` : `[db] Detenido (${data}).`);
    break;
  default:
    fail(`Comando desconocido: ${command}. Use start, stop o status.`);
}
