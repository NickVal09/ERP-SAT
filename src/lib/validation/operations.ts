import { z } from "zod";

// Esquemas de Almacén, Compras y Operaciones. Los componentes cliente importan
// solo los TIPOS (import type) para no llevar zod al navegador.

const id = z.string().min(1).max(64);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");
const qty = z.number().finite().min(0).max(1e9);
const hours = z.number().finite().min(0).max(24);
const text = (max: number) => z.string().max(max).nullable().optional();

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida (HH:MM)");
const safetyCheck = z.enum(["CUMPLE", "NO_CUMPLE", "NO_APLICA"]);

const yesNo = z.boolean().nullable().optional();

/** Actividades ejecutadas (lista numerada, en orden). Se guarda en DailyWorkLog.activities. */
export const dailyLogActivitiesSchema = z
  .array(z.string().trim().min(1, "Una actividad está vacía").max(1000, "Una actividad supera 1000 caracteres"))
  .max(40, "Máximo 40 actividades por parte");

/**
 * Medición / prueba del informe de campo. Valor y referencia van como texto
 * ("12,5", "OK"); el error % lo recalcula el servidor (no se confía en el del cliente).
 * Se guarda en DailyWorkLog.measurements como [{ item, unit, value, reference, error }].
 */
export const dailyLogMeasurementSchema = z.object({
  item: z.string().trim().min(1, "Indique el ítem o parámetro de cada medición").max(160),
  unit: z.string().trim().max(20).nullable().optional(),
  value: z.string().trim().min(1, "Indique el valor medido de cada medición").max(40),
  reference: z.string().trim().max(40).nullable().optional(),
  error: z.number().finite().nullable().optional(),
});
export const dailyLogMeasurementsSchema = z.array(dailyLogMeasurementSchema).max(60, "Máximo 60 mediciones por parte");

/**
 * Parte diario / Informe diario de campo (formato SAT-CPP-IF-1026-003).
 * `submit` = enviar para aprobación (si no, queda en borrador). Las fotos nuevas
 * viajan como archivos en el FormData con la clave `upload`; las existentes se
 * identifican por `id`.
 */
export const dailyLogSchema = z.object({
  id: id.nullable().optional(),
  workOrderId: id,
  logDate: isoDate,
  shift: z.enum(["DIA", "NOCHE"]),
  shiftStart: time.nullable().optional(),
  shiftEnd: time.nullable().optional(),
  // Datos generales del informe de campo
  equipmentTag: text(120),
  maintenanceType: z.enum(["PREVENTIVO", "CORRECTIVO"]).nullable().optional(),
  workshop: z.enum(["ELECTRICO", "INSTRUMENTACION"]).nullable().optional(),
  // Checklist rápido (null = sin responder)
  equipmentRunning: yesNo,
  lotoExecuted: yesNo,
  toolsComplete: yesNo,
  sparesAvailable: yesNo,
  activities: dailyLogActivitiesSchema.default([]),
  findings: text(4000),
  measurements: dailyLogMeasurementsSchema.default([]),
  weather: text(120),
  summary: text(4000),
  interferences: text(4000),
  talkTopic: text(200),
  talkAttendees: z.number().int().min(0).max(1000).nullable().optional(),
  atsCheck: safetyCheck.nullable().optional(),
  petarCheck: safetyCheck.nullable().optional(),
  safetyNotes: text(4000),
  incidents: text(4000),
  notes: text(4000),
  submit: z.boolean().default(true),
  progress: z.array(z.object({ wbsItemId: id, executedQty: qty, notes: text(500) })).max(2000),
  labor: z
    .array(
      z.object({
        resourceId: id.nullable().optional(),
        wbsItemId: id.nullable().optional(),
        employeeId: id.nullable().optional(),
        workerName: text(120),
        headcount: z.number().int().min(1).max(500),
        normalHours: hours,
        overtime25Hours: hours,
        overtime35Hours: hours,
      }),
    )
    .max(500),
  equipment: z.array(z.object({ resourceId: id, wbsItemId: id.nullable().optional(), operatingHours: hours, standbyHours: hours })).max(500),
  // Consumo de materiales despachados a la OT con vale de salida (warehouseId: solo partes antiguos; se ignora)
  materials: z.array(z.object({ resourceId: id, warehouseId: id.nullable().optional(), wbsItemId: id.nullable().optional(), quantity: qty })).max(200).default([]),
  photos: z
    .array(
      z.object({
        id: id.nullable().optional(),
        upload: z.string().max(40).nullable().optional(),
        caption: z.string().trim().min(5, "Cada foto necesita un pie de foto (mín. 5 caracteres)").max(500),
      }),
    )
    .max(6, "Máximo 6 fotografías por parte")
    .default([]),
});
export type DailyLogInput = z.input<typeof dailyLogSchema>;
export type DailyLogData = z.output<typeof dailyLogSchema>;

