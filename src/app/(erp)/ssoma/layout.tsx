import { notFound } from "next/navigation";
import { SsomaTabs } from "@/components/ssoma/ssoma-tabs";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";

export default async function SsomaLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "ssoma", "VIEW")) notFound();
  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-10">
      <SsomaTabs />
      {children}
    </div>
  );
}
