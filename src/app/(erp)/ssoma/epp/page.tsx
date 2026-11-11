import { EmptyRow, PageHeader, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { PpeForm } from "@/components/ssoma/records-forms";
import { todayInLima } from "@/lib/quotes/new-quote";
import { PPE_REASONS } from "@/lib/ssoma/catalog";
import { fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { employeeOptions, ppeList } from "@/server/ssoma/ssoma.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Entrega de EPP" };

export default async function PpePage() {
  const user = (await getCurrentUser())!;
  const today = todayInLima();
  const [rows, employees] = await Promise.all([ppeList(), employeeOptions(today)]);
  return (
    <div className="space-y-5">
      <PageHeader title="Registro de entrega de EPP" subtitle="Cada entrega queda con la firma táctil del trabajador (recibí conforme)." />
      {hasPermission(user, "ssoma", "CREATE") && (
        <Section title="Registrar entrega">
          <PpeForm employees={employees} today={today} />
        </Section>
      )}
      <Section title="Entregas registradas">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[860px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Fecha</th>
                <th className={TH}>Trabajador</th>
                <th className={TH}>EPP</th>
                <th className={TH}>Motivo</th>
                <th className={TH}>Entregó</th>
                <th className={TH}>Firma</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.length === 0 && <EmptyRow colSpan={6}>Sin entregas registradas.</EmptyRow>}
              {rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className={TD}>{fmt.date(r.date)}</td>
                  <td className={TD}>
                    {r.worker}
                    <span className="block text-xs text-muted-foreground">DNI {r.dni}</span>
                  </td>
                  <td className={TD}>
                    <ul className="text-xs">
                      {r.items.map((i, k) => (
                        <li key={k}>
                          {i.qty} × {i.item}
                          {i.size ? ` (talla ${i.size})` : ""}
                        </li>
                      ))}
                    </ul>
                    {r.notes && <span className="text-xs text-muted-foreground">{r.notes}</span>}
                  </td>
                  <td className={TD}>{PPE_REASONS[r.reason] ?? r.reason}</td>
                  <td className={TD}>{r.deliveredBy}</td>
                  <td className={TD}>
                    {r.signature ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.signature} alt={`Firma de ${r.worker}`} className="h-10 rounded bg-white object-contain" />
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
