import Link from "next/link";
import { EmptyRow, PageHeader, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { ColorCodeEditor, InspectionForm } from "@/components/ssoma/records-forms";
import { EQUIPMENT_STATUS_CLASS, EQUIPMENT_STATUS_LABEL, type EquipmentStatusCode } from "@/lib/inventory/equipment";
import { todayInLima } from "@/lib/quotes/new-quote";
import { MONTH_NAMES, periodOf } from "@/lib/ssoma/catalog";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { inspectionData } from "@/server/ssoma/ssoma.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Inspecciones pre-uso" };

export default async function InspectionsPage({ searchParams }: { searchParams: Promise<{ equipo?: string }> }) {
  const sp = await searchParams;
  const user = (await getCurrentUser())!;
  const today = todayInLima();
  const period = periodOf(today);
  const data = await inspectionData(period);
  const month = MONTH_NAMES[Number(period.slice(5, 7)) - 1]!.toLowerCase();
  const pending = data.equipment.filter((e) => !e.inspection && e.status !== "EN_MANTENIMIENTO").length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Inspección pre-uso de equipos y herramientas"
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            Cinta de {month}:
            <span className="inline-block size-4 rounded-sm border align-middle" style={{ backgroundColor: data.color.hex }} aria-hidden />
            <strong>{data.color.name}</strong> · {pending} equipo(s) sin inspección este mes. Lo NO APTO queda en mantenimiento y Almacén no lo despacha.
          </span>
        }
      />
      {hasPermission(user, "ssoma", "CREATE") && (
        <Section title="Registrar inspección">
          <InspectionForm
            equipment={data.equipment.map((e) => ({ resourceId: e.resourceId, code: e.code, name: e.name, status: e.status, serial: e.serial }))}
            today={today}
            code={data.code}
            defaultResourceId={data.equipment.some((e) => e.resourceId === sp.equipo) ? sp.equipo : undefined}
          />
        </Section>
      )}
      <Section title={`Estado de ${month}`}>
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[760px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Equipo</th>
                <th className={TH}>Estado</th>
                <th className={TH}>En obra</th>
                <th className={TH}>Inspección del mes</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.equipment.length === 0 && <EmptyRow colSpan={4}>No hay equipos con ficha.</EmptyRow>}
              {data.equipment.map((e) => (
                <tr key={e.resourceId}>
                  <td className={TD}>
                    <Link className="font-mono text-brand-blue hover:underline" href={`/almacen/equipos/${e.resourceId}`}>
                      {e.code}
                    </Link>{" "}
                    {e.name}
                  </td>
                  <td className={TD}>
                    <span className={cn("rounded-full border px-2 py-0.5 text-xs font-medium", EQUIPMENT_STATUS_CLASS[e.status as EquipmentStatusCode])}>
                      {EQUIPMENT_STATUS_LABEL[e.status as EquipmentStatusCode] ?? e.status}
                    </span>
                  </td>
                  <td className={cn(TD, "font-mono")}>{e.workOrder ?? "—"}</td>
                  <td className={cn(TD, !e.inspection ? "text-amber-700 dark:text-amber-300" : e.inspection.result === "APTO" ? "text-emerald-700 dark:text-emerald-300" : "font-medium text-destructive")}>
                    {e.inspection ? `${e.inspection.result === "APTO" ? "Apto" : "No apto"} · ${e.inspection.color} · ${fmt.date(e.inspection.date)}` : "Pendiente"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="Historial reciente">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[820px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Fecha</th>
                <th className={TH}>Equipo</th>
                <th className={TH}>Cinta</th>
                <th className={TH}>Resultado</th>
                <th className={TH}>Fallas / observaciones</th>
                <th className={TH}>Inspector</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.history.length === 0 && <EmptyRow colSpan={6}>Sin inspecciones registradas.</EmptyRow>}
              {data.history.map((h) => (
                <tr key={h.id}>
                  <td className={TD}>{fmt.date(h.date)}</td>
                  <td className={TD}>
                    <span className="font-mono">{h.code}</span> {h.name}
                  </td>
                  <td className={TD}>{h.color}</td>
                  <td className={cn(TD, h.result === "APTO" ? "text-emerald-700 dark:text-emerald-300" : "font-medium text-destructive")}>{h.result === "APTO" ? "Apto" : "No apto"}</td>
                  <td className={cn(TD, "text-xs")}>{[h.failed.join("; "), h.notes].filter(Boolean).join(" — ") || "—"}</td>
                  <td className={TD}>{h.inspector}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="Código de colores por mes">
        <ColorCodeEditor code={data.code} canEdit={hasPermission(user, "ssoma", "UPDATE")} />
      </Section>
    </div>
  );
}
