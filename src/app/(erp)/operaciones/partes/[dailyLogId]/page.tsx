import Link from "next/link";
import { notFound } from "next/navigation";
import { Camera, FileDown, FileText, Pencil } from "lucide-react";
import { EmptyRow, NUM, PageHeader, Section, StatCard, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { DailyLogRowActions } from "@/components/operations/daily-log-row-actions";
import { SafetyGatePanel } from "@/components/ssoma/gate-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/tooltip";
import { DAILY_LOG_CHECK_LABEL, DAILY_LOG_STATUS_LABEL, MAINTENANCE_TYPE_LABEL, SAFETY_CHECK_LABEL, WORKSHOP_LABEL } from "@/lib/labels";
import { DAILY_LOG_CHECKS } from "@/lib/operations/daily-log-fields";
import { DAILY_LOG_HELP, DAILY_LOG_STATUS_HELP } from "@/lib/ui/help-texts";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadDailyLogDetail } from "@/server/operations/daily-log.queries";
import { loadDailyLogGate } from "@/server/ssoma/gate.service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Parte diario" };

const STATUS_VARIANT: Record<string, "outline" | "warning" | "success" | "secondary"> = { BORRADOR: "secondary", ENVIADO: "warning", OBSERVADO: "warning", APROBADO: "success" };
const EDIT_LABEL: Record<string, string> = { BORRADOR: "Modificar borrador", OBSERVADO: "Corregir y reenviar", ENVIADO: "Modificar" };

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-line text-sm">{children || "—"}</dd>
    </div>
  );
}

function YesNoBadge({ value }: { value: boolean | null }) {
  if (value == null) return <span className="text-sm text-muted-foreground">Sin responder</span>;
  return <Badge variant={value ? "success" : "warning"}>{value ? "Sí" : "No"}</Badge>;
}

