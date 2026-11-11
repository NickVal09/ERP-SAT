import Link from "next/link";
import { notFound } from "next/navigation";
import { ClipboardPlus } from "lucide-react";
import { EmptyRow, PageHeader, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { DailyLogForm } from "@/components/operations/daily-log-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WORK_ORDER_STATUS_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadDailyLogForm, loadOpenWorkOrdersForLog } from "@/server/operations/operations.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nuevo parte diario" };

/** Informe diario de campo: sin `?ot=` muestra las OT abiertas del usuario para elegir. */
export default async function NewDailyLogPage({ searchParams }: { searchParams: Promise<{ ot?: string }> }) {
  const { ot } = await searchParams;
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "daily_log", "CREATE")) notFound();

  if (!ot) {
    const orders = await loadOpenWorkOrdersForLog(user);
    return (
      <div className="mx-auto max-w-5xl space-y-5">
        <PageHeader back={{ href: "/operaciones", label: "Operaciones" }} title="Nuevo parte diario" subtitle="Elija la orden de trabajo del informe diario de campo." />
        <Section title="Órdenes de trabajo abiertas">
          <div className="overflow-auto rounded-md border">
            <table className="w-full min-w-[640px] text-sm">
              <thead className={TABLE_HEAD}>
                <tr>
                  <th className={TH}>OT</th>
                  <th className={TH}>Proyecto / cliente</th>
                  <th className={TH}>Estado</th>
                  <th className={TH}>Supervisor</th>
                  <th className={TH}>
                    <span className="sr-only">Acción</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} className="border-t">
                    <td className={cn(TD, "whitespace-nowrap font-mono font-medium")}>{o.number}</td>
                    <td className={TD}>
                      {o.title}
                      {o.client && <p className="text-xs text-muted-foreground">{o.client}</p>}
                    </td>
                    <td className={TD}>
                      <Badge variant="outline">{WORK_ORDER_STATUS_LABEL[o.status] ?? o.status}</Badge>
                    </td>
                    <td className={cn(TD, "text-xs text-muted-foreground")}>{o.supervisor ?? "—"}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Button asChild size="sm" variant="brand">
                        <Link href={`/operaciones/partes/nuevo?ot=${o.id}`}>
                          <ClipboardPlus /> Registrar parte
                        </Link>
                      </Button>
                    </td>
                  </tr>
                ))}
                {orders.length === 0 && <EmptyRow colSpan={5}>No tiene órdenes de trabajo abiertas asignadas.</EmptyRow>}
              </tbody>
            </table>
          </div>
        </Section>
      </div>
    );
  }

  const data = await loadDailyLogForm(ot, user);
  if (!data) notFound();
  const { workOrder: wo } = data;
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHeader
        back={{ href: `/operaciones/${wo.id}`, label: `Volver a la ${wo.number}` }}
        title={
          <>
            Informe diario de campo · <span className="font-mono">{wo.number}</span>
          </>
        }
        subtitle={`${wo.title}${wo.quote ? ` · ${wo.quote}` : ""}${wo.supervisor ? ` · Supervisor: ${wo.supervisor}` : ""}`}
      />
      {wo.open ? (
        <DailyLogForm data={data} />
      ) : (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">
          La {wo.number} está {(WORK_ORDER_STATUS_LABEL[wo.status] ?? wo.status).toLowerCase()}: ya no admite partes diarios.
        </p>
      )}
    </div>
  );
}
