import { notFound } from "next/navigation";
import { HrTabs, type HrTab } from "@/components/hr/hr-tabs";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";

export default async function RrhhLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "hr", "VIEW")) notFound();
  const tabs: HrTab[] = [
    { href: "/rrhh/personal", label: "Personal", match: ["/rrhh/personal"] },
    { href: "/rrhh/tareo", label: "Tareo semanal", match: ["/rrhh/tareo"] },
    { href: "/rrhh/cargos", label: "Cargos", match: ["/rrhh/cargos"] },
  ];
  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-10">
      <HrTabs tabs={tabs} />
      {children}
    </div>
  );
}
