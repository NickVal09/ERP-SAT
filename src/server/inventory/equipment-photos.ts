import "server-only";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PreparedPhoto } from "@/server/operations/evidence";
import { equipmentPhotoKey, equipmentPhotoUrl, type EquipmentPhotoKind } from "@/lib/inventory/equipment";

/**
 * Fotos de la ficha de equipos:
 *
 *   storage/equipos/<código>/<principal|placa>-<sha8>.jpg   (EQUIPMENT_STORAGE_DIR para cambiar la raíz)
 *
 * El navegador comprime cada foto (JPEG, máx. 1600 px); el servidor valida que
 * sea una imagen real (preparePhoto). Cada reemplazo crea un archivo nuevo (el
 * nombre lleva el hash) y borra el anterior, así la URL cambia y el navegador
 * puede guardar la foto en caché sin vencimiento.
 */

export function equipmentRoot(): string {
  return path.resolve(process.env.EQUIPMENT_STORAGE_DIR || path.join(process.cwd(), "storage", "equipos"));
}

function resolveKey(key: string): string {
  const root = equipmentRoot();
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error(`Ruta de foto inválida: ${key}`);
  return full;
}

export async function writeEquipmentPhoto(code: string, resourceId: string, kind: EquipmentPhotoKind, photo: PreparedPhoto) {
  const key = equipmentPhotoKey(code, kind, photo.sha256, photo.ext);
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, photo.bytes); // mismo hash = mismo contenido: sobrescribir es inocuo
  return { key, url: equipmentPhotoUrl(resourceId, kind, photo.sha256) };
}

export async function readEquipmentPhoto(key: string): Promise<Buffer | null> {
  try {
    return await readFile(resolveKey(key));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

/** Borra sin fallar si el archivo ya no está. */
export async function removeEquipmentPhotos(keys: (string | null | undefined)[]) {
  await Promise.all(
    keys.filter((k): k is string => !!k).map(async (k) => {
      try {
        await unlink(resolveKey(k));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("No se pudo borrar la foto del equipo", k, e);
      }
    }),
  );
}
