import type { ApprovalStage } from "@/lib/engine/revision";
import type { QuoteStatus } from "@/lib/engine/types";

/** Etiquetas compartidas por componentes de servidor y cliente. */
export const STATUS_LABEL: Record<QuoteStatus, string> = {
  BORRADOR: "Borrador",
  EN_REVISION: "En aprobación",
  APROBADA: "Aprobada",
  ENVIADA: "Enviada al cliente",
  ADJUDICADA: "Adjudicada",
  NO_ADJUDICADA: "No adjudicada",
  RECHAZADA: "Rechazada",
  EN_EJECUCION: "En ejecución",
  CERRADA: "Cerrada",
  SUPERADA: "Superada",
  FACTURADA: "Facturada",
};

export const STAGE_LABEL: Record<ApprovalStage, string> = {
  COMERCIAL: "Comercial",
  GERENCIA_TECNICA: "Gerencia Técnica",
  FINANZAS: "Finanzas",
};

export const REQUISITION_STATUS_LABEL: Record<string, string> = {
  BORRADOR: "Borrador",
  PENDIENTE_APROBACION: "Por aprobar",
  APROBADA: "Aprobada",
  EN_COTIZACION: "En cotización",
  ATENDIDA_PARCIAL: "Atendida parcial",
  ATENDIDA: "Atendida",
  ANULADA: "Anulada",
};

export const WORK_ORDER_STATUS_LABEL: Record<string, string> = {
  PLANIFICADA: "Planificada",
  LIBERADA: "Liberada",
  EN_EJECUCION: "En ejecución",
  SUSPENDIDA: "Suspendida",
  TERMINADA: "Concluida",
  CERRADA: "Cerrada",
  ANULADA: "Anulada",
  FACTURADA: "Facturada",
};

export const MOVEMENT_TYPE_LABEL: Record<string, string> = {
  INGRESO_COMPRA: "Ingreso por compra",
  SALIDA_CAMPO: "Salida a obra",
  TRANSFERENCIA_SALIDA: "Transferencia (salida)",
  TRANSFERENCIA_INGRESO: "Transferencia (ingreso)",
  DEVOLUCION_CAMPO: "Devolución de obra",
  AJUSTE_POSITIVO: "Ajuste (+)",
  AJUSTE_NEGATIVO: "Ajuste (−)",
  SALDO_INICIAL: "Saldo inicial (inventario)",
};

export const PO_STATUS_LABEL: Record<string, string> = {
  BORRADOR: "Borrador",
  EMITIDA: "Emitida",
  RECEPCION_PARCIAL: "Recepción parcial",
  RECIBIDA: "Recibida",
  CERRADA: "Cerrada",
  ANULADA: "Anulada",
};

export const RESERVATION_STATUS_LABEL: Record<string, string> = {
  ACTIVA: "Activa",
  ATENDIDA: "Atendida",
  LIBERADA: "Liberada",
};

export const DAILY_LOG_STATUS_LABEL: Record<string, string> = {
  BORRADOR: "Borrador",
  ENVIADO: "Enviado",
  OBSERVADO: "Observado",
  APROBADO: "Aprobado",
};

/** Verificación SSOMA del parte (ATS / PETAR) */
export const SAFETY_CHECK_LABEL: Record<string, string> = {
  CUMPLE: "Verificado (cumple)",
  NO_CUMPLE: "No cumple / observado",
  NO_APLICA: "No aplica",
};

/** Informe diario de campo (SAT-CPP-IF): tipo de mantenimiento */
export const MAINTENANCE_TYPE_LABEL: Record<string, string> = {
  PREVENTIVO: "Preventivo",
  CORRECTIVO: "Correctivo",
};

/** Informe diario de campo (SAT-CPP-IF): taller responsable */
export const WORKSHOP_LABEL: Record<string, string> = {
  ELECTRICO: "Eléctrico",
  INSTRUMENTACION: "Instrumentación",
};

/** Checklist rápido del informe diario de campo (Sí / No) */
export const DAILY_LOG_CHECK_LABEL: Record<"equipmentRunning" | "lotoExecuted" | "toolsComplete" | "sparesAvailable", string> = {
  equipmentRunning: "¿Equipo trabajando?",
  lotoExecuted: "¿Permiso LOTO ejecutado?",
  toolsComplete: "¿Herramientas completas?",
  sparesAvailable: "¿Repuestos disponibles?",
};

export const WAREHOUSE_TYPE_LABEL: Record<string, string> = {
  CENTRAL: "Central",
  OBRA: "Obra",
};

export const DISCIPLINE_LABEL: Record<string, string> = {
  CIVIL: "Civil",
  MECANICA: "Mecánica",
  ELECTRICA: "Eléctrica",
  INSTRUMENTACION: "Instrumentación",
  GENERAL: "General",
};

