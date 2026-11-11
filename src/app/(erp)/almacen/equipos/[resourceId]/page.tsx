import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen, Calculator } from "lucide-react";
import { EmptyRow, PageHeader, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { EquipmentDispatch } from "@/components/inventory/equipment-dispatch";
import { EquipmentForm } from "@/components/inventory/equipment-form";
import { Button } from "@/components/ui/button";
import { EQUIPMENT_STATUS_CLASS, EQUIPMENT_STATUS_LABEL } from "@/lib/inventory/equipment";
import { OWNERSHIP_LABEL } from "@/lib/labels";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { equipmentSafety, getEquipment } from "@/server/inventory/equipment.queries";
import { todayInLima } from "@/lib/quotes/new-quote";
import { colorFor, MONTH_NAMES, periodOf } from "@/lib/ssoma/catalog";
import { colorCode } from "@/server/ssoma/ssoma.queries";
import { saveEquipmentFieldAction } from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ resourceId: string }> }) {
  const eq = await getEquipment((await params).resourceId);
  return { title: eq ? `${eq.code} · Equipo` : "Equipo" };
}

export default async function EquipoPage({ params }: { params: Promise<{ resourceId: string }> }) {
  const user = await getCurrentUser();
  if (!user || (!hasPermission(user, "inventory", "VIEW") && !hasPermission(user, "resource", "VIEW"))) notFound();
  const eq = await getEquipment((await params).resourceId);
  if (!eq) notFound();
  const canEdit = hasPermission(user, "inventory", "UPDATE");
  const period = periodOf(todayInLima());
  const [safety, code] = await Promise.all([equipmentSafety(eq.resourceId, period), colorCode()]);
  const canSeeSafety = hasPermission(user, "inventory", "VIEW") || hasPermission(user, "ssoma", "VIEW");

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-10">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{eq.code}</span> {eq.name}
            <span className={cn("rounded-full border px-2 py-0.5 text-xs font-medium", EQUIPMENT_STATUS_CLASS[eq.status])}>{EQUIPMENT_STATUS_LABEL[eq.status]}</span>
          </span>
        }
        subtitle={`${OWNERSHIP_LABEL[eq.ownership] ?? eq.ownership} · tarifa ${eq.unit.startsWith("%") ? (eq.rate > 0 ? `${fmt.pct(eq.rate)} de la mano de obra` : "% de la mano de obra (se fija en cada APU)") : `S/ ${fmt.money(eq.rate)} por ${eq.unit}`}${eq.capacity ? ` · ${eq.capacity}` : ""}`}
        back={{ href: "/almacen/equipos", label: "Equipos y herramientas" }}
        actions={
          <>
            {hasPermission(user, "resource", "VIEW") && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/maestros/recursos/${eq.resourceId}`} title="Costo de posesión, operación y tarifa por hora-máquina">
                  <Calculator /> Costo y tarifa
                </Link>
              </Button>
            )}
            {hasPermission(user, "inventory", "VIEW") && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/almacen/kardex/${eq.resourceId}`}>
                  <BookOpen /> Kardex
                </Link>
              </Button>
            )}
          </>
        }
      />
      <Section title="Ficha del equipo">
        <EquipmentForm
          value={{
            resourceId: eq.resourceId,
            code: eq.code,
            name: eq.name,
            status: eq.status,
            serialNumber: eq.serialNumber,
            brand: eq.brand,
            model: eq.model,
            hourMeter: eq.hourMeter,
            imageUrl: eq.imageUrl,
            plateImageUrl: eq.plateImageUrl,
          }}
          readOnly={!canEdit}
          saveAction={saveEquipmentFieldAction}
        />
        {!canEdit && <p className="text-xs text-muted-foreground">Solo lectura: editar la ficha requiere el permiso Almacén › Editar.</p>}
      </Section>
      {safety && canSeeSafety && !eq.unit.startsWith("%") && (
        <Section title="Despacho a obra e inspección pre-uso">
          <EquipmentDispatch
            data={{
              resourceId: eq.resourceId,
              status: safety.status,
              workOrder: safety.workOrder,
              current: safety.current,
              monthColor: colorFor(period, code),
              monthLabel: `${MONTH_NAMES[Number(period.slice(5, 7)) - 1]!.toLowerCase()} ${period.slice(0, 4)}`,
              workOrders: safety.workOrders,
            }}
            canDispatch={canEdit}
            canInspect={hasPermission(user, "ssoma", "CREATE")}
          />
          <div className="overflow-auto rounded-md border">
            <table className="w-full min-w-[640px] text-sm">
              <thead className={TABLE_HEAD}>
                <tr>
                  <th className={TH}>Fecha</th>
                  <th className={TH}>Cinta</th>
                  <th className={TH}>Resultado</th>
                  <th className={TH}>Observaciones</th>
                  <th className={TH}>Inspector</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {safety.inspections.length === 0 && <EmptyRow colSpan={5}>Sin inspecciones pre-uso registradas.</EmptyRow>}
                {safety.inspections.map((i) => (
                  <tr key={i.id}>
                    <td className={TD}>{fmt.date(i.date)}</td>
                    <td className={TD}>{i.color}</td>
                    <td className={cn(TD, i.result === "APTO" ? "text-emerald-700 dark:text-emerald-300" : "font-medium text-destructive")}>{i.result === "APTO" ? "Apto" : "No apto"}</td>
                    <td className={TD}>{i.notes ?? "—"}</td>
                    <td className={TD}>{i.inspector}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}
    </div>
  );
}
