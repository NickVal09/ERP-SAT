import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen, Plus } from "lucide-react";
import { EmptyRow, NUM, PageHeader, Section, StatCard, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { PhotoThumb } from "@/components/inventory/equipment-photo";
import { selectClass } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EQUIPMENT_STATUS_CLASS, EQUIPMENT_STATUS_LABEL, EQUIPMENT_STATUSES } from "@/lib/inventory/equipment";
import { OWNERSHIP_LABEL } from "@/lib/labels";
import { CATEGORY_SLUG } from "@/lib/masters/category-style";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { listEquipment } from "@/server/inventory/equipment.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Equipos y herramientas" };

type SP = Promise<{ q?: string; estado?: string; propiedad?: string }>;

export default async function EquiposPage({ searchParams }: { searchParams: SP }) {
  const user = await getCurrentUser();
  if (!user || (!hasPermission(user, "inventory", "VIEW") && !hasPermission(user, "resource", "VIEW"))) notFound();
  const sp = await searchParams;
  const filters = { q: sp.q?.slice(0, 80), status: sp.estado, ownership: sp.propiedad };
  const { rows, counts } = await listEquipment(filters);
  const canCreate = hasPermission(user, "resource", "CREATE");
  // Comercial ve el catálogo (Recursos › Ver) pero no Almacén: sin enlaces que terminen en 404
  const canInventory = hasPermission(user, "inventory", "VIEW");
  const filtered = !!(filters.q || filters.status || filters.ownership);

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-10">
      <PageHeader
        title="Equipos y herramientas"
        subtitle="Equipos propios y alquilados: estado operativo, serie, horómetro, tarifa por hora-máquina y fotos de la ficha."
        back={canInventory ? { href: "/almacen", label: "Almacén" } : { href: "/maestros/recursos", label: "Recursos" }}
        actions={
          canCreate && (
            <Button asChild variant="brand" size="sm">
              <Link href={`/maestros/recursos/nuevo?categoria=${CATEGORY_SLUG.EQUIPO_HERRAMIENTA}`}>
                <Plus /> Nuevo equipo
              </Link>
            </Button>
          )
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {EQUIPMENT_STATUSES.map((s) => (
          <Link key={s} href={`/almacen/equipos?estado=${s}`} className="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-blue">
            <StatCard label={EQUIPMENT_STATUS_LABEL[s]} value={counts[s]} tone={s === "EN_MANTENIMIENTO" && counts[s] > 0 ? "warn" : "default"} hint="equipos" />
          </Link>
        ))}
      </div>

      <Section title="Catálogo de equipos">
        <form method="get" className="flex flex-wrap items-end gap-2 rounded-lg border bg-card p-3">
          <label className="min-w-56 flex-1 space-y-1 text-xs font-medium text-muted-foreground">
            Buscar
            <Input name="q" defaultValue={filters.q ?? ""} placeholder="Código, descripción, marca o N° de serie" />
          </label>
          <label className="space-y-1 text-xs font-medium text-muted-foreground">
            Estado
            <select name="estado" defaultValue={filters.status ?? ""} className={`${selectClass} min-w-44`}>
              <option value="">Todos</option>
              {EQUIPMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {EQUIPMENT_STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs font-medium text-muted-foreground">
            Propiedad
            <select name="propiedad" defaultValue={filters.ownership ?? ""} className={`${selectClass} min-w-44`}>
              <option value="">Todas</option>
              {Object.entries(OWNERSHIP_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="brand" size="sm" className="h-9">
            Filtrar
          </Button>
          {filtered && (
            <Button asChild variant="ghost" size="sm" className="h-9">
              <Link href="/almacen/equipos">Limpiar</Link>
            </Button>
          )}
        </form>

        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[1000px] text-sm">
            <thead className={cn(TABLE_HEAD, "sticky top-0 z-10")}>
              <tr>
                <th className={cn(TH, "w-16")}>Foto</th>
                <th className={TH}>Código</th>
                <th className={TH}>Equipo</th>
                <th className={TH}>Propiedad</th>
                <th className={TH}>Marca / modelo</th>
                <th className={TH}>N° de serie</th>
                <th className={`${TH} text-right`}>Horómetro</th>
                <th className={`${TH} text-right`}>Tarifa</th>
                <th className={TH}>Estado</th>
                <th className={TH}>
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.resourceId} className={cn("border-t hover:bg-accent/50", !r.isActive && "opacity-60")}>
                  <td className="px-3 py-1.5">
                    <PhotoThumb src={r.imageUrl} alt={`${r.code} ${r.name}`} caption={`${r.code} · ${r.name}`} />
                  </td>
                  <td className={`${TD} whitespace-nowrap font-mono text-xs`}>{r.code}</td>
                  <td className={TD}>
                    <Link href={`/almacen/equipos/${r.resourceId}`} className="font-medium hover:underline">
                      {r.name}
                    </Link>
                    {r.capacity && <p className="text-xs text-muted-foreground">{r.capacity}</p>}
                  </td>
                  <td className={TD}>{OWNERSHIP_LABEL[r.ownership] ?? r.ownership}</td>
                  <td className={TD}>{[r.brand, r.model].filter(Boolean).join(" · ") || <span className="text-muted-foreground">—</span>}</td>
                  <td className={`${TD} font-mono text-xs`}>{r.serialNumber ?? <span className="text-muted-foreground">—</span>}</td>
                  <td className={NUM}>{r.hourMeter == null ? "—" : `${r.hourMeter.toLocaleString("es-PE", { maximumFractionDigits: 1 })} h`}</td>
                  <td className={NUM}>{r.unit.startsWith("%") ? (r.rate > 0 ? `${fmt.pct(r.rate)} MO` : "% de MO (en el APU)") : `S/ ${fmt.money(r.rate)} /${r.unit}`}</td>
                  <td className={TD}>
                    <span className={cn("inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium", EQUIPMENT_STATUS_CLASS[r.status])}>
                      {EQUIPMENT_STATUS_LABEL[r.status]}
                    </span>
                  </td>
                  <td className={`${TD} whitespace-nowrap`}>
                    <Link href={`/almacen/equipos/${r.resourceId}`} className="mr-3 text-xs text-brand-blue hover:underline">
                      Ficha
                    </Link>
                    {canInventory && (
                      <Link href={`/almacen/kardex/${r.resourceId}`} className="inline-flex items-center gap-1 text-xs text-brand-blue hover:underline">
                        <BookOpen className="size-3.5" aria-hidden /> Kardex
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <EmptyRow colSpan={10}>{filtered ? "Ningún equipo coincide con el filtro." : "Aún no hay equipos registrados."}</EmptyRow>}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
