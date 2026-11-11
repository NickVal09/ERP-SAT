import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/erp/page-parts";
import { DailyLogForm } from "@/components/operations/daily-log-form";
import { Badge } from "@/components/ui/badge";
import { DAILY_LOG_STATUS_LABEL } from "@/lib/labels";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { loadDailyLogForm } from "@/server/operations/operations.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Modificar parte diario" };

/**
 * Modificar un parte no aprobado (borrador, enviado u observado): quien lo
 * registró, el supervisor o el residente de la OT, o un administrador.
 */
export default async function EditDailyLogPage({ params }: { params: Promise<{ dailyLogId: string }> }) {
  const { dailyLogId } = await params;
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "daily_log", "UPDATE")) notFound();
  const head = await prisma.dailyWorkLog.findUnique({ where: { id: dailyLogId }, select: { workOrderId: true } });
  if (!head) notFound();
  const data = await loadDailyLogForm(head.workOrderId, user, dailyLogId);
  if (!data?.log) notFound();
  if (!data.log.editable) redirect(`/operaciones/partes/${dailyLogId}`);
  const { workOrder: wo } = data;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHeader
        back={{ href: `/operaciones/partes/${dailyLogId}`, label: `Volver al parte ${data.log.number ?? ""}` }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            Modificar parte <span className="font-mono">{data.log.number}</span> · <span className="font-mono">{wo.number}</span>
            <Badge variant={data.log.status === "BORRADOR" ? "secondary" : "warning"}>{DAILY_LOG_STATUS_LABEL[data.log.status] ?? data.log.status}</Badge>
          </span>
        }
        subtitle={`Informe diario de campo · ${wo.title}${wo.quote ? ` · ${wo.quote}` : ""}`}
      />
      <DailyLogForm data={data} />
    </div>
  );
}
