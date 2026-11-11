import { z } from "zod";
import { PETAR_TYPES } from "@/lib/ssoma/catalog";

// Esquemas del módulo SSOMA. Los componentes cliente importan solo los TIPOS.

const id = z.string().min(1).max(64);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida (HH:MM)");
const req = (label: string, max: number) => z.string().trim().min(2, `Indique ${label}`).max(max);
const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));
const shift = z.enum(["DIA", "NOCHE"]);

/** Trazo de firma: PNG en data URL (el servidor valida firma PNG y tamaño). */
export const signatureInput = z.object({
  dataUrl: z.string().startsWith("data:image/png;base64,", "Firma inválida").max(300_000, "La firma es demasiado grande"),
  signerName: z.string().trim().min(3, "Indique el nombre de quien firma").max(120),
});

export const permitSchema = z.object({
  workOrderId: id,
  type: z.enum(PETAR_TYPES),
  workDate: isoDate,
  startTime: time.nullable().optional(),
  endTime: time.nullable().optional(),
  location: req("el lugar del trabajo", 200),
  description: req("la descripción del trabajo", 2000),
  wbsItemIds: z.array(id).max(200).default([]),
  workerIds: z.array(id).min(1, "Indique al menos un trabajador autorizado").max(100),
  checklist: z.record(z.string().max(40), z.enum(["SI", "NO", "NA"])),
  ppe: z.array(z.string().max(120)).max(30).default([]),
});
export type PermitInput = z.infer<typeof permitSchema>;

export const permitSignSchema = z.object({
  permitId: id,
  role: z.enum(["SUPERVISOR_SSOMA", "RESIDENTE"]),
  signature: signatureInput,
});

export const permitCloseSchema = z.object({
  permitId: id,
  action: z.enum(["CERRAR", "ANULAR"]),
  note: opt(500),
});

export const atsSchema = z.object({
  workOrderId: id,
  workDate: isoDate,
  shift,
  wbsItemId: id.nullable().optional(),
  activity: req("la actividad", 300),
  location: opt(200),
  steps: z
    .array(z.object({ step: req("el paso", 300), hazards: req("los peligros del paso", 500), controls: req("los controles del paso", 800) }))
    .min(1, "Agregue al menos un paso de la tarea")
    .max(30),
  ppe: z.array(z.string().max(120)).max(30).default([]),
  workerIds: z.array(id).min(1, "Indique la cuadrilla").max(100),
  signature: signatureInput,
});
export type AtsInput = z.infer<typeof atsSchema>;

export const talkSchema = z.object({
  workOrderId: id,
  talkDate: isoDate,
  shift,
  topic: req("el tema de la charla", 200),
  speaker: req("el expositor", 120),
  durationMin: z.number().int().min(1).max(120).default(5),
  attendeeIds: z.array(id).min(1, "Indique los asistentes").max(200),
  notes: opt(1000),
});
export type TalkInput = z.infer<typeof talkSchema>;

export const inspectionSchema = z.object({
  resourceId: id,
  inspectedOn: isoDate,
  checklist: z.record(z.string().max(40), z.boolean().nullable()),
  notes: opt(500),
});
export type InspectionInput = z.infer<typeof inspectionSchema>;

export const ppeSchema = z.object({
  employeeId: id,
  deliveredOn: isoDate,
  reason: z.enum(["INGRESO", "REPOSICION", "DETERIORO", "PERDIDA"]),
  items: z
    .array(z.object({ item: req("el EPP", 120), qty: z.number().int().min(1).max(100), size: opt(20) }))
    .min(1, "Agregue al menos un EPP")
    .max(30),
  notes: opt(500),
  signature: signatureInput,
});
export type PpeInput = z.infer<typeof ppeSchema>;

export const inductionSchema = z.object({
  employeeId: id,
  completedAt: isoDate,
  name: req("el nombre de la inducción", 160).default("Inducción de seguridad (SSOMA)"),
  hours: z.number().min(0.5).max(200),
  provider: opt(120),
  expiresAt: isoDate.nullable().optional(),
});
export type InductionInput = z.infer<typeof inductionSchema>;

/** Difusión de un PETS: cada trabajador firma en la pantalla. */
export const ackSchema = z.object({
  procedureCode: z.string().trim().min(3).max(40),
  workOrderId: id.nullable().optional(),
  ackDate: isoDate,
  signatures: z
    .array(z.object({ employeeId: id, dataUrl: signatureInput.shape.dataUrl }))
    .min(1, "Al menos un trabajador debe firmar")
    .max(60),
});
export type AckInput = z.infer<typeof ackSchema>;

const idx = z.number().int().min(1).max(3);
export const ipercRowSchema = z.object({
  id: id.nullable().optional(),
  workOrderId: id,
  wbsItemId: id.nullable().optional(),
  activity: req("la actividad", 300),
  task: opt(300),
  hazard: req("el peligro", 300),
  risk: req("el riesgo", 300),
  peopleIdx: idx,
  procedureIdx: idx,
  trainingIdx: idx,
  exposureIdx: idx,
  severity: idx,
  controls: req("las medidas de control", 2000),
  residualProb: z.number().int().min(4).max(12).nullable().optional(),
  residualSeverity: idx.nullable().optional(),
  responsible: opt(120),
});
export type IpercRowInput = z.infer<typeof ipercRowSchema>;

export const taskProceduresSchema = z.object({
  workOrderId: id,
  wbsItemId: id,
  codes: z.array(z.string().trim().min(3).max(40)).max(20),
});

export const colorCodeSchema = z
  .array(z.object({ name: z.string().trim().min(2).max(30), hex: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color inválido") }))
  .length(12, "Indique los 12 meses");

export const equipmentDispatchSchema = z.object({
  resourceId: id,
  workOrderId: id.nullable(),
});
