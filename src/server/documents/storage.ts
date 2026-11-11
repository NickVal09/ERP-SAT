import "server-only";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Archivos de los documentos emitidos. Por defecto en ./storage/documents
 * (configurable con DOCUMENT_STORAGE_DIR). La integridad no depende del disco:
 * cada archivo se verifica contra el SHA-256 guardado en GeneratedDocument.
 */
export function storageRoot(): string {
  return path.resolve(process.env.DOCUMENT_STORAGE_DIR || path.join(process.cwd(), "storage", "documents"));
}

function resolveKey(key: string): string {
  const root = storageRoot();
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error(`Ruta de documento inválida: ${key}`);
  return full;
}

/** Escribe un archivo nuevo; falla si ya existe (los documentos emitidos no se sobrescriben). */
export async function writeStoredFile(key: string, bytes: Buffer): Promise<void> {
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes, { flag: "wx" });
}

export async function readStoredFile(key: string): Promise<Buffer | null> {
  try {
    return await readFile(resolveKey(key));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

export async function removeStoredFile(key: string): Promise<void> {
  await unlink(resolveKey(key));
}
