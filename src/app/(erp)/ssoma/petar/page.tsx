import Link from "next/link";
import { FileWarning } from "lucide-react";
import { EmptyRow, PageHeader, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PERMIT_STATUS_LABEL, PERMIT_STATUS_VARIANT, PETAR_LABEL } from "@/lib/ssoma/catalog";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { permitList, workOrderOptions } from "@/server/ssoma/ssoma.queries";
import { selectClass } from "@/components/masters/form-parts";
import { Input } from "@/components/ui/input";

export const dynamic = "force-dynamic";
export const metadata = { title: "PETAR" };

type Search = { ot?: string; estado?: string; desde?: string; hasta?: string };

export default async function PetarListPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const user = (await getCurrentUser())!;
  const [rows, wos] = await Promise.all([permitList(user, { workOrderId: sp.ot, status: sp.estado, from: sp.desde, to: sp.hasta }), workOrderOptions(user)]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Permisos de Trabajo de Alto Riesgo (PETAR)"
        subtitle="Altura, caliente, espacio confinado y eléctrico / LOTO. Se autorizan con la firma del supervisor SSOMA y del residente de obra."
        actions={
          hasPermission(user, "ssoma", "CREATE") && (
            <Button asChild size="sm" variant="brand">
              <Link href="/ssoma/petar/nuevo">
                <FileWarning /> Nuevo PETAR
              </Link>
            </Button>
          )
        }
      />
      <form className="flex flex-wrap items-end gap-2 text-xs">
        <label className="space-y-1 font-medium text-muted-foreground">
          OT
          <select name="ot" defaultValue={sp.ot ?? ""} className={cn(selectClass, "w-56")}>
            <option value="">Todas</option>
            {wos.map((w) => (
              <option key={w.id} value={w.id}>
                {w.number} · {w.title}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 font-medium text-muted-foreground">
          Estado
          <select name="estado" defaultValue={sp.estado ?? ""} className={cn(selectClass, "w-36")}>
            <option value="">Todos</option>
            {Object.entries(PERMIT_STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 font-medium text-muted-foreground">
          Desde
          <Input type="date" name="desde" defaultValue={sp.desde} className="w-40" />
        </label>
        <label className="space-y-1 font-medium text-muted-foreground">
          Hasta
          <Input type="date" name="hasta" defaultValue={sp.hasta} className="w-40" />
        </label>
        <Button type="submit" size="sm" variant="outline">
          Filtrar
        </Button>
      </form>
      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[860px] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>N°</th>
              <th className={TH}>Fecha</th>
              <th className={TH}>Tipo</th>
              <th className={TH}>OT</th>
              <th className={TH}>Lugar</th>
              <th className={TH}>Personal</th>
              <th className={TH}>Firmas</th>
              <th className={TH}>Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.length === 0 && <EmptyRow colSpan={8}>Sin PETAR registrados con estos filtros.</EmptyRow>}
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={TD}>
                  <Link className="font-mono font-medium text-brand-blue hover:underline" href={`/ssoma/petar/${r.id}`}>
                    {r.number}
                  </Link>
                </td>
                <td className={TD}>{fmt.date(r.workDate)}</td>
                <td className={TD}>{PETAR_LABEL[r.type]}</td>
                <td className={cn(TD, "font-mono")}>{r.workOrder}</td>
                <td className={TD}>{r.location}</td>
                <td className={TD}>{r.workers}</td>
                <td className={cn(TD, "text-xs")}>
                  {["SUPERVISOR_SSOMA", "RESIDENTE"].map((role) => (
                    <span key={role} className={cn("block", r.signedBy.includes(role as never) ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground")}>
                      {r.signedBy.includes(role as never) ? "✓" : "○"} {role === "RESIDENTE" ? "Residente" : "Supervisor SSOMA"}
                    </span>
                  ))}
                </td>
                <td className={TD}>
                  <Badge variant={PERMIT_STATUS_VARIANT[r.status] ?? "outline"}>{PERMIT_STATUS_LABEL[r.status] ?? r.status}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
