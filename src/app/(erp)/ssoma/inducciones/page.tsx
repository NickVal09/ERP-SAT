import { EmptyRow, PageHeader, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { InductionForm } from "@/components/ssoma/records-forms";
import { todayInLima } from "@/lib/quotes/new-quote";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { employeeOptions, inductionList } from "@/server/ssoma/ssoma.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Inducciones" };

export default async function InductionsPage() {
  const user = (await getCurrentUser())!;
  const today = todayInLima();
  const [rows, employees] = await Promise.all([inductionList(), employeeOptions(today)]);
  const withInduction = new Set(rows.filter((r) => !r.expiresAt || r.expiresAt >= today).map((r) => r.dni));
  const missing = employees.filter((e) => !withInduction.has(e.dni));
  return (
    <div className="space-y-5">
      <PageHeader title="Registro de inducciones de seguridad" subtitle="Inducción SSOMA de ingreso y de cliente; queda en la ficha del trabajador (RR. HH. › capacitaciones)." />
      {missing.length > 0 && (
        <p role="status" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-100">
          {missing.length} trabajador(es) activo(s) sin inducción vigente: {missing.slice(0, 8).map((e) => e.name).join("; ")}
          {missing.length > 8 ? "…" : ""}
        </p>
      )}
      {hasPermission(user, "ssoma", "CREATE") && (
        <Section title="Registrar inducción">
          <InductionForm employees={employees} today={today} />
        </Section>
      )}
      <Section title="Inducciones registradas">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[760px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Fecha</th>
                <th className={TH}>Trabajador</th>
                <th className={TH}>Inducción</th>
                <th className={TH}>Horas</th>
                <th className={TH}>Dictada por</th>
                <th className={TH}>Vence</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.length === 0 && <EmptyRow colSpan={6}>Sin inducciones registradas.</EmptyRow>}
              {rows.map((r) => (
                <tr key={r.id} className={cn(!r.active && "opacity-60")}>
                  <td className={TD}>{fmt.date(r.completedAt)}</td>
                  <td className={TD}>
                    {r.worker}
                    <span className="block text-xs text-muted-foreground">DNI {r.dni}</span>
                  </td>
                  <td className={TD}>{r.name}</td>
                  <td className={TD}>{r.hours ?? "—"}</td>
                  <td className={TD}>{r.provider ?? "—"}</td>
                  <td className={cn(TD, r.expiresAt && r.expiresAt < today && "text-destructive")}>{r.expiresAt ? fmt.date(r.expiresAt) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
