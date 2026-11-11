import { notFound } from "next/navigation";
import { PageHeader } from "@/components/erp/page-parts";
import { AtsForm } from "@/components/ssoma/ats-form";
import { todayInLima } from "@/lib/quotes/new-quote";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { employeeOptions, taskOptions, workOrderOptions } from "@/server/ssoma/ssoma.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nuevo ATS" };

export default async function NewAtsPage({ searchParams }: { searchParams: Promise<{ ot?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!hasPermission(user, "ssoma", "CREATE")) notFound();
  const sp = await searchParams;
  const today = todayInLima();
  const wos = await workOrderOptions(user);
  const ids = wos.map((w) => w.id);
  const [tasks, employees] = await Promise.all([taskOptions(ids), employeeOptions(today, ids)]);
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: "/ssoma/ats", label: "ATS" }} title="Nuevo Análisis de Trabajo Seguro (ATS)" subtitle="Elabórelo con la cuadrilla en el frente de trabajo antes de iniciar la tarea." />
      <AtsForm workOrders={wos} tasks={tasks} employees={employees} today={today} userName={user.name ?? ""} defaultWorkOrderId={wos.some((w) => w.id === sp.ot) ? sp.ot : undefined} />
    </div>
  );
}
