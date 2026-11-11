/**
 * Alcance del supervisor de campo: quien solo tiene el rol SUPERVISOR ve y
 * reporta únicamente las OT en las que figura como supervisor asignado.
 * (Sin dependencias: lo usan consultas, servicios y pruebas.)
 */
export const FIELD_SUPERVISOR_ROLE = "SUPERVISOR";

export function isFieldSupervisorOnly(roles: readonly string[]): boolean {
  return roles.length > 0 && roles.every((r) => r === FIELD_SUPERVISOR_ROLE);
}

/** Filtro de OT para listas y consultas (undefined = sin restricción). */
export function workOrderScope(user: { id: string; roles: readonly string[] }): { supervisorId: string } | undefined {
  return isFieldSupervisorOnly(user.roles) ? { supervisorId: user.id } : undefined;
}

/** ¿Puede este usuario ver/reportar la OT? */
export function canAccessWorkOrder(user: { id: string; roles: readonly string[] }, wo: { supervisorId: string | null }): boolean {
  return !isFieldSupervisorOnly(user.roles) || wo.supervisorId === user.id;
}
