import Link from "next/link";
import { notFound } from "next/navigation";
import { Plus, Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ResourceFilters } from "@/components/masters/resource-filters";
import { cn } from "@/lib/utils";
import { getCurrentUser } from "@/server/auth/rbac";
import { listSuppliers, supplierPermissions } from "@/server/masters/parties.queries";
import { RESOURCE_STATUSES, type ResourceStatusFilter } from "@/server/masters/resources.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Proveedores" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function ProveedoresPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user) notFound();
  const perms = supplierPermissions(user);
  if (!perms.view) notFound();

  const sp = await searchParams;
  const q = one(sp.q).slice(0, 100);
  const rawStatus = one(sp.estado);
  const status: ResourceStatusFilter = (RESOURCE_STATUSES as readonly string[]).includes(rawStatus) ? (rawStatus as ResourceStatusFilter) : "activos";
  const list = await listSuppliers({ q, status });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Proveedores</h1>
          <p className="text-sm text-muted-foreground">
            Proveedores de materiales y subcontratistas. Se asocian a los recursos y al historial de precios, y luego a las compras.
          </p>
        </div>
        {perms.create && (
          <Link href="/maestros/proveedores/nuevo" className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium hover:bg-accent">
            <Plus className="size-3.5" aria-hidden /> Nuevo proveedor
          </Link>
        )}
      </div>

      <ResourceFilters q={q} status={status} placeholder="Buscar por RUC, razón social, contacto o correo" label="Buscar proveedores" />

      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">RUC</th>
              <th className="px-3 py-2 font-medium">Razón social</th>
              <th className="px-3 py-2 font-medium">Contacto</th>
              <th className="px-3 py-2 font-medium">Condición de pago</th>
              <th className="px-3 py-2 text-right font-medium">Calificación</th>
              <th className="px-3 py-2 text-right font-medium" title="Materiales y subcontratos que lo tienen como proveedor">
                Recursos
              </th>
              <th className="px-3 py-2 font-medium">Estado</th>
            </tr>
          </thead>
          <tbody>
            {list.rows.map((s) => (
              <tr key={s.id} className={cn("border-t hover:bg-accent/50", !s.isActive && "text-muted-foreground")}>
                <td className="whitespace-nowrap px-3 py-2 font-mono">
                  <Link className="underline-offset-2 hover:underline" href={`/maestros/proveedores/${s.id}`}>
                    {s.ruc}
                  </Link>
                </td>
                <td className="px-3 py-2">
                  <Link href={`/maestros/proveedores/${s.id}`} className="hover:underline">
                    {s.businessName}
                  </Link>
                  {s.tradeName && <div className="text-xs text-muted-foreground">{s.tradeName}</div>}
                </td>
                <td className="px-3 py-2">
                  {s.contactName ?? <span className="text-muted-foreground">—</span>}
                  {(s.phone || s.email) && <div className="text-xs text-muted-foreground">{[s.phone, s.email].filter(Boolean).join(" · ")}</div>}
                </td>
                <td className="px-3 py-2 text-muted-foreground">{s.paymentTerms ?? "—"}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                  {s.rating == null ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    <span className="inline-flex items-center gap-1" title={`${s.rating.toFixed(1)} de 5`}>
                      <Star className="size-3.5 fill-amber-400 text-amber-500" aria-hidden />
                      {s.rating.toFixed(1)}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{s.resources || "—"}</td>
                <td className="px-3 py-2">{s.isActive ? <Badge variant="success">Activo</Badge> : <Badge variant="secondary">Inactivo</Badge>}</td>
              </tr>
            ))}
            {list.rows.length === 0 && (
              <tr>
                <td colSpan={7} className="p-8 text-center text-muted-foreground">
                  {q ? `Ningún proveedor coincide con “${q}”.` : status === "activos" ? "Aún no hay proveedores registrados." : "Sin proveedores en esta vista."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
