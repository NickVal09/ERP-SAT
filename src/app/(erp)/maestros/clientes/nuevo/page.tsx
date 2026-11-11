import { notFound } from "next/navigation";
import { ClientEditor } from "@/components/masters/client-editor";
import { getCurrentUser } from "@/server/auth/rbac";
import { clientPermissions } from "@/server/masters/parties.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nuevo cliente" };

export default async function NuevoClientePage() {
  const user = await getCurrentUser();
  if (!user) notFound();
  const perms = clientPermissions(user);
  if (!perms.create) notFound();
  return <ClientEditor data={null} perms={perms} />;
}
