import "server-only";
import { prisma } from "@/server/db";
import { hasPermission, type CurrentUser } from "@/server/auth/rbac";
import { clientDetail, listClients as listClientsData, listSuppliers as listSuppliersData, supplierDetail } from "./parties.data";
import type { ResourceStatusFilter } from "./resources.queries";

// Clientes: los gestiona Comercial (cotizaciones). Proveedores: Logística (compras).
// Eliminar solo se permite si el registro no se usa, así que basta el permiso de crear.

export function clientPermissions(user: CurrentUser) {
  return {
    view: hasPermission(user, "quote", "VIEW"),
    create: hasPermission(user, "quote", "CREATE"),
    edit: hasPermission(user, "quote", "UPDATE"),
    remove: hasPermission(user, "quote", "CREATE"),
  };
}

export function supplierPermissions(user: CurrentUser) {
  return {
    view: hasPermission(user, "purchase_order", "VIEW") || hasPermission(user, "resource", "VIEW"),
    create: hasPermission(user, "purchase_order", "CREATE"),
    edit: hasPermission(user, "purchase_order", "UPDATE"),
    remove: hasPermission(user, "purchase_order", "CREATE"),
  };
}

type Filters = { q: string; status: ResourceStatusFilter };

export const listClients = (filters: Filters) => listClientsData(prisma, filters);
export const listSuppliers = (filters: Filters) => listSuppliersData(prisma, filters);

export async function loadClient(user: CurrentUser, clientId: string) {
  const detail = await clientDetail(prisma, clientId);
  return detail && { ...detail, perms: clientPermissions(user) };
}

export async function loadSupplier(user: CurrentUser, supplierId: string) {
  const detail = await supplierDetail(prisma, supplierId);
  return detail && { ...detail, perms: supplierPermissions(user) };
}

export type ClientPageData = NonNullable<Awaited<ReturnType<typeof loadClient>>>;
export type SupplierPageData = NonNullable<Awaited<ReturnType<typeof loadSupplier>>>;
