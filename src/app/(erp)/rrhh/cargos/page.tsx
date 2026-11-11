import { PageHeader } from "@/components/erp/page-parts";
import { JobTitleEditor } from "@/components/hr/job-title-editor";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadEmployeeForm } from "@/server/hr/hr.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cargos" };

export default async function CargosPage() {
  const user = (await getCurrentUser())!;
  const { jobTitles, laborResources } = await loadEmployeeForm();
  return (
    <div className="space-y-4">
      <PageHeader
        title="Cargos y especialidades"
        subtitle="Cada cargo se vincula a un recurso de mano de obra del maestro: su tarifa costea las HH del parte diario y su consumo en los APU da el Req. Personal (HH) de cada OT."
      />
      <JobTitleEditor jobTitles={jobTitles} laborResources={laborResources} canEdit={hasPermission(user, "hr", "UPDATE")} />
    </div>
  );
}
