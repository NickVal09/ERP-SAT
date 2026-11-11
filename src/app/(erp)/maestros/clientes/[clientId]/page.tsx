import { notFound } from "next/navigation";
import { ClientEditor } from "@/components/masters/client-editor";
import { getCurrentUser } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { clientPermissions, loadClient } from "@/server/masters/parties.queries";

export const dynamic = "force-dynamic";

type Params = Promise<{ clientId: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params }: { params: Params }) {
  const { clientId } = await params;
  const c = await prisma.client.findUnique({ where: { id: clientId }, select: { businessName: true } });
  return { title: c?.businessName ?? "Cliente" };
}

export default async function ClientePage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user || !clientPermissions(user).view) notFound();
  const { clientId } = await params;
  const data = await loadClient(user, clientId);
  if (!data) notFound();
  const created = (await searchParams).creado === "1";
  return (
    <ClientEditor
      data={data}
      perms={data.perms}
      initialMessage={created ? `Cliente «${data.client.businessName}» creado. Agregue sus contactos.` : null}
    />
  );
}
