import { notFound } from "next/navigation";
import { LogisticsTabs, type LogisticsTab } from "@/components/purchasing/logistics-tabs";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";

export default async function LogisticaLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) notFound();
  const tabs: LogisticsTab[] = [];
  if (hasPermission(user, "requisition", "VIEW")) tabs.push({ href: "/logistica", label: "Solicitudes de pedido", match: ["/logistica/solped"] });
  if (hasPermission(user, "purchase_order", "VIEW")) tabs.push({ href: "/logistica/ordenes", label: "Órdenes de compra", match: ["/logistica/ordenes"] });
  if (!tabs.length) notFound();
  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-10">
      <LogisticsTabs tabs={tabs} />
      {children}
    </div>
  );
}
