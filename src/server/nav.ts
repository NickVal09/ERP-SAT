import "server-only";
import type { NavKey } from "@/lib/nav";
import { hasPermission, type CurrentUser } from "@/server/auth/rbac";
import { mastersTabs } from "@/server/masters/tabs";

/** Módulos visibles según los permisos (cada página vuelve a validar el suyo). */
export function navKeys(user: CurrentUser): NavKey[] {
  const can = (resource: string) => hasPermission(user, resource, "VIEW");
  const keys: NavKey[] = ["dashboard"];
  if (can("quote")) keys.push("cotizaciones");
  if (can("ssoma")) keys.push("ssoma");
  keys.push("biblioteca");
  if (can("work_order")) keys.push("operaciones");
  if (can("requisition") || can("purchase_order")) keys.push("logistica");
  if (can("inventory")) keys.push("almacen");
  if (can("hr")) keys.push("rrhh");
  if (mastersTabs(user).length > 0) keys.push("maestros");
  if (user.roles.includes("ADMIN")) keys.push("administracion");
  keys.push("ayuda");
  return keys;
}
