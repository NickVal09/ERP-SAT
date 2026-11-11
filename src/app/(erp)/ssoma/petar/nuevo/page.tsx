import { notFound } from "next/navigation";
import { PageHeader } from "@/components/erp/page-parts";
import { PermitForm } from "@/components/ssoma/permit-form";
import { todayInLima } from "@/lib/quotes/new-quote";
import { PETAR_TYPES, type PetarType } from "@/lib/ssoma/catalog";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { employeeOptions, taskOptions, workOrderOptions } from "@/server/ssoma/ssoma.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nuevo PETAR" };

export default async function NewPermitPage({ searchParams }: { searchParams: Promise<{ ot?: string; tipo?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!hasPermission(user, "ssoma", "CREATE")) notFound();
  const sp = await searchParams;
  const today = todayInLima();
  const wos = await workOrderOptions(user);
  const ids = wos.map((w) => w.id);
  const [tasks, employees] = await Promise.all([taskOptions(ids), employeeOptions(today, ids)]);
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: "/ssoma/petar", label: "PETAR" }} title="Nuevo Permiso de Trabajo de Alto Riesgo (PETAR)" subtitle="Complete antes de iniciar el trabajo. Ninguna condición crítica puede quedar en NO." />
      <PermitForm
        workOrders={wos}
        tasks={tasks}
        employees={employees}
        today={today}
        defaultWorkOrderId={wos.some((w) => w.id === sp.ot) ? sp.ot : undefined}
        defaultType={PETAR_TYPES.includes(sp.tipo as PetarType) ? (sp.tipo as PetarType) : undefined}
      />
    </div>
  );
}
