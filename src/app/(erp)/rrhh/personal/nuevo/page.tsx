import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/erp/page-parts";
import { EMPTY_EMPLOYEE, EmployeeForm } from "@/components/hr/employee-form";
import { todayInLima } from "@/lib/quotes/new-quote";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadEmployeeForm } from "@/server/hr/hr.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nuevo colaborador" };

export default async function NewEmployeePage() {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "hr", "CREATE")) notFound();
  const { jobTitles } = await loadEmployeeForm();
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: "/rrhh/personal", label: "Personal" }} title="Alta de colaborador" subtitle="Registre los datos, el cargo y las habilitaciones para campo (SCTR y EMO)." />
      {jobTitles.length === 0 ? (
        <p className="rounded-md border border-dashed p-6 text-sm">
          Primero cree al menos un cargo en{" "}
          <Link className="text-brand-blue hover:underline" href="/rrhh/cargos">
            RR. HH. › Cargos
          </Link>
          .
        </p>
      ) : (
        <EmployeeForm initial={EMPTY_EMPLOYEE} jobTitles={jobTitles} today={todayInLima()} canEdit />
      )}
    </div>
  );
}
