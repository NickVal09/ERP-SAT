import { notFound } from "next/navigation";
import { EmptyRow, NUM, PageHeader, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { ImportPayroll } from "@/components/hr/import-payroll";
import { fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { listRecentPayrollImports } from "@/server/hr/payroll-import.service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Carga masiva de personal" };

export default async function ImportarPersonalPage() {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "hr", "VIEW")) notFound();
  const history = await listRecentPayrollImports(10);
  const canImport = hasPermission(user, "hr", "CREATE");
  const canUpdate = hasPermission(user, "hr", "UPDATE");

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-10">
      <PageHeader
        title="Carga masiva de personal (Excel)"
        subtitle="Alta y actualización de colaboradores desde la planilla mensual (hoja PLANILLA): datos personales, cargo, sueldo, asignación familiar, pensiones y cuenta de haberes. Se cruza por DNI."
        back={{ href: "/rrhh/personal", label: "Personal" }}
      />

      <ImportPayroll canImport={canImport} canUpdate={canUpdate} />

      <Section title="Cargas de personal registradas">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[820px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>N°</th>
                <th className={TH}>Fecha</th>
                <th className={TH}>Archivo</th>
                <th className={TH}>Hoja</th>
                <th className={`${TH} text-right`}>Filas</th>
                <th className={`${TH} text-right`}>Nuevos</th>
                <th className={`${TH} text-right`}>Actualizados</th>
                <th className={`${TH} text-right`}>Cesados</th>
                <th className={TH}>Usuario</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id} className="border-t">
                  <td className={`${TD} whitespace-nowrap font-mono text-xs`}>{h.number}</td>
                  <td className={`${TD} whitespace-nowrap`}>{fmt.dateTime(h.createdAt)}</td>
                  <td className={`${TD} max-w-72 truncate`} title={h.fileName}>
                    {h.fileName}
                  </td>
                  <td className={TD}>{h.sheet}</td>
                  <td className={NUM}>{h.rows}</td>
                  <td className={NUM}>{h.created}</td>
                  <td className={NUM}>{h.updated}</td>
                  <td className={NUM}>{h.ceased}</td>
                  <td className={TD}>{h.user ?? "—"}</td>
                </tr>
              ))}
              {history.length === 0 && <EmptyRow colSpan={9}>Aún no se ha cargado personal desde Excel.</EmptyRow>}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
