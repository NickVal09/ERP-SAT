import { EmptyRow, PageHeader, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { TalkForm } from "@/components/ssoma/records-forms";
import { todayInLima } from "@/lib/quotes/new-quote";
import { SHIFT_LABEL } from "@/lib/ssoma/catalog";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { employeeOptions, talkList, workOrderOptions } from "@/server/ssoma/ssoma.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Charlas de 5 minutos" };

export default async function TalksPage({ searchParams }: { searchParams: Promise<{ ot?: string; fecha?: string; turno?: string }> }) {
  const sp = await searchParams;
  const user = (await getCurrentUser())!;
  const today = todayInLima();
  const date = sp.fecha && /^\d{4}-\d{2}-\d{2}$/.test(sp.fecha) ? sp.fecha : today;
  const wos = await workOrderOptions(user);
  const [rows, employees] = await Promise.all([talkList(user, { workOrderId: sp.ot }), employeeOptions(date, wos.map((w) => w.id))]);
  const canCreate = hasPermission(user, "ssoma", "CREATE");

  return (
    <div className="space-y-5">
      <PageHeader title="Charlas de 5 minutos" subtitle="Registro diario por OT y turno (tema y asistentes). Sin charla registrada el parte diario no se envía ni se aprueba." />
      {canCreate && (
        <Section title="Registrar charla">
          <TalkForm
            workOrders={wos}
            employees={employees}
            userName={user.name ?? ""}
            defaults={{ workOrderId: wos.some((w) => w.id === sp.ot) ? sp.ot : undefined, date, shift: sp.turno === "NOCHE" ? "NOCHE" : "DIA" }}
          />
        </Section>
      )}
      <Section title="Charlas registradas">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[820px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Fecha</th>
                <th className={TH}>OT</th>
                <th className={TH}>Tema</th>
                <th className={TH}>Expositor</th>
                <th className={TH}>Asistentes</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.length === 0 && <EmptyRow colSpan={5}>Sin charlas registradas.</EmptyRow>}
              {rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className={TD}>
                    {fmt.date(r.talkDate)} <span className="text-xs text-muted-foreground">{SHIFT_LABEL[r.shift]}</span>
                  </td>
                  <td className={cn(TD, "font-mono")}>{r.workOrder}</td>
                  <td className={TD}>
                    {r.topic}
                    <span className="block text-xs text-muted-foreground">
                      {r.durationMin} min{r.notes ? ` · ${r.notes}` : ""}
                    </span>
                  </td>
                  <td className={TD}>{r.speaker}</td>
                  <td className={TD}>
                    <details>
                      <summary className="cursor-pointer">{r.attendeeCount}</summary>
                      <ul className="mt-1 text-xs text-muted-foreground">
                        {r.attendees.map((a) => (
                          <li key={a.id}>
                            {a.name} · {a.dni}
                          </li>
                        ))}
                      </ul>
                    </details>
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
