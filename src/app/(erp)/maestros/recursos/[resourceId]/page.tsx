import { notFound } from "next/navigation";
import { ResourceEditor } from "@/components/masters/resource-editor";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { loadResourceEditor } from "@/server/masters/resources.queries";

export const dynamic = "force-dynamic";

type Params = Promise<{ resourceId: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params }: { params: Params }) {
  const { resourceId } = await params;
  const r = await prisma.resource.findUnique({ where: { id: resourceId }, select: { code: true, name: true } });
  return { title: r ? `${r.code} ${r.name}` : "Recurso" };
}

export default async function RecursoPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "resource", "VIEW")) notFound();
  const { resourceId } = await params;
  const data = await loadResourceEditor(user, resourceId, "MATERIAL");
  if (!data) notFound();
  const created = (await searchParams).creado === "1";
  return <ResourceEditor data={data} initialMessage={created ? `${data.resource.code} creado.` : null} />;
}
