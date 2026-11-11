/**
 * Permisos del módulo SSOMA (sin dependencias de Next: lo usan servicios y pruebas).
 *   ssoma:VIEW     ver registros          ssoma:CREATE   ATS, charlas, PETAR, inspecciones, EPP, difusión
 *   ssoma:UPDATE   legajo, IPERC, cinta    ssoma:APPROVE  firmar / autorizar PETAR
 */
export type SsomaAction = "VIEW" | "CREATE" | "UPDATE" | "DELETE" | "APPROVE" | "EXPORT";
export type SignerRole = "SUPERVISOR_SSOMA" | "RESIDENTE" | "SUPERVISOR" | "TRABAJADOR" | "EXPOSITOR" | "ALMACEN";

interface UserLike {
  roles: readonly string[];
  permissions: readonly string[];
}

export function canSsoma(user: UserLike, action: SsomaAction): boolean {
  return user.roles.includes("ADMIN") || user.permissions.includes(`ssoma:${action}`);
}

/** Firmas que autorizan un PETAR: supervisor SSOMA y residente de obra. */
export const PETAR_SIGNERS: SignerRole[] = ["SUPERVISOR_SSOMA", "RESIDENTE"];

export const SIGNER_LABEL: Record<SignerRole, string> = {
  SUPERVISOR_SSOMA: "Supervisor SSOMA",
  RESIDENTE: "Residente de obra",
  SUPERVISOR: "Supervisor de campo",
  TRABAJADOR: "Trabajador",
  EXPOSITOR: "Expositor",
  ALMACEN: "Almacén",
};

/** ¿Puede el usuario firmar en ese casillero? (el administrador puede firmar cualquiera) */
export function canSignAs(user: UserLike, role: SignerRole): boolean {
  if (user.roles.includes("ADMIN")) return true;
  if (role === "SUPERVISOR_SSOMA") return user.roles.includes("SSOMA");
  if (role === "RESIDENTE") return user.roles.includes("RESIDENTE") || user.roles.includes("GERENTE_TECNICO");
  if (role === "SUPERVISOR") return user.roles.includes("SUPERVISOR") || user.roles.includes("RESIDENTE") || user.roles.includes("SSOMA");
  return canSsoma(user, "CREATE");
}
