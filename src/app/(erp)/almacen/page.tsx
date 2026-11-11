import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftRight, BookOpen, FileSpreadsheet, PackageCheck, Truck, Wrench } from "lucide-react";
import { EmptyRow, NUM, PageHeader, Section, StatCard, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { NewWarehouseForm } from "@/components/inventory/new-warehouse-form";
import { selectClass } from "@/components/masters/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WAREHOUSE_TYPE_LABEL } from "@/lib/labels";
import { fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadStockOverview } from "@/server/inventory/inventory.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Almacén" };

const MAX_ROWS = 500;

export default async function AlmacenPage({ searchParams }: { searchParams: Promise<{ almacen?: string; q?: string; alertas?: string }> }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "inventory", "VIEW")) notFound();
  const sp = await searchParams;
  const filters = { warehouseId: sp.almacen || undefined, q: sp.q?.slice(0, 80) || undefined, alerts: sp.alertas === "1" };
  const { rows, kpis, warehouses } = await loadStockOverview(filters);
  const mayCreate = hasPermission(user, "inventory", "CREATE");
  const selected = warehouses.find((w) => w.id === filters.warehouseId);
  const shown = rows.slice(0, MAX_ROWS);

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-10">
      <PageHeader
        title="Almacén"
        subtitle="Stock físico, reservado para órdenes de trabajo y disponible, valorizado a costo promedio."
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/almacen/equipos">
                <Wrench /> Equipos
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/almacen/despachos">
                <Truck /> Despachos a obra
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/almacen/recepciones">
                <PackageCheck /> Recepciones
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/almacen/movimientos">
                <ArrowLeftRight /> Movimientos
              </Link>
            </Button>
            {mayCreate && (
              <Button asChild variant="outline" size="sm">
                <Link href="/almacen/importar">
                  <FileSpreadsheet /> Importar Excel
                </Link>
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Valor del inventario" value={fmt.currency(kpis.value)} hint={selected ? `${selected.code} · ${selected.name}` : "Todos los almacenes"} />
        <StatCard label="Ítems con stock" value={kpis.withStock} hint="Materiales con saldo físico" />
        <StatCard label="Alertas de stock" value={kpis.alerts} tone={kpis.alerts > 0 ? "warn" : "good"} hint="Disponible bajo el stock mínimo" />
        <StatCard label="Reservado para OTs" value={fmt.currency(kpis.reservedValue)} hint={`${kpis.reservations} reserva(s) activa(s)`} />
      </div>

      <Section title="Stock por material">
        <form method="get" className="flex flex-wrap items-end gap-2 rounded-lg border bg-card p-3">
          <label className="space-y-1 text-xs font-medium text-muted-foreground">
            Almacén
            <select name="almacen" defaultValue={filters.warehouseId ?? ""} className={`${selectClass} min-w-48`}>
              <option value="">Todos los almacenes</option>
              {warehouses
                .filter((w) => w.isActive)
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name}
                  </option>
                ))}
            </select>
          </label>
          <label className="min-w-56 flex-1 space-y-1 text-xs font-medium text-muted-foreground">
            Buscar
            <Input name="q" defaultValue={filters.q ?? ""} placeholder="Código o descripción del material" />
          </label>
          <label className="flex h-9 items-center gap-2 text-sm">
            <input type="checkbox" name="alertas" value="1" defaultChecked={filters.alerts} className="size-4 accent-brand-blue" /> Solo alertas
          </label>
          <Button type="submit" variant="brand" size="sm" className="h-9">
            Filtrar
          </Button>
          {(filters.warehouseId || filters.q || filters.alerts) && (
            <Button asChild variant="ghost" size="sm" className="h-9">
              <Link href="/almacen">Limpiar</Link>
            </Button>
          )}
        </form>

        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[900px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Código</th>
                <th className={TH}>Material</th>
                <th className={TH}>Und</th>
                <th className={`${TH} text-right`}>Físico</th>
                <th className={`${TH} text-right`}>Reservado</th>
                <th className={`${TH} text-right`}>Disponible</th>
                <th className={`${TH} text-right`}>Stock mín.</th>
                <th className={`${TH} text-right`}>Costo prom.</th>
                <th className={`${TH} text-right`}>Valor</th>
                <th className={TH}>
                  <span className="sr-only">Kardex</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.resourceId} className="border-t hover:bg-accent/50">
                  <td className={`${TD} whitespace-nowrap font-mono text-xs`}>{r.code}</td>
                  <td className={TD}>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>{r.name}</span>
                      {r.alert === "SIN_STOCK" && <Badge variant="destructive">Sin stock</Badge>}
                      {r.alert === "BAJO_MINIMO" && <Badge variant="warning">Bajo mínimo</Badge>}
                    </div>
                    {!filters.warehouseId && r.warehouses > 1 && <p className="text-xs text-muted-foreground">En {r.warehouses} almacenes</p>}
                  </td>
                  <td className={`${TD} text-muted-foreground`}>{r.unit}</td>
                  <td className={NUM}>{fmt.qty(r.physical)}</td>
                  <td className={`${NUM} text-muted-foreground`}>{r.reserved > 0 ? fmt.qty(r.reserved) : "—"}</td>
                  <td className={`${NUM} font-semibold`}>{fmt.qty(r.available)}</td>
                  <td className={`${NUM} text-muted-foreground`}>{r.minStock > 0 ? fmt.qty(r.minStock) : "—"}</td>
                  <td className={NUM}>{fmt.money(r.avgCost)}</td>
                  <td className={NUM}>{fmt.money(r.value)}</td>
                  <td className={TD}>
                    <Link
                      href={`/almacen/kardex/${r.resourceId}${filters.warehouseId ? `?almacen=${filters.warehouseId}` : ""}`}
                      className="inline-flex items-center gap-1 text-xs text-brand-blue hover:underline"
                    >
                      <BookOpen className="size-3.5" aria-hidden /> Kardex
                    </Link>
                  </td>
                </tr>
              ))}
              {shown.length === 0 && (
                <EmptyRow colSpan={10}>
                  {filters.alerts ? "Ningún material está bajo su stock mínimo." : filters.q ? "Ningún material coincide con la búsqueda." : "Aún no hay stock. Registre una recepción de compra o un ajuste de inventario."}
                </EmptyRow>
              )}
            </tbody>
          </table>
        </div>
        {rows.length > MAX_ROWS && <p className="text-xs text-muted-foreground">Se muestran {MAX_ROWS} de {rows.length} materiales; use la búsqueda para acotar.</p>}
      </Section>

      <Section title="Almacenes">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[640px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Código</th>
                <th className={TH}>Nombre</th>
                <th className={TH}>Tipo</th>
                <th className={TH}>Dirección</th>
                <th className={`${TH} text-right`}>Ítems</th>
                <th className={`${TH} text-right`}>Valor</th>
              </tr>
            </thead>
            <tbody>
              {warehouses.map((w) => (
                <tr key={w.id} className={`border-t ${w.isActive ? "" : "text-muted-foreground"}`}>
                  <td className={`${TD} font-mono text-xs`}>
                    <Link href={`/almacen?almacen=${w.id}`} className="hover:underline">
                      {w.code}
                    </Link>
                  </td>
                  <td className={TD}>
                    {w.name}
                    {!w.isActive && <span className="ml-1 text-xs">(inactivo)</span>}
                    {w.workOrder && <p className="text-xs text-muted-foreground">Asociado a {w.workOrder}</p>}
                  </td>
                  <td className={TD}>
                    <Badge variant="outline">{WAREHOUSE_TYPE_LABEL[w.type] ?? w.type}</Badge>
                  </td>
                  <td className={`${TD} text-muted-foreground`}>{w.address ?? "—"}</td>
                  <td className={NUM}>{w.items}</td>
                  <td className={NUM}>{fmt.money(w.value)}</td>
                </tr>
              ))}
              {warehouses.length === 0 && <EmptyRow colSpan={6}>No hay almacenes registrados.</EmptyRow>}
            </tbody>
          </table>
        </div>
        {mayCreate && <NewWarehouseForm />}
      </Section>
    </div>
  );
}
