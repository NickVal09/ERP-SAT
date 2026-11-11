import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { EmptyRow, PageHeader, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { selectClass } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SHIFT_LABEL } from "@/lib/ssoma/catalog";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { atsList, workOrderOptions } from "@/server/ssoma/ssoma.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "ATS" };

export default async function AtsListPage({ searchParams }: { searchParams: Promise<{ ot?: string; desde?: string; hasta?: string }> }) {
  const sp = await searchParams;
  const user = (await getCurrentUser())!;
  const [rows, wos] = await Promise.all([atsList(user, { workOrderId: sp.ot, from: sp.desde, to: sp.hasta }), workOrderOptions(user)]);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Análisis de Trabajo Seguro (ATS)"
        subtitle="Se elabora con la cuadrilla antes de iniciar cada tarea: pasos, peligros y controles."
        actions={
          hasPermission(user, "ssoma", "CREATE") && (
            <Button asChild size="sm" variant="brand">
              <Link href="/ssoma/ats/nuevo">
                <ClipboardList /> Nuevo ATS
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
        <table className="w-full min-w-[760px] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>N°</th>
              <th className={TH}>Fecha</th>
              <th className={TH}>OT</th>
              <th className={TH}>Actividad</th>
              <th className={TH}>Pasos</th>
              <th className={TH}>Cuadrilla</th>
              <th className={TH}>Elaboró</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.length === 0 && <EmptyRow colSpan={7}>Sin ATS registrados con estos filtros.</EmptyRow>}
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={TD}>
                  <Link className="font-mono font-medium text-brand-blue hover:underline" href={`/ssoma/ats/${r.id}`}>
                    {r.number}
                  </Link>
                </td>
                <td className={TD}>
                  {fmt.date(r.workDate)} <span className="text-xs text-muted-foreground">{SHIFT_LABEL[r.shift]}</span>
                </td>
                <td className={cn(TD, "font-mono")}>{r.workOrder}</td>
                <td className={TD}>{r.activity}</td>
                <td className={TD}>{r.steps}</td>
                <td className={TD}>{r.workers}</td>
                <td className={TD}>{r.createdBy}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
