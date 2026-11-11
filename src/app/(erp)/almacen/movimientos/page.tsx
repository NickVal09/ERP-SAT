import Link from "next/link";
import { notFound } from "next/navigation";
import type { MovementType } from "@prisma/client";
import { EmptyRow, NUM, PageHeader, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { MovementForms } from "@/components/inventory/movement-forms";
import { selectClass } from "@/components/masters/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MOVEMENT_TYPE_LABEL } from "@/lib/labels";
import { MOVEMENT_TYPES, isInbound } from "@/lib/inventory/valuation";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadMovements } from "@/server/inventory/inventory.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Movimientos de almacén" };

export default async function MovimientosPage({ searchParams }: { searchParams: Promise<{ almacen?: string; tipo?: string }> }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "inventory", "VIEW")) notFound();
  const sp = await searchParams;
  const type = (MOVEMENT_TYPES as readonly string[]).includes(sp.tipo ?? "") ? (sp.tipo as MovementType) : undefined;
  const filters = { warehouseId: sp.almacen || undefined, type };
  const data = await loadMovements(filters);
  const mayTransfer = hasPermission(user, "inventory", "CREATE");
  const mayAdjust = hasPermission(user, "inventory", "UPDATE");
  const showWo = hasPermission(user, "work_order", "VIEW");

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-10">
      <PageHeader
        back={{ href: "/almacen", label: "Almacén" }}
        title="Movimientos de almacén"
        subtitle="Kardex de todos los materiales. Los movimientos no se editan ni se borran: se corrigen con una devolución, transferencia o ajuste."
      />

      {(mayTransfer || mayAdjust) && (
        <Section title="Registrar movimiento">
          {data.warehouses.length === 0 ? (
            <p className="text-sm text-muted-foreground">Primero cree un almacén en la página de Almacén.</p>
          ) : (
            <MovementForms warehouses={data.warehouses} materials={data.materials} stock={data.stock} mayTransfer={mayTransfer && data.warehouses.length > 1} mayAdjust={mayAdjust} />
          )}
          {mayTransfer && !mayAdjust && data.warehouses.length < 2 && <p className="text-xs text-muted-foreground">Las transferencias requieren al menos dos almacenes activos.</p>}
        </Section>
      )}

      <Section title="Últimos 200 movimientos">
        <form method="get" className="flex flex-wrap items-end gap-2 rounded-lg border bg-card p-3">
          <label className="space-y-1 text-xs font-medium text-muted-foreground">
            Almacén
            <select name="almacen" defaultValue={filters.warehouseId ?? ""} className={`${selectClass} min-w-48`}>
              <option value="">Todos</option>
              {data.warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} · {w.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs font-medium text-muted-foreground">
            Tipo
            <select name="tipo" defaultValue={type ?? ""} className={`${selectClass} min-w-48`}>
              <option value="">Todos</option>
              {MOVEMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {MOVEMENT_TYPE_LABEL[t] ?? t}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="brand" size="sm" className="h-9">
            Filtrar
          </Button>
          {(filters.warehouseId || type) && (
            <Button asChild variant="ghost" size="sm" className="h-9">
              <Link href="/almacen/movimientos">Limpiar</Link>
            </Button>
          )}
        </form>

        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[1080px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Fecha</th>
                <th className={TH}>Documento</th>
                <th className={TH}>Tipo</th>
                <th className={TH}>Almacén</th>
                <th className={TH}>Material</th>
                <th className={`${TH} text-right`}>Cantidad</th>
                <th className={`${TH} text-right`}>Costo unit.</th>
                <th className={`${TH} text-right`}>Total (S/)</th>
                <th className={TH}>OT</th>
                <th className={TH}>Usuario</th>
              </tr>
            </thead>
            <tbody>
              {data.movements.map((m) => (
                <tr key={m.id} className="border-t hover:bg-accent/50">
                  <td className={`${TD} whitespace-nowrap`}>{fmt.dateTime(m.movedAt)}</td>
                  <td className={`${TD} font-mono text-xs`} title={m.notes ?? undefined}>
                    {m.documentRef ?? "—"}
                  </td>
                  <td className={TD}>
                    <Badge variant={isInbound(m.type) ? "success" : "outline"}>{MOVEMENT_TYPE_LABEL[m.type] ?? m.type}</Badge>
                  </td>
                  <td className={`${TD} font-mono text-xs`}>{m.warehouse}</td>
                  <td className={TD}>
                    <Link href={`/almacen/kardex/${m.resourceId}`} className="hover:underline">
                      <span className="font-mono text-xs">{m.code}</span> {m.name}
                    </Link>
                  </td>
                  <td className={cn(NUM, m.quantity < 0 ? "text-destructive" : "text-emerald-700 dark:text-emerald-300")}>
                    {m.quantity > 0 ? "+" : ""}
                    {fmt.qty(m.quantity)} <span className="text-xs text-muted-foreground">{m.unit}</span>
                  </td>
                  <td className={NUM}>{fmt.money(m.unitCost)}</td>
                  <td className={NUM}>{fmt.money(m.total)}</td>
                  <td className={`${TD} whitespace-nowrap font-mono text-xs`}>
                    {m.workOrder ? (
                      showWo ? (
                        <Link href={`/operaciones/${m.workOrder.id}`} className="hover:underline">
                          {m.workOrder.number}
                        </Link>
                      ) : (
                        m.workOrder.number
                      )
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className={`${TD} text-muted-foreground`}>{m.user}</td>
                </tr>
              ))}
              {data.movements.length === 0 && <EmptyRow colSpan={10}>Sin movimientos registrados.</EmptyRow>}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
