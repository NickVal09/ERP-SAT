import Link from "next/link";
import { CalendarDays, FileSpreadsheet, UserPlus } from "lucide-react";
import { EmptyRow, NUM, PageHeader, StatCard, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { FitnessBadge } from "@/components/hr/crew-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LABOR_REGIME_LABEL } from "@/lib/labels";
import { todayInLima } from "@/lib/quotes/new-quote";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadEmployees, loadHrSummary, type EmployeeFilter } from "@/server/hr/hr.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Personal" };

const FILTERS: { key: EmployeeFilter; label: string }[] = [
  { key: "activos", label: "Activos" },
  { key: "alertas", label: "Alertas SCTR / EMO" },
  { key: "bajas", label: "Cesados" },
  { key: "todos", label: "Todos" },
];

const stateTone = (s: string) => (s === "VENCIDO" || s === "SIN_DATO" ? "text-destructive font-medium" : s === "POR_VENCER" ? "text-amber-700 dark:text-amber-300 font-medium" : "");

export default async function PersonalPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string }> }) {
  const sp = await searchParams;
  const user = (await getCurrentUser())!;
  const today = todayInLima();
  const filter = (FILTERS.find((f) => f.key === sp.filtro)?.key ?? "activos") as EmployeeFilter;
  const [rows, summary] = await Promise.all([loadEmployees({ q: sp.q, filter }, today), loadHrSummary(today)]);
  const canCreate = hasPermission(user, "hr", "CREATE");
  const href = (f: EmployeeFilter) => `/rrhh/personal?filtro=${f}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ""}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Personal de obra"
        subtitle="Trabajadores, cargos, régimen laboral, tarifas y habilitaciones (SCTR, EMO, capacitaciones)."
        actions={
          <>
            <Button asChild size="sm" variant="outline">
              <Link href="/rrhh/tareo">
                <CalendarDays /> Tareo semanal
              </Link>
            </Button>
            {canCreate && (
              <Button asChild size="sm" variant="outline">
                <Link href="/rrhh/personal/importar">
                  <FileSpreadsheet /> Carga masiva de personal (Excel)
                </Link>
              </Button>
            )}
            {canCreate && (
              <Button asChild size="sm" variant="brand">
                <Link href="/rrhh/personal/nuevo">
                  <UserPlus /> Nuevo colaborador
                </Link>
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Activos" value={summary.active} />
        <StatCard label="Asignados a OT" value={summary.assigned} hint="con asignación vigente" />
        <StatCard label="No habilitados" value={summary.blocked} tone={summary.blocked ? "bad" : "good"} hint="SCTR / EMO vencido, faltante o no apto" />
        <StatCard label="Por vencer (15 días)" value={summary.expiring} tone={summary.expiring ? "warn" : "default"} hint="renovar antes de la fecha" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-1" aria-label="Filtro">
          {FILTERS.map((f) => (
            <Button key={f.key} asChild size="sm" variant={f.key === filter ? "default" : "outline"}>
              <Link href={href(f.key)} aria-current={f.key === filter ? "page" : undefined}>
                {f.label}
              </Link>
            </Button>
          ))}
        </nav>
        <form className="flex gap-2" action="/rrhh/personal">
          <input type="hidden" name="filtro" value={filter} />
          <Input name="q" defaultValue={sp.q ?? ""} placeholder="Buscar por DNI o nombre" className="h-8 w-64" aria-label="Buscar personal" />
          <Button size="sm" variant="outline" type="submit">
            Buscar
          </Button>
        </form>
      </div>

      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[1080px] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>Colaborador</th>
              <th className={TH}>Cargo / especialidad</th>
              <th className={TH}>Régimen</th>
              <th className={cn(TH, "text-right")}>Tarifa h</th>
              <th className={TH}>SCTR</th>
              <th className={TH}>EMO</th>
              <th className={TH}>Habilitación</th>
              <th className={TH}>OT asignadas</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} className={cn("border-t", !e.fitness.ok && e.isActive && "bg-destructive/5")}>
                <td className={TD}>
                  <Link className="font-medium hover:underline" href={`/rrhh/personal/${e.id}`}>
                    {e.name}
                  </Link>
                  <p className="font-mono text-xs text-muted-foreground">
                    DNI {e.dni}
                    {!e.isActive && (
                      <Badge variant="secondary" className="ml-1">
                        Cesado
                      </Badge>
                    )}
                  </p>
                </td>
                <td className={TD}>
                  {e.jobTitle}
                  {e.specialty && <p className="text-xs text-muted-foreground">{e.specialty}</p>}
                </td>
                <td className={cn(TD, "text-xs")}>{LABOR_REGIME_LABEL[e.regime] ?? e.regime}</td>
                <td className={NUM}>{fmt.money(e.hourlyRate)}</td>
                <td className={cn(TD, "whitespace-nowrap text-xs", stateTone(e.fitness.sctr))}>{e.sctrExpiry ? fmt.date(e.sctrExpiry) : "Pendiente de documento"}</td>
                <td className={cn(TD, "whitespace-nowrap text-xs", stateTone(e.fitness.emo))}>
                  {e.emoExpiry ? fmt.date(e.emoExpiry) : "Pendiente de documento"}
                  {e.emoResult && e.emoResult !== "APTO" && <p>{e.emoResult === "NO_APTO" ? "No apto" : "Con restricciones"}</p>}
                </td>
                <td className={TD}>{e.isActive ? <FitnessBadge fitness={e.fitness} compact /> : <span className="text-xs text-muted-foreground">—</span>}</td>
                <td className={cn(TD, "text-xs")}>
                  {e.workOrders.length
                    ? e.workOrders.map((w, i) => (
                        <span key={w.id}>
                          {i > 0 && ", "}
                          <Link className="font-mono hover:underline" href={`/operaciones/${w.id}`}>
                            {w.number}
                          </Link>
                        </span>
                      ))
                    : "—"}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <EmptyRow colSpan={8}>{sp.q ? "Sin resultados para la búsqueda." : "No hay colaboradores en este filtro."}</EmptyRow>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
