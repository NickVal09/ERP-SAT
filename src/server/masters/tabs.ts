import "server-only";
import { hasPermission, type CurrentUser } from "@/server/auth/rbac";
import { clientPermissions, supplierPermissions } from "./parties.queries";

/** Pestañas de Maestros que el usuario puede abrir (cada página valida su propio permiso). */
export function mastersTabs(user: CurrentUser) {
  const resources = hasPermission(user, "resource", "VIEW");
  return [
    { href: "/maestros/recursos", label: "Recursos", visible: resources },
    { href: "/maestros/margenes", label: "Márgenes", visible: resources },
    { href: "/maestros/clientes", label: "Clientes", visible: clientPermissions(user).view },
    { href: "/maestros/proveedores", label: "Proveedores", visible: supplierPermissions(user).view },
    { href: "/maestros/calendario", label: "Calendario", visible: resources || hasPermission(user, "quote", "VIEW") },
  ]
    .filter((t) => t.visible)
    .map(({ href, label }) => ({ href, label }));
}
