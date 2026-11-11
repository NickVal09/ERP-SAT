import { notFound } from "next/navigation";
import { SupplierEditor } from "@/components/masters/supplier-editor";
import { getCurrentUser } from "@/server/auth/rbac";
import { supplierPermissions } from "@/server/masters/parties.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nuevo proveedor" };

export default async function NuevoProveedorPage() {
  const user = await getCurrentUser();
  if (!user) notFound();
  const perms = supplierPermissions(user);
  if (!perms.create) notFound();
  return <SupplierEditor data={null} perms={perms} />;
}
