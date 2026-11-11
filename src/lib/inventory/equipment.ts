/**
 * Ficha de almacén de equipos y herramientas (/almacen/equipos): estado
 * operativo, número de serie, horómetro y fotografías (principal y placa).
 */
import { z } from "zod";

export const EQUIPMENT_STATUSES = ["OPERATIVO", "EN_MANTENIMIENTO", "EN_OBRA", "BAJA"] as const;
export type EquipmentStatusCode = (typeof EQUIPMENT_STATUSES)[number];

export const EQUIPMENT_STATUS_LABEL: Record<EquipmentStatusCode, string> = {
  OPERATIVO: "Operativo",
  EN_MANTENIMIENTO: "En mantenimiento",
  EN_OBRA: "En obra",
  BAJA: "Baja",
};

/** Colores del estado (punto y texto) */
export const EQUIPMENT_STATUS_CLASS: Record<EquipmentStatusCode, string> = {
  OPERATIVO: "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200",
  EN_MANTENIMIENTO: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200",
  EN_OBRA: "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200",
  BAJA: "border-slate-400/40 bg-slate-400/10 text-slate-600 dark:text-slate-300",
};

export const EQUIPMENT_PHOTO_KINDS = ["principal", "placa"] as const;
export type EquipmentPhotoKind = (typeof EQUIPMENT_PHOTO_KINDS)[number];

export const EQUIPMENT_PHOTO_LABEL: Record<EquipmentPhotoKind, string> = {
  principal: "Foto del equipo",
  placa: "Placa de características",
};

/** Carpeta segura a partir del código del recurso (E-00011, EQ-0001). */
export const safeFolder = (code: string) => code.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 60) || "EQUIPO";

/** Clave relativa a storage/equipos: <código>/<tipo>-<sha8>.<ext> */
export function equipmentPhotoKey(code: string, kind: EquipmentPhotoKind, sha256: string, ext: string) {
  return `${safeFolder(code)}/${kind}-${sha256.slice(0, 12)}.${ext}`;
}

/** URL que sirve la foto (la versión en la URL permite caché inmutable). */
export function equipmentPhotoUrl(resourceId: string, kind: EquipmentPhotoKind, sha256: string) {
  return `/api/equipos/${encodeURIComponent(resourceId)}/foto/${kind}?v=${sha256.slice(0, 12)}`;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .transform((s) => (s === "" ? null : s));

/** Datos de la ficha que edita Almacén (el costo y la tarifa se editan en Maestros › Recursos). */
export const equipmentFieldSchema = z.object({
  resourceId: z.string().min(1),
  status: z.enum(EQUIPMENT_STATUSES),
  serialNumber: optionalText(60),
  brand: optionalText(60),
  model: optionalText(60),
  hourMeter: z.number().finite().min(0, "El horómetro no puede ser negativo.").max(9_999_999, "Horómetro fuera de rango.").nullable(),
  /** Quitar la foto actual sin reemplazarla */
  removePhotos: z.array(z.enum(EQUIPMENT_PHOTO_KINDS)).max(2).default([]),
});

export type EquipmentFieldInput = z.input<typeof equipmentFieldSchema>;
