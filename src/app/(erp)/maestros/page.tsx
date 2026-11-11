import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/rbac";
import { mastersTabs } from "@/server/masters/tabs";

export const dynamic = "force-dynamic";

/** Abre la primera pestaña que el usuario puede ver. */
export default async function MaestrosIndex() {
  const user = await getCurrentUser();
  const first = user ? mastersTabs(user)[0] : undefined;
  if (!first) notFound();
  redirect(first.href);
}