export default async function DailyLogDetailPage({ params }: { params: Promise<{ dailyLogId: string }> }) {
  const { dailyLogId } = await params;
  const user = await getCurrentUser();
  if (!user || !(hasPermission(user, "daily_log", "VIEW") || hasPermission(user, "work_order", "VIEW"))) notFound();
  const log = await loadDailyLogDetail(dailyLogId, user, (r, a) => hasPermission(user, r, a));
  if (!log) notFound();
  const wo = log.workOrder;
  // Verificación SSOMA (charla, SCTR/EMO, PETAR) mientras el parte no está aprobado
  const gate = log.status === "APROBADO" ? null : await loadDailyLogGate(log.id);
  const label = `${fmt.date(log.date)} (${log.shift === "DIA" ? "día" : "noche"})`;
  const hasExtras = !!(log.weather || log.interferences || log.safetyNotes || log.incidents);

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      <PageHeader
        back={{ href: `/operaciones/${wo.id}`, label: `Volver a la ${wo.number}` }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            Informe diario de campo <span className="font-mono">{log.number ?? "—"}</span>
            <Hint help={DAILY_LOG_STATUS_HELP[log.status]}>
              <Badge variant={STATUS_VARIANT[log.status] ?? "outline"}>{DAILY_LOG_STATUS_LABEL[log.status] ?? log.status}</Badge>
            </Hint>
          </span>
        }
        subtitle={
          <>
            <Link className="font-mono hover:underline" href={`/operaciones/${wo.id}`}>
              {wo.number}
            </Link>{" "}
            · {wo.title}
            {wo.client && ` · ${wo.client}`}
          </>
        }
        actions={
          <>
            {log.can.edit && (
              <Hint help={DAILY_LOG_HELP.edit} asChild>
                <Button asChild size="sm" variant="brand">
                  <Link href={`/operaciones/partes/${log.id}/editar`}>
                    <Pencil /> {EDIT_LABEL[log.status] ?? "Modificar"}
                  </Link>
                </Button>
              </Hint>
            )}
            <Button asChild size="sm" variant="outline">
              <a href={`/api/partes/${log.id}/informe?formato=docx`} download>
                <FileText /> Descargar Informe en Word (.docx)
              </a>
            </Button>
            <Button asChild size="sm" variant="outline">
              <a href={`/api/partes/${log.id}/informe?formato=pdf`}>
                <FileDown /> PDF
              </a>
            </Button>
          </>
        }
      >
        {log.status === "OBSERVADO" && log.reviewNote && (
          <div role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-100">
            <p className="font-medium">Observado por {log.reviewedBy ?? "el revisor"}</p>
            <p className="mt-1 whitespace-pre-line">{log.reviewNote}</p>
          </div>
        )}
        {(log.can.review || log.can.delete) && (
          <DailyLogRowActions
            dailyLogId={log.id}
            label={label}
            canApprove={log.can.review}
            canDelete={log.can.delete}
            approveBlockedReason={log.can.reviewBlocked}
            layout="panel"
            redirectTo={`/operaciones/${wo.id}`}
          />
        )}
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Actividades" value={log.activities.length} hint={`${log.progress.length} partida(s) con avance`} />
        <StatCard label="Personal" value={log.totals.workers} hint={`${fmt.money(log.totals.manHours)} HH`} />
        <StatCard label="Horas máquina" value={fmt.money(log.totals.equipmentHours)} />
        <StatCard label="Fotos" value={log.photos.length} hint="máximo 6" />
      </div>

      {/* 1. Datos generales */}
      <Section title="1. Datos generales">
        <dl className="grid gap-3 rounded-md border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Orden de trabajo">{`${wo.number}${wo.quote ? ` · ${wo.quote}` : ""}`}</Field>
          <Field label="TAG / equipo intervenido">{log.equipmentTag}</Field>
          <Field label="Tipo de mantenimiento">{log.maintenanceType ? MAINTENANCE_TYPE_LABEL[log.maintenanceType] : null}</Field>
          <Field label="Taller">{log.workshop ? WORKSHOP_LABEL[log.workshop] : null}</Field>
          <Field label="Fecha / turno">{label}</Field>
          <Field label="Horario">{log.shiftStart && log.shiftEnd ? `${log.shiftStart} – ${log.shiftEnd}` : null}</Field>
          <Field label="Lugar / planta">{wo.location}</Field>
          <Field label="Cliente">{wo.client}</Field>
          <Field label="Registró">{log.reportedBy.name}</Field>
          <Field label="Supervisor / residente">{[wo.supervisor, wo.resident].filter(Boolean).join(" / ")}</Field>
          <Field label="Enviado">{log.submittedAt ? fmt.dateTime(log.submittedAt) : null}</Field>
          <Field label="Aprobado">{log.approvedBy ? `${log.approvedBy.name} · ${fmt.dateTime(log.approvedAt!)}` : null}</Field>
        </dl>
      </Section>

      {/* 2. Checklist y SSOMA */}
      <Section title="2. Checklist rápido y SSOMA">
        {gate && <SafetyGatePanel items={gate.items} title={log.status === "ENVIADO" ? "Verificación SSOMA para aprobar" : "Verificación SSOMA para enviar"} />}
        <dl className="grid gap-3 rounded-md border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
          {DAILY_LOG_CHECKS.map((c) => (
            <div key={c}>
              <dt className="text-xs text-muted-foreground">{DAILY_LOG_CHECK_LABEL[c]}</dt>
              <dd className="mt-0.5">
                <YesNoBadge value={log.checks[c]} />
              </dd>
            </div>
          ))}
          <Field label="Charla de 5 minutos" className="sm:col-span-2">
            {log.talkTopic ? `${log.talkTopic}${log.talkAttendees != null ? ` · ${log.talkAttendees} asistentes` : ""}` : null}
          </Field>
          <Field label="ATS">{log.atsCheck ? SAFETY_CHECK_LABEL[log.atsCheck] : "Sin verificar"}</Field>
          <Field label="PETAR">{log.petarCheck ? SAFETY_CHECK_LABEL[log.petarCheck] : "Sin verificar"}</Field>
          {hasExtras && (
            <>
              <Field label="Clima / condiciones">{log.weather}</Field>
              <Field label="Interferencias y restricciones">{log.interferences}</Field>
              <Field label="Condiciones de seguridad">{log.safetyNotes}</Field>
              <Field label="Ocurrencias e incidentes">{log.incidents}</Field>
            </>
          )}
        </dl>
      </Section>

      {/* 3. Actividades */}
      <Section title="3. Resumen de actividades">
        {log.activities.length ? (
          <ol className="list-decimal space-y-1 rounded-md border bg-card py-3 pl-9 pr-4 text-sm">
            {log.activities.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ol>
        ) : (
          <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Sin actividades registradas.</p>
        )}
      </Section>

      {/* 4. Observaciones y hallazgos */}
      <Section title="4. Observaciones y hallazgos">
        <dl className="grid gap-3 rounded-md border bg-card p-4 sm:grid-cols-2">
          <Field label="Observaciones y hallazgos" className={log.notes && log.findings ? undefined : "sm:col-span-2"}>
            {log.findings ?? log.notes}
          </Field>
          {log.notes && log.findings && <Field label="Observaciones generales">{log.notes}</Field>}
        </dl>
      </Section>

      {/* 5. Mediciones */}
      <Section title="5. Mediciones y pruebas">
        {log.measurements.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">No se registraron mediciones.</p>
        ) : (
          <div className="overflow-auto rounded-md border">
            <table className="w-full min-w-[560px] text-sm">
              <thead className={TABLE_HEAD}>
                <tr>
                  <th className={TH}>N°</th>
                  <th className={TH}>Ítem / parámetro</th>
                  <th className={TH}>Unidad</th>
                  <th className={cn(TH, "text-right")}>Valor medido</th>
                  <th className={cn(TH, "text-right")}>Referencia</th>
                  <th className={cn(TH, "text-right")}>
                    <Hint help={DAILY_LOG_HELP.measurements}>Error %</Hint>
                  </th>
                </tr>
              </thead>
              <tbody>
                {log.measurements.map((m, i) => (
                  <tr key={i} className="border-t">
                    <td className={cn(TD, "text-muted-foreground")}>{i + 1}</td>
                    <td className={TD}>{m.item}</td>
                    <td className={cn(TD, "text-muted-foreground")}>{m.unit || "—"}</td>
                    <td className={NUM}>{m.value}</td>
                    <td className={NUM}>{m.reference ?? "—"}</td>
                    <td className={cn(NUM, m.error != null && Math.abs(m.error) > 5 && "font-semibold text-amber-700 dark:text-amber-300")}>{m.error == null ? "—" : `${fmt.money(m.error)} %`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* 6. Recursos y avance */}
      <Section title="6. Avance por partida">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[680px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Partida</th>
                <th className={TH}>Und</th>
                <th className={cn(TH, "text-right")}>Metrado del día</th>
                <th className={cn(TH, "text-right")}>Acum. anterior</th>
                <th className={cn(TH, "text-right")}>Acum. actual</th>
                <th className={cn(TH, "text-right")}>Metrado contratado</th>
              </tr>
            </thead>
            <tbody>
              {log.progress.map((p) => (
                <tr key={p.code} className="border-t">
                  <td className={TD}>
                    <span className="font-mono text-xs text-muted-foreground">{p.code}</span> {p.description}
                  </td>
                  <td className={cn(TD, "text-muted-foreground")}>{p.unit}</td>
                  <td className={NUM}>{fmt.qty(p.executedQty)}</td>
                  <td className={NUM}>{fmt.qty(p.previousQty)}</td>
                  <td className={NUM}>{fmt.qty(p.cumulativeQty)}</td>
                  <td className={NUM}>{fmt.qty(p.plannedQty)}</td>
                </tr>
              ))}
              {log.progress.length === 0 && <EmptyRow colSpan={6}>Sin avance registrado.</EmptyRow>}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          Acumulado anterior: partes aprobados de fechas previas. {log.status !== "APROBADO" && "El avance de este parte cuenta en la Curva S cuando se aprueba."}
        </p>
      </Section>

      <Section title="Personal">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[860px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Trabajador</th>
                <th className={TH}>Cargo</th>
                <th className={TH}>Partida</th>
                <th className={cn(TH, "text-right")}>Pers.</th>
                <th className={cn(TH, "text-right")}>HN</th>
                <th className={cn(TH, "text-right")}>H25 %</th>
                <th className={cn(TH, "text-right")}>H35 %</th>
                <th className={cn(TH, "text-right")}>HH</th>
              </tr>
            </thead>
            <tbody>
              {log.labor.map((l, i) => (
                <tr key={i} className="border-t">
                  <td className={TD}>
                    {l.worker || "—"}
                    {l.dni && <p className="font-mono text-xs text-muted-foreground">DNI {l.dni}</p>}
                  </td>
                  <td className={cn(TD, "text-muted-foreground")}>{l.position}</td>
                  <td className={cn(TD, "font-mono text-xs")}>{l.wbs ?? "—"}</td>
                  <td className={NUM}>{l.headcount}</td>
                  <td className={NUM}>{fmt.money(l.normalHours)}</td>
                  <td className={NUM}>{fmt.money(l.overtime25Hours)}</td>
                  <td className={NUM}>{fmt.money(l.overtime35Hours)}</td>
                  <td className={NUM}>{fmt.money(l.manHours)}</td>
                </tr>
              ))}
              {log.labor.length === 0 && <EmptyRow colSpan={8}>Sin personal registrado.</EmptyRow>}
            </tbody>
          </table>
        </div>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Equipos e instrumentos">
          <div className="overflow-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className={TABLE_HEAD}>
                <tr>
                  <th className={TH}>Equipo / instrumento</th>
                  <th className={TH}>Partida</th>
                  <th className={cn(TH, "text-right")}>H. op.</th>
                  <th className={cn(TH, "text-right")}>Standby</th>
                </tr>
              </thead>
              <tbody>
                {log.equipment.map((e, i) => (
                  <tr key={i} className="border-t">
                    <td className={TD}>
                      {e.name}
                      {e.detail && <p className="text-xs text-muted-foreground">{e.detail}</p>}
                    </td>
                    <td className={cn(TD, "font-mono text-xs")}>{e.wbs ?? "—"}</td>
                    <td className={NUM}>{fmt.money(e.operatingHours)}</td>
                    <td className={NUM}>{fmt.money(e.standbyHours)}</td>
                  </tr>
                ))}
                {log.equipment.length === 0 && <EmptyRow colSpan={4}>Sin equipos.</EmptyRow>}
              </tbody>
            </table>
          </div>
        </Section>
        <Section title="Materiales y repuestos consumidos">
          <div className="overflow-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className={TABLE_HEAD}>
                <tr>
                  <th className={TH}>Material / repuesto</th>
                  <th className={TH}>Partida</th>
                  <th className={cn(TH, "text-right")}>Consumido</th>
                  <th className={TH}>Vale de salida</th>
                </tr>
              </thead>
              <tbody>
                {log.materials.map((m, i) => (
                  <tr key={i} className="border-t">
                    <td className={TD}>{m.name}</td>
                    <td className={cn(TD, "font-mono text-xs")}>{m.wbs ?? "—"}</td>
                    <td className={NUM}>
                      {fmt.qty(m.quantity)} {m.unit}
                    </td>
                    <td className={cn(TD, "font-mono text-xs")}>{m.documentRef ?? <span className="text-muted-foreground">sin despacho</span>}</td>
                  </tr>
                ))}
                {log.materials.length === 0 && <EmptyRow colSpan={4}>Sin materiales.</EmptyRow>}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">Consumo de lo despachado a la OT con vale de salida: el parte no genera otra salida del kardex.</p>
        </Section>
      </div>

      {/* 7. Evidencias */}
      <Section
        title={
          <span className="inline-flex items-center gap-1.5">
            <Camera className="size-4" aria-hidden /> 7. Evidencias fotográficas
          </span>
        }
      >
        {log.photos.length === 0 ? (
          <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">El parte no tiene fotos.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {log.photos.map((p, i) => (
              <li key={p.id} className="overflow-hidden rounded-md border bg-card">
                <a href={p.url} target="_blank" rel="noreferrer" title="Abrir en tamaño completo">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={p.caption} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                </a>
                <p className="p-2 text-sm">
                  <span className="font-medium">Foto {i + 1}.</span> {p.caption}
                </p>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">Archivos en storage/evidencias/{wo.number}/{log.date}/ del servidor.</p>
      </Section>
    </div>
  );
}
