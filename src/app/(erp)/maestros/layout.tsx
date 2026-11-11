import { notFound } from "next/navigation";
import { MastersTabs } from "@/components/masters/masters-tabs";
import { getCurrentUser } from "@/server/auth/rbac";
import { mastersTabs } from "@/server/masters/tabs";

export default async function MaestrosLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) notFound();
  const tabs = mastersTabs(user);
  if (!tabs.length) notFound();
  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-10">
      <MastersTabs tabs={tabs} />
      {children}
    </div>
  );
}
