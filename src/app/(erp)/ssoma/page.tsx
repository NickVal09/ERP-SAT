import Link from "next/link";
import { ClipboardList, FileWarning, FolderOpen, MessageSquare, ShieldCheck } from "lucide-react";
import { EmptyRow, PageHeader, Section, StatCard, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WORK_ORDER_STATUS_LABEL } from "@/lib/labels";
import { todayInLima } from "@/lib/quotes/new-quote";
import { MONTH_NAMES, PETAR_SHORT } from "@/lib/ssoma/catalog";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { ssomaHub } from "@/server/ssoma/ssoma.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Seguridad (SSOMA)" };

export default async function SsomaPage() {
  const user = (await getCurrentUser())!;
  const today = todayInLima();
  const hub = await ssomaHub(user, today);
  const k = hub.kpi;
  const canCreate = hasPermission(user, "ssoma", "CREATE");
  const month = MONTH_NAMES[Number(hub.period.slice(5, 7)) - 1]!;

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2">
            <ShieldCheck className="size-5 text-brand-blue" aria-hidden /> Seguridad y Salud en el Trabajo (SSOMA)
          </span>
        }
        subtitle={`Ley 29783 · DS 005-2012-TR · RM 050-2013-TR. Hoy ${fmt.date(today)}.`}
        actions={
          canCreate && (
            <>
              <Button asChild size="sm" variant="brand">
                <Link href="/ssoma/petar/nuevo">
                  <FileWarning /> Nuevo PETAR
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/ssoma/ats/nuevo">
                  <ClipboardList /> Nuevo ATS
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/ssoma/charlas">
                  <MessageSquare /> Charla de 5 min
                </Link>
              </Button>
            </>
          )
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="OT abiertas" value={k.openWorkOrders} hint={`${k.inExecution} en ejecución`} />
        <StatCard label="Charlas de hoy" value={`${k.talksToday}/${k.openWorkOrders}`} tone={k.talksToday < k.inExecution ? "warn" : "default"} hint="OT con charla registrada" />
        <StatCard label="PETAR de hoy" value={k.permitsAuthorized} hint={k.permitsDraft ? `${k.permitsDraft} por firmar` : "autorizados"} tone={k.permitsDraft ? "warn" : "default"} />
        <StatCard label="ATS de hoy" value={k.atsToday} />
        <StatCard
          label={`Inspecciones de ${month.toLowerCase()}`}
          value={`${k.inspectionsApto} / ${k.inspectionsApto + k.inspectionsNoApto}`}
          hint={`${k.equipmentPending} equipo(s) sin inspección · ${k.inspectionsNoApto} no apto(s)`}
          tone={k.inspectionsNoApto ? "bad" : k.equipmentPending ? "warn" : "good"}
        />
        <StatCard label="Personal no habilitado" value={k.workersUnfit} hint={`${k.workersExpiring} por vencer (SCTR / EMO)`} tone={k.workersUnfit ? "bad" : k.workersExpiring ? "warn" : "good"} />
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-md border bg-card p-3 text-sm">
        <span className="size-6 rounded border" style={{ backgroundColor: hub.color.hex }} aria-hidden />
        <span>
          Cinta de inspección de <strong>{month.toLowerCase()}</strong>: <strong>{hub.color.name}</strong>. Equipos y herramientas sin la cinta del mes no salen de almacén.
        </span>
        <Link href="/ssoma/inspecciones" className="ml-auto text-brand-blue hover:underline">
          Inspecciones y código de colores →
        </Link>
      </div>

      <Section title="Legajo técnico de seguridad por orden de trabajo">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[960px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>OT</th>
                <th className={TH}>Obra / cliente</th>
                <th className={TH}>PETS</th>
                <th className={TH}>PETAR exigidos</th>
                <th className={TH}>IPERC</th>
                <th className={TH}>Hoy</th>
                <th className={TH} />
              </tr>
            </thead>
            <tbody className="divide-y">
              {hub.rows.length === 0 && <EmptyRow colSpan={7}>No hay órdenes de trabajo abiertas.</EmptyRow>}
              {hub.rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className={TD}>
                    <Link className="font-mono font-medium text-brand-blue hover:underline" href={`/operaciones/${r.id}`}>
                      {r.number}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{WORK_ORDER_STATUS_LABEL[r.status] ?? r.status}</span>
                  </td>
                  <td className={TD}>
                    {r.title}
                    {r.client && <span className="block text-xs text-muted-foreground">{r.client}</span>}
                  </td>
                  <td className={TD}>{r.hasFile ? r.procedures : <Badge variant="warning">Sin legajo</Badge>}</td>
                  <td className={TD}>
                    {r.petarTypes.length === 0 ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <span className="flex flex-wrap gap-1">
                        {r.petarTypes.map((t) => (
                          <Badge key={t} variant="outline">
                            {PETAR_SHORT[t]}
                          </Badge>
                        ))}
                      </span>
                    )}
                  </td>
                  <td className={TD}>
                    {r.iperc}
                    {r.ipercSignificant > 0 && <span className="block text-xs text-destructive">{r.ipercSignificant} significativo(s)</span>}
                  </td>
                  <td className={cn(TD, "text-xs")}>
                    <span className={cn("block", r.talkToday ? "text-emerald-700 dark:text-emerald-300" : r.status === "EN_EJECUCION" ? "text-destructive" : "text-muted-foreground")}>
                      {r.talkToday ? `Charla: ${r.talkToday.topic}` : "Sin charla"}
                    </span>
                    <span className="block text-muted-foreground">
                      PETAR {r.permitsToday.authorized}
                      {r.permitsToday.draft ? ` (+${r.permitsToday.draft} por firmar)` : ""} · ATS {r.atsToday}
                    </span>
                  </td>
                  <td className={cn(TD, "text-right")}>
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/ssoma/legajo/${r.id}`}>
                        <FolderOpen /> Legajo
                      </Link>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          El legajo se compila al generar la OT desde la cotización adjudicada: PETS de cada partida, PETAR que exige la obra y matriz IPERC inicial. El supervisor SSOMA lo
          ajusta en campo.
        </p>
      </Section>
    </div>
  );
}
