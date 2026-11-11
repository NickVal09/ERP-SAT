import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText } from "lucide-react";
import { PageHeader, Section, StatCard, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { IpercMatrix, RecompileButtons, TaskProcedures } from "@/components/ssoma/safety-file-editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WORK_ORDER_STATUS_LABEL } from "@/lib/labels";
import { PETAR_LABEL } from "@/lib/ssoma/catalog";
import { ipercLevels } from "@/lib/ssoma/safety-file";
import { canAccessWorkOrder } from "@/lib/operations/scope";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { safetyFileData } from "@/server/ssoma/ssoma.queries";
import { isWorkOrderClosed } from "@/lib/operations/work-order-status";

export const dynamic = "force-dynamic";
export const metadata = { title: "Legajo de seguridad" };

export default async function SafetyFilePage({ params }: { params: Promise<{ workOrderId: string }> }) {
  const user = (await getCurrentUser())!;
  const data = await safetyFileData((await params).workOrderId);
  if (!data || !canAccessWorkOrder(user, data.wo)) notFound();
  const { wo } = data;
  const closed = isWorkOrderClosed(wo.status);
  const canEdit = hasPermission(user, "ssoma", "UPDATE") && !closed;
  const significant = data.iperc.filter((r) => {
    const l = ipercLevels(r);
    return (l.residual ?? l.initial).significant;
  }).length;
  const petar = data.file?.petarTypes ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/ssoma", label: "Panel SSOMA" }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            Legajo Técnico de Seguridad <span className="font-mono">{wo.number}</span>
            <Badge variant="outline">{WORK_ORDER_STATUS_LABEL[wo.status] ?? wo.status}</Badge>
          </span>
        }
        subtitle={
          <>
            {wo.title}
            {wo.client && ` · ${wo.client}`}
            {wo.quoteCode && (
              <>
                {" "}
                · cotización{" "}
                <Link className="font-mono hover:underline" href={`/cotizaciones/${wo.quoteId}`}>
                  {wo.quoteCode}
                </Link>
              </>
            )}
          </>
        }
        actions={
          <>
            <Button asChild size="sm" variant="brand">
              <a href={`/api/ssoma/legajo/${wo.id}`} download>
                <FileText /> Descargar legajo (.docx)
              </a>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={`/operaciones/${wo.id}`}>Ver la OT</Link>
            </Button>
          </>
        }
      >
        {canEdit && <RecompileButtons workOrderId={wo.id} />}
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard label="PETS / instructivos" value={data.procedures.length} hint={data.file ? `Compilado ${fmt.dateTime(data.file.compiledAt)}` : "Sin compilar"} />
        <StatCard label="PETAR exigidos" value={petar.length} hint={petar.length ? "tipos de permiso" : "obra sin alto riesgo"} tone={petar.length ? "warn" : "default"} />
        <StatCard label="Peligros IPERC" value={data.iperc.length} hint={`${significant} significativo(s)`} tone={significant ? "bad" : "default"} />
        <StatCard label="PETAR emitidos" value={Object.values(data.counts.permits).reduce((s, n) => s + n, 0)} hint={`${data.counts.permits.AUTORIZADO ?? 0} autorizados vigentes`} />
        <StatCard label="ATS · charlas" value={`${data.counts.ats} · ${data.counts.talks}`} />
      </div>

      <dl className="grid gap-3 rounded-md border bg-card p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-xs text-muted-foreground">Lugar</dt>
          <dd>{wo.location ?? "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Plazo</dt>
          <dd>{wo.plannedStart ? `${fmt.date(wo.plannedStart)} – ${wo.plannedEnd ? fmt.date(wo.plannedEnd) : "…"}` : "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Residente / supervisor</dt>
          <dd>{[wo.resident, wo.supervisor].filter(Boolean).join(" / ") || "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Permisos de trabajo de alto riesgo exigidos</dt>
          <dd>{petar.length ? petar.map((t) => PETAR_LABEL[t]).join(" · ") : "Ninguno"}</dd>
        </div>
      </dl>

      <Section title="PETS por partida (vínculo partida → procedimiento)">
        <TaskProcedures workOrderId={wo.id} tasks={data.tasks} options={data.procedureOptions} canEdit={canEdit} />
      </Section>

      <Section title="Procedimientos del legajo y su difusión">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[760px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Código</th>
                <th className={TH}>Procedimiento</th>
                <th className={TH}>Versión</th>
                <th className={TH}>Partidas</th>
                <th className={TH}>Difusión (cuadrilla)</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.procedures.map((p) => (
                <tr key={p.code}>
                  <td className={TD}>
                    <Link className="font-mono text-brand-blue hover:underline" href={`/biblioteca/${p.code}`}>
                      {p.code}
                    </Link>
                  </td>
                  <td className={TD}>
                    {p.title}
                    {p.petar.length > 0 && <span className="block text-xs text-amber-700 dark:text-amber-300">Exige PETAR: {p.petar.map((t) => PETAR_LABEL[t]).join(", ")}</span>}
                  </td>
                  <td className={TD}>{p.version}</td>
                  <td className={TD}>{p.wbsItemIds.length}</td>
                  <td className={cn(TD, data.crewSize && p.crewAcks < data.crewSize ? "text-amber-700 dark:text-amber-300" : "")}>
                    {p.crewAcks}/{data.crewSize} firmaron
                    <Link className="ml-2 text-xs text-brand-blue hover:underline" href={`/biblioteca/${p.code}?ot=${wo.id}#difusion`}>
                      Registrar difusión →
                    </Link>
                  </td>
                </tr>
              ))}
              {data.procedures.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-muted-foreground">
                    Sin procedimientos: vincule PETS a las partidas y actualice el legajo.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">Cuadrilla: personal con partes diarios o charlas en esta OT ({data.crewSize}).</p>
      </Section>

      <Section title="Matriz IPERC (identificación de peligros, evaluación y control de riesgos)">
        <IpercMatrix workOrderId={wo.id} rows={data.iperc} tasks={data.tasks} canEdit={canEdit} />
      </Section>
    </div>
  );
}
