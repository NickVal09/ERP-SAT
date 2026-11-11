import { z } from "zod";

// Recursos Humanos: personal de obra, habilitaciones (SCTR / EMO), capacitaciones,
// asignación a OT y asistencia manual. Los clientes importan solo los tipos.

const id = z.string().min(1).max(64);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");
const optDate = isoDate.nullable().optional().or(z.literal("").transform(() => null));
const optText = (max: number) =>
  z
    .string()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v == null || v.trim() === "" ? null : v.trim()));
const money = z.number().finite().min(0).max(100000);

export const employeeSchema = z.object({
  id: id.nullable().optional(),
  dni: z
    .string()
    .trim()
    .regex(/^(\d{8}|[A-Z0-9]{9,12})$/i, "DNI de 8 dígitos o carné de extranjería (9 a 12 caracteres)"),
  firstName: z.string().trim().min(2, "Nombres requeridos").max(80),
  lastName: z.string().trim().min(2, "Apellidos requeridos").max(80),
  jobTitleId: id,
  laborRegime: z.enum(["CONSTRUCCION_CIVIL", "REGIMEN_GENERAL", "MYPE", "LOCACION_SERVICIOS"]),
  hourlyRate: money,
  dailyRate: money,
  phone: optText(30),
  email: optText(120).refine((v) => v == null || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Correo inválido"),
  hireDate: optDate,
  /** Fecha de cese (vacía = vigente). Si ya pasó, el colaborador queda cesado. */
  terminationDate: optDate,
  // Datos de planilla (carga masiva o a mano)
  baseSalary: money.nullable().optional(),
  familyAllowance: z.boolean().default(false),
  familyAllowanceAmount: money.nullable().optional(),
  pensionSystem: z.enum(["ONP", "AFP_HABITAT", "AFP_INTEGRA", "AFP_PRIMA", "AFP_PROFUTURO"]).nullable().optional(),
  afpCommission: z.enum(["FLUJO", "MIXTA"]).nullable().optional(),
  cuspp: optText(20),
  bankName: optText(80),
  /** Se guarda solo con dígitos (como en la carga masiva). */
  bankAccount: optText(40)
    .transform((v) => (v == null ? null : v.replace(/[\s\-.]/g, "")))
    .refine((v) => v == null || /^\d{6,30}$/.test(v), "Cuenta inválida: solo dígitos (6 a 30; se permiten guiones y espacios)"),
  sctrInsurer: optText(80),
  sctrPolicy: optText(40),
  sctrExpiry: optDate,
  emoDate: optDate,
  emoExpiry: optDate,
  emoResult: z.enum(["APTO", "APTO_CON_RESTRICCIONES", "NO_APTO"]).nullable().optional(),
  isActive: z.boolean().default(true),
  notes: optText(2000),
});
export type EmployeeInput = z.input<typeof employeeSchema>;
export type EmployeeData = z.output<typeof employeeSchema>;

export const trainingSchema = z.object({
  employeeId: id,
  name: z.string().trim().min(3, "Indique la capacitación").max(160),
  provider: optText(120),
  hours: z.number().finite().min(0).max(1000).nullable().optional(),
  completedAt: isoDate,
  expiresAt: optDate,
});
export type TrainingInput = z.input<typeof trainingSchema>;

export const assignmentSchema = z.object({
  workOrderId: id,
  employeeIds: z.array(id).min(1, "Elija al menos un colaborador").max(100),
  startDate: isoDate,
  endDate: optDate,
  plannedHours: z.number().finite().min(0).max(100000).default(0),
  notes: optText(300),
});
export type AssignmentInput = z.input<typeof assignmentSchema>;

export const attendanceSchema = z.object({
  employeeId: id,
  date: isoDate,
  workOrderId: id.nullable().optional(),
  status: z.enum(["PRESENTE", "FALTA", "DESCANSO_MEDICO", "VACACIONES", "PERMISO"]),
  normalHours: z.number().finite().min(0).max(24).default(0),
  overtime25Hours: z.number().finite().min(0).max(24).default(0),
  overtime35Hours: z.number().finite().min(0).max(24).default(0),
  notes: optText(300),
});
export type AttendanceInput = z.input<typeof attendanceSchema>;

export const jobTitleSchema = z.object({
  id: id.nullable().optional(),
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(3).max(80),
  specialty: optText(60),
  laborResourceId: id.nullable().optional(),
  isActive: z.boolean().default(true),
});
export type JobTitleInput = z.input<typeof jobTitleSchema>;
