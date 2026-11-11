import Link from "next/link";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ResourceFilters } from "@/components/masters/resource-filters";
import { RESOURCE_CATEGORIES, type ResourceCategory } from "@/lib/engine/types";
import { CATEGORY_LABEL, CATEGORY_SINGULAR, LABOR_CATEGORY_LABEL, OWNERSHIP_LABEL } from "@/lib/labels";
import { CATEGORY_DOT, CATEGORY_SLUG, categoryFromSlug } from "@/lib/masters/category-style";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { categoryCounts, listResources, RESOURCE_STATUSES, type ResourceStatusFilter } from "@/server/masters/resources.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recursos" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

function detailLabel(category: ResourceCategory, detail: string | null) {
  if (!detail) return null;
  if (category === "MANO_DE_OBRA") return LABOR_CATEGORY_LABEL[detail] ?? detail;
  if (category === "EQUIPO_HERRAMIENTA") {
    const [own, ima] = detail.split(" · ");
    return `${OWNERSHIP_LABEL[own!] ?? own}${ima ? " · tarifa IMA" : ""}`;
  }
  return detail;
}

export default async function RecursosPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "resource", "VIEW")) notFound();
  const canCreate = hasPermission(user, "resource", "CREATE");

  const sp = await searchParams;
  const q = one(sp.q).slice(0, 100);
  const category = categoryFromSlug(one(sp.categoria));
  const rawStatus = one(sp.estado);
  const status: ResourceStatusFilter = (RESOURCE_STATUSES as readonly string[]).includes(rawStatus) ? (rawStatus as ResourceStatusFilter) : "activos";

  const [list, counts] = await Promise.all([listResources({ q, category, status }), categoryCounts()]);
  const totalActive = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);

  const chipHref = (c: ResourceCategory | null) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (status !== "activos") p.set("estado", status);
    if (c) p.set("categoria", CATEGORY_SLUG[c]);
    const s = p.toString();
    return `/maestros/recursos${s ? `?${s}` : ""}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Recursos</h1>
          <p className="text-sm text-muted-foreground">
            Catálogo de insumos para los APU. El precio APU es el costo base por el factor de margen; editar un recurso no cambia las cotizaciones
            existentes.
          </p>
        </div>
        {canCreate && (
          <div className="flex flex-wrap gap-1.5">
            {RESOURCE_CATEGORIES.map((c) => (
              <Link
                key={c}
                href={`/maestros/recursos/nuevo?categoria=${CATEGORY_SLUG[c]}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium hover:bg-accent"
                title={`Nuevo ${CATEGORY_SINGULAR[c]}`}
              >
                <Plus className="size-3.5" aria-hidden />
                <span className={cn("size-2 rounded-full", CATEGORY_DOT[c])} aria-hidden />
                {CATEGORY_LABEL[c]}
              </Link>
            ))}
          </div>
        )}
      </div>

      <nav aria-label="Categorías" className="flex flex-wrap gap-1.5">
        {[null, ...RESOURCE_CATEGORIES].map((c) => {
          const active = c === category;
          return (
            <Link
              key={c ?? "todas"}
              href={chipHref(c)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs",
                active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
              )}
            >
              {c && <span className={cn("size-2 rounded-full", CATEGORY_DOT[c])} aria-hidden />}
              {c ? CATEGORY_LABEL[c] : "Todas"}
              <span className={cn("tabular-nums", active ? "opacity-80" : "text-muted-foreground")}>{c ? (counts[c] ?? 0) : totalActive}</span>
            </Link>
          );
        })}
      </nav>

      <ResourceFilters q={q} status={status} />

      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Código</th>
              <th className="px-3 py-2 font-medium">Recurso</th>
              <th className="px-3 py-2 font-medium">Und</th>
              <th className="px-3 py-2 text-right font-medium">Costo base</th>
              <th className="px-3 py-2 text-right font-medium">Factor</th>
              <th className="px-3 py-2 text-right font-medium">Precio APU</th>
              <th className="px-3 py-2 text-right font-medium" title="Partidas APU que lo usan">Uso</th>
              <th className="px-3 py-2 font-medium">Estado</th>
            </tr>
          </thead>
          <tbody>
            {list.rows.map((r) => {
              const factor = r.baseCost > 0 ? r.unitPrice / r.baseCost : null;
              const detail = detailLabel(r.category, r.detail);
              return (
                <tr key={r.id} className={cn("border-t hover:bg-accent/50", !r.isActive && "text-muted-foreground")}>
                  <td className="whitespace-nowrap px-3 py-2 font-mono">
                    <Link className="inline-flex items-center gap-2 underline-offset-2 hover:underline" href={`/maestros/recursos/${r.id}`}>
                      <span className={cn("size-2 shrink-0 rounded-full", CATEGORY_DOT[r.category])} title={CATEGORY_LABEL[r.category]} aria-hidden />
                      {r.code}
                    </Link>
                  </td>
                  <td className="px-3 py-2">
                    <Link href={`/maestros/recursos/${r.id}`} className="hover:underline">
                      {r.name}
                    </Link>
                    {detail && <div className="text-xs text-muted-foreground">{detail}</div>}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{r.unit}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">{fmt.currency(r.baseCost, r.currency)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
                    {factor == null ? "—" : `× ${factor.toFixed(2)}`}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono font-medium tabular-nums">{fmt.currency(r.unitPrice, r.currency)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{r.apuUses || "—"}</td>
                  <td className="px-3 py-2">{r.isActive ? <Badge variant="success">Activo</Badge> : <Badge variant="secondary">Inactivo</Badge>}</td>
                </tr>
              );
            })}
            {list.rows.length === 0 && (
              <tr>
                <td colSpan={8} className="p-8 text-center text-muted-foreground">
                  {q ? `Ningún recurso coincide con “${q}”.` : "Sin recursos en esta vista."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {list.total > list.rows.length && (
        <p className="text-xs text-muted-foreground">
          Se muestran {list.rows.length} de {list.total} recursos; refine la búsqueda para ver el resto.
        </p>
      )}
    </div>
  );
}
