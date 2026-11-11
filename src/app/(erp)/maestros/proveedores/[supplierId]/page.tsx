import { notFound } from "next/navigation";
import { SupplierEditor } from "@/components/masters/supplier-editor";
import { getCurrentUser } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { loadSupplier, supplierPermissions } from "@/server/masters/parties.queries";

export const dynamic = "force-dynamic";

type Params = Promise<{ supplierId: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params }: { params: Params }) {
  const { supplierId } = await params;
  const s = await prisma.supplier.findUnique({ where: { id: supplierId }, select: { businessName: true } });
  return { title: s?.businessName ?? "Proveedor" };
}

export default async function ProveedorPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user || !supplierPermissions(user).view) notFound();
  const { supplierId } = await params;
  const data = await loadSupplier(user, supplierId);
  if (!data) notFound();
  const created = (await searchParams).creado === "1";
  return <SupplierEditor data={data} perms={data.perms} initialMessage={created ? `Proveedor «${data.supplier.businessName}» creado.` : null} />;
}