export const dailyLogReviewSchema = z.object({
  dailyLogId: id,
  decision: z.enum(["APROBAR", "OBSERVAR"]),
  note: text(2000),
});

const stockLines = z.array(z.object({ resourceId: id, quantity: qty, wbsItemId: id.nullable().optional() })).min(1).max(500);

export const dispatchSchema = z.object({
  mode: z.enum(["DESPACHO", "DEVOLUCION"]),
  workOrderId: id,
  warehouseId: id,
  lines: stockLines,
  documentRef: text(60),
  notes: text(500),
});
export type DispatchFormInput = z.infer<typeof dispatchSchema>;

export const stockMovementSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("TRANSFERENCIA"),
    fromWarehouseId: id,
    toWarehouseId: id,
    lines: z.array(z.object({ resourceId: id, quantity: qty })).min(1).max(500),
    documentRef: text(60),
    notes: text(500),
  }),
  z.object({
    kind: z.literal("AJUSTE"),
    warehouseId: id,
    resourceId: id,
    direction: z.enum(["POSITIVO", "NEGATIVO"]),
    quantity: qty.refine((n) => n > 0, "La cantidad debe ser mayor a 0"),
    unitCost: z.number().finite().min(0).max(1e9).nullable().optional(),
    reason: z.string().trim().min(3, "Indique el motivo del ajuste").max(500),
  }),
]);
export type StockMovementInput = z.infer<typeof stockMovementSchema>;

export const warehouseSchema = z.object({
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(120),
  type: z.enum(["CENTRAL", "OBRA"]),
  address: text(200),
});
export type WarehouseInput = z.infer<typeof warehouseSchema>;

export const purchaseOrderSchema = z
  .object({
    requisitionId: id,
    supplierId: id,
    warehouseId: id,
    currency: z.enum(["PEN", "USD"]),
    exchangeRate: z.number().finite().positive().max(100).nullable().optional(),
    paymentTerms: text(120),
    deliveryDate: isoDate.nullable().optional(),
    notes: text(1000),
    lines: z.array(z.object({ requisitionLineId: id, quantity: qty, unitPrice: z.number().finite().min(0).max(1e10) })).min(1).max(500),
  })
  .refine((v) => v.currency === "PEN" || (v.exchangeRate ?? 0) > 0, { message: "Indique el tipo de cambio", path: ["exchangeRate"] });
export type PurchaseOrderInput = z.infer<typeof purchaseOrderSchema>;

export const receiptSchema = z.object({
  purchaseOrderId: id,
  guide: z.string().trim().min(1, "Indique la guía de remisión").max(60),
  notes: text(500),
  lines: z.array(z.object({ lineId: id, quantity: qty })).min(1).max(500),
});
export type ReceiptInput = z.infer<typeof receiptSchema>;

export const invoiceSchema = z.object({ workOrderId: id, invoiceRef: z.string().trim().min(1).max(40), invoicedAt: isoDate });
