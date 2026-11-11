/**
 * Respaldo y restauración EN FRÍO de la base de datos (db_data) y de los
 * documentos emitidos (ERP-SAT\storage). PostgreSQL se detiene durante la copia
 * para que sea consistente y se vuelve a iniciar al terminar.
 *
 *   node scripts/backup.mjs backup [--destino <carpeta>]
 *   node scripts/backup.mjs restore <carpeta-del-respaldo> --simular | --confirmar
 *
 * La restauración no borra nada: renombra las carpetas actuales a
 * db_data.antes-<fecha> y storage.antes-<fecha> antes de copiar el respaldo.
 * Detenga la aplicación (npm run dev / npm start) antes de usarlo.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // D:\Sat\Sat\ERP-SAT
const root = path.resolve(app, ".."); // D:\Sat\Sat
try {
  process.loadEnvFile(path.join(app, ".env")); // DOCUMENT_STORAGE_DIR / ERP_PG_DATA, si están definidos
} catch {
  /* sin .env: rutas por defecto */
}
const data = process.env.ERP_PG_DATA ?? path.join(root, "db_data");
const storage = process.env.DOCUMENT_STORAGE_DIR ?? path.join(app, "storage");
const dbScript = path.join(app, "scripts", "db.mjs");

const log = (m) => console.log(`[backup] ${m}`);
function fail(m) {
  console.error(`[backup] ${m}`);
  process.exit(1);
}

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

const db = (cmd) => spawnSync(process.execPath, [dbScript, cmd], { encoding: "utf8", windowsHide: true });
const isRunning = () => /En marcha/.test(db("status").stdout ?? "");

function stats(dir) {
  let files = 0;
  let bytes = 0;
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        files++;
        bytes += statSync(p).size;
      }
    }
  };
  if (existsSync(dir)) walk(dir);
  return { files, bytes };
}
const mb = (b) => `${(b / 1024 / 1024).toFixed(1)} MB`;

function withDbStopped(fn) {
  const wasRunning = isRunning();
  if (wasRunning) {
    log("Deteniendo PostgreSQL…");
    const r = db("stop");
    if (r.status !== 0) fail(`No se pudo detener PostgreSQL: ${r.stderr || r.stdout}`);
  }
  try {
    fn();
  } finally {
    if (wasRunning || process.argv.includes("--confirmar")) {
      log("Iniciando PostgreSQL…");
      const r = db("start");
      if (r.status !== 0) console.error(`[backup] ¡Atención! PostgreSQL no arrancó: ${r.stderr || r.stdout}`);
    }
  }
}

const [command, ...rest] = process.argv.slice(2);

if (command === "backup") {
  const i = rest.indexOf("--destino");
  const baseDir = i >= 0 && rest[i + 1] ? path.resolve(rest[i + 1]) : path.join(root, "backups");
  if (!existsSync(path.join(data, "PG_VERSION"))) fail(`No hay un clúster en ${data}.`);
  const target = path.join(baseDir, stamp());
  mkdirSync(target, { recursive: true });

  withDbStopped(() => {
    log(`Copiando ${data} …`);
    cpSync(data, path.join(target, "db_data"), { recursive: true, filter: (src) => !src.endsWith("postmaster.pid") });
    if (existsSync(storage)) {
      log(`Copiando ${storage} …`);
      cpSync(storage, path.join(target, "storage"), { recursive: true });
    }
  });

  const manifest = {
    createdAt: new Date().toISOString(),
    source: { db_data: data, storage },
    db_data: stats(path.join(target, "db_data")),
    storage: stats(path.join(target, "storage")),
  };
  writeFileSync(path.join(target, "manifest.json"), JSON.stringify(manifest, null, 2));
  writeFileSync(
    path.join(target, "LEEME.txt"),
    [
      "Respaldo en frío del ERP SAT",
      `Fecha: ${manifest.createdAt}`,
      `db_data: ${manifest.db_data.files} archivos, ${mb(manifest.db_data.bytes)}`,
      `storage: ${manifest.storage.files} archivos, ${mb(manifest.storage.bytes)}`,
      "",
      "Restaurar (con la aplicación detenida), desde D:\\Sat\\Sat\\ERP-SAT:",
      `  D:\\Sat\\Sat\\tools\\npm.cmd run restore -- "${target}" --simular`,
      `  D:\\Sat\\Sat\\tools\\npm.cmd run restore -- "${target}" --confirmar`,
      "",
      "El archivo .env (contraseñas y claves) NO se incluye: respáldelo aparte y cifrado.",
    ].join("\r\n"),
  );
  log(`Listo: ${target} (${mb(manifest.db_data.bytes + manifest.storage.bytes)}).`);
} else if (command === "restore") {
  const source = rest.find((a) => !a.startsWith("--"));
  const simulate = rest.includes("--simular");
  const confirm = rest.includes("--confirmar");
  if (!source) fail("Indique la carpeta del respaldo.");
  const src = path.resolve(source);
  if (!existsSync(path.join(src, "db_data", "PG_VERSION"))) fail(`${src} no parece un respaldo válido (falta db_data\\PG_VERSION).`);
  if (!simulate && !confirm) fail("Agregue --simular para revisar los pasos o --confirmar para restaurar.");

  const s = stamp();
  const steps = [
    "Detener PostgreSQL",
    `Renombrar ${data} → ${data}.antes-${s}`,
    `Copiar ${path.join(src, "db_data")} → ${data}`,
    existsSync(path.join(src, "storage")) ? `Renombrar ${storage} → ${storage}.antes-${s} y copiar el storage del respaldo` : "El respaldo no trae storage: se conserva el actual",
    "Iniciar PostgreSQL",
  ];
  const info = stats(path.join(src, "db_data"));
  log(`Respaldo: ${src} (db_data ${info.files} archivos, ${mb(info.bytes)}).`);
  steps.forEach((x, n) => log(`${n + 1}. ${x}`));
  if (simulate) {
    log("Simulación: no se cambió nada.");
    process.exit(0);
  }

  withDbStopped(() => {
    if (existsSync(data)) renameSync(data, `${data}.antes-${s}`);
    cpSync(path.join(src, "db_data"), data, { recursive: true });
    if (existsSync(path.join(src, "storage"))) {
      if (existsSync(storage)) renameSync(storage, `${storage}.antes-${s}`);
      cpSync(path.join(src, "storage"), storage, { recursive: true });
    }
  });
  log("Restauración terminada. Inicie la aplicación y verifique los datos.");
} else {
  fail("Uso: node scripts/backup.mjs backup [--destino <carpeta>] | restore <carpeta> --simular|--confirmar");
}
