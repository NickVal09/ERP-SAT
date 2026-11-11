import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyRow, NUM, PageHeader, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { ImportInventory } from "@/components/inventory/import-inventory";
import { fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { listRecentImports } from "@/server/inventory/import.service";
import { listWarehouses } from "@/server/inventory/inventory.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Importar inventario" };

export default async function ImportarInventarioPage() {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "inventory", "VIEW")) notFound();
  const [warehouses, history] = await Promise.all([listWarehouses(true), listRecentImports(10)]);
  const canImport = hasPermission(user, "inventory", "CREATE");
  const canAdjust = hasPermission(user, "inventory", "UPDATE");

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-10">
      <PageHeader
        title="Importar inventario"
        subtitle="Carga del Excel institucional de inventario: materiales con su saldo inicial en el kardex y equipos con su ficha, en el almacén que elija."
        back={{ href: "/almacen", label: "Almacén" }}
      />

      <ImportInventory warehouses={warehouses.map((w) => ({ id: w.id, code: w.code, name: w.name }))} canImport={canImport} canAdjust={canAdjust} />

      <Section title="Importaciones registradas">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[760px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>N°</th>
                <th className={TH}>Fecha</th>
                <th className={TH}>Almacén</th>
                <th className={TH}>Archivo</th>
                <th className={`${TH} text-right`}>Filas</th>
                <th className={`${TH} text-right`}>Ítems nuevos</th>
                <th className={`${TH} text-right`}>Movimientos</th>
                <th className={TH}>Usuario</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id} className="border-t">
                  <td className={`${TD} whitespace-nowrap font-mono text-xs`}>
                    <Link href={`/almacen/movimientos?almacen=${h.warehouseId}`} className="hover:underline" title="Movimientos del almacén">
                      {h.number}
                    </Link>
                  </td>
                  <td className={`${TD} whitespace-nowrap`}>{fmt.dateTime(h.createdAt)}</td>
                  <td className={`${TD} font-mono text-xs`}>{h.warehouse}</td>
                  <td className={`${TD} max-w-72 truncate`} title={h.fileName}>
                    {h.fileName}
                  </td>
                  <td className={NUM}>{h.rows}</td>
                  <td className={NUM}>{h.created}</td>
                  <td className={NUM}>{h.movements}</td>
                  <td className={TD}>{h.user ?? "—"}</td>
                </tr>
              ))}
              {history.length === 0 && <EmptyRow colSpan={8}>Aún no se ha importado ningún inventario.</EmptyRow>}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