export const CURRENCY_LABEL: Record<"PEN" | "USD", string> = {
  PEN: "Soles (S/)",
  USD: "Dólares americanos (US$)",
};

export const OVERHEAD_GROUP_LABEL: Record<string, string> = {
  PERSONAL_TECNICO: "Personal técnico",
  PERSONAL_ADMINISTRATIVO: "Personal administrativo",
  SSOMA: "Seguridad, salud y medio ambiente",
  EQUIPOS_Y_MOVILIDAD: "Equipos y movilidad",
  OFICINA_Y_CAMPAMENTO: "Oficina y campamento",
  SEGUROS_Y_FIANZAS: "Seguros y fianzas",
  FINANCIEROS: "Gastos financieros",
  OTROS: "Otros",
};

export const CATEGORY_LABEL: Record<string, string> = {
  MANO_DE_OBRA: "Mano de obra",
  MATERIAL: "Materiales",
  EQUIPO_HERRAMIENTA: "Equipos y herramientas",
  SUBCONTRATO: "Subcontratos",
};

/** Singular, para "Nuevo …" */
export const CATEGORY_SINGULAR: Record<string, string> = {
  MANO_DE_OBRA: "cargo de mano de obra",
  MATERIAL: "material",
  EQUIPO_HERRAMIENTA: "equipo o herramienta",
  SUBCONTRATO: "subcontrato",
};

export const LABOR_CATEGORY_LABEL: Record<string, string> = {
  OPERARIO: "Operario",
  OFICIAL: "Oficial",
  AYUDANTE: "Ayudante",
  TECNICO: "Técnico",
  SUPERVISOR: "Supervisor",
  INGENIERO: "Ingeniero",
  ADMINISTRATIVO: "Administrativo",
};

export const OWNERSHIP_LABEL: Record<string, string> = {
  PROPIO: "Propio",
  ALQUILADO: "Alquilado",
  HERRAMIENTA_MENOR: "Herramienta menor",
};

export const PRICE_SOURCE_LABEL: Record<string, string> = {
  LISTA: "Lista de precios",
  COTIZACION_PROVEEDOR: "Cotización de proveedor",
  ORDEN_COMPRA: "Orden de compra",
  MANUAL: "Manual",
};

/** Nombre legible de los roles que firman (STAGE_ROLE) */
export const ROLE_LABEL: Record<string, string> = {
  ADMIN: "Administrador",
  COMERCIAL: "Comercial / Ventas",
  GERENTE_TECNICO: "Gerente Técnico",
  FINANZAS: "Finanzas",
  LOGISTICA: "Logística / Compras",
  RESIDENTE: "Ingeniero Residente",
  SSOMA: "SSOMA",
  SUPERVISOR: "Supervisor de Campo",
  RRHH: "Recursos Humanos",
};

/** Sugerencias de la ficha de cliente / proveedor (en la BD son texto libre). */
export const CLIENT_SECTORS = ["Minería", "Agroindustria", "Energía", "Pesca", "Industria", "Construcción", "Sector público", "Comercio", "Otros"];
export const PAYMENT_TERMS = [
  "Contado",
  "Adelanto 50 % y saldo contra entrega",
  "Crédito 15 días",
  "Crédito 30 días",
  "Crédito 45 días",
  "Crédito 60 días",
  "Factoring",
];

export const LABOR_REGIME_LABEL: Record<string, string> = {
  CONSTRUCCION_CIVIL: "Construcción civil",
  REGIMEN_GENERAL: "Régimen general",
  MYPE: "Régimen MYPE",
  LOCACION_SERVICIOS: "Locación de servicios",
};

export const EMO_RESULT_LABEL: Record<string, string> = {
  APTO: "Apto",
  APTO_CON_RESTRICCIONES: "Apto con restricciones",
  NO_APTO: "No apto",
};

export const ATTENDANCE_STATUS_LABEL: Record<string, string> = {
  PRESENTE: "Presente",
  FALTA: "Falta",
  DESCANSO_MEDICO: "Descanso médico",
  VACACIONES: "Vacaciones",
  PERMISO: "Permiso",
};

export const LIBRARY_DOC_TYPE_LABEL: Record<string, string> = {
  PETS: "PETS",
  INSTRUCTIVO: "Instructivo",
  PROTOCOLO: "Protocolo de pruebas",
  OTRO: "Otro",
};

/** Lectura del TDR cargado a una cotización */
export const TDR_PARSE_STATUS_LABEL: Record<string, string> = {
  PROCESADO: "Texto leído",
  SIN_TEXTO: "Sin texto (escaneo)",
  ERROR: "No se pudo leer",
};
