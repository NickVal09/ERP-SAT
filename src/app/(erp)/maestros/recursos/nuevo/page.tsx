import { notFound } from "next/navigation";
import { ResourceEditor } from "@/components/masters/resource-editor";
import { CATEGORY_SINGULAR } from "@/lib/labels";
import { categoryFromSlug } from "@/lib/masters/category-style";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadResourceEditor } from "@/server/masters/resources.queries";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const category = categoryFromSlug(Array.isArray(sp.categoria) ? sp.categoria[0] : sp.categoria);
  return { title: category ? `Nuevo ${CATEGORY_SINGULAR[category]}` : "Nuevo recurso" };
}

export default async function NuevoRecursoPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "resource", "CREATE")) notFound();
  const sp = await searchParams;
  const category = categoryFromSlug(Array.isArray(sp.categoria) ? sp.categoria[0] : sp.categoria);
  if (!category) notFound();
  const data = await loadResourceEditor(user, null, category);
  if (!data) notFound();
  return <ResourceEditor data={data} />;
}
