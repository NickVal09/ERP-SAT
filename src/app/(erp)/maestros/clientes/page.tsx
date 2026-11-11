import Link from "next/link";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ResourceFilters } from "@/components/masters/resource-filters";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser } from "@/server/auth/rbac";
import { clientPermissions, listClients } from "@/server/masters/parties.queries";
import { RESOURCE_STATUSES, type ResourceStatusFilter } from "@/server/masters/resources.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Clientes" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function ClientesPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user) notFound();
  const perms = clientPermissions(user);
  if (!perms.view) notFound();

  const sp = await searchParams;
  const q = one(sp.q).slice(0, 100);
  const rawStatus = one(sp.estado);
  const status: ResourceStatusFilter = (RESOURCE_STATUSES as readonly string[]).includes(rawStatus) ? (rawStatus as ResourceStatusFilter) : "activos";
  const list = await listClients({ q, status });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Clientes</h1>
          <p className="text-sm text-muted-foreground">Empresas a las que se cotiza, con sus contactos. El FCC imprime la razón social, el RUC y la dirección.</p>
        </div>
        {perms.create && (
          <Link href="/maestros/clientes/nuevo" className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium hover:bg-accent">
            <Plus className="size-3.5" aria-hidden /> Nuevo cliente
          </Link>
        )}
      </div>

      <ResourceFilters q={q} status={status} placeholder="Buscar por RUC, razón social, nombre comercial o sector" label="Buscar clientes" />

      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">RUC</th>
              <th className="px-3 py-2 font-medium">Razón social</th>
              <th className="px-3 py-2 font-medium">Sector</th>
              <th className="px-3 py-2 text-right font-medium">Contactos</th>
              <th className="px-3 py-2 text-right font-medium" title="Cotizaciones (sin contar revisiones)">Cotizaciones</th>
              <th className="px-3 py-2 font-medium">Última</th>
              <th className="px-3 py-2 font-medium">Estado</th>
            </tr>
          </thead>
          <tbody>
            {list.rows.map((c) => (
              <tr key={c.id} className={cn("border-t hover:bg-accent/50", !c.isActive && "text-muted-foreground")}>
                <td className="whitespace-nowrap px-3 py-2 font-mono">
                  <Link className="underline-offset-2 hover:underline" href={`/maestros/clientes/${c.id}`}>
                    {c.ruc}
                  </Link>
                </td>
                <td className="px-3 py-2">
                  <Link href={`/maestros/clientes/${c.id}`} className="hover:underline">
                    {c.businessName}
                  </Link>
                  {c.tradeName && <div className="text-xs text-muted-foreground">{c.tradeName}</div>}
                </td>
                <td className="px-3 py-2 text-muted-foreground">{c.sector ?? "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{c.contacts || "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{c.quotes || "—"}</td>
                <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{c.lastQuoteDate ? fmt.date(c.lastQuoteDate) : "—"}</td>
                <td className="px-3 py-2">{c.isActive ? <Badge variant="success">Activo</Badge> : <Badge variant="secondary">Inactivo</Badge>}</td>
              </tr>
            ))}
            {list.rows.length === 0 && (
              <tr>
                <td colSpan={7} className="p-8 text-center text-muted-foreground">
                  {q ? `Ningún cliente coincide con “${q}”.` : "Sin clientes en esta vista."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
