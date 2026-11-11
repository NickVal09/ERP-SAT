import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, Download, HardHat, Printer, ShieldCheck, Wrench } from "lucide-react";
import { EmptyRow, PageHeader, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { AckForm } from "@/components/ssoma/ack-form";
import { PrintButton } from "@/components/ssoma/print-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LIBRARY_DOC_TYPE_LABEL } from "@/lib/labels";
import { ACTIVITY_GUIDES, findProcedure } from "@/lib/library/procedures";
import { PROCEDURE_TYPE_TITLE } from "@/lib/export/procedure-docx";
import { todayInLima } from "@/lib/quotes/new-quote";
import { PETAR_LABEL } from "@/lib/ssoma/catalog";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { employeeOptions, procedureAcks, workOrderOptions } from "@/server/ssoma/ssoma.queries";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }) {
  const p = findProcedure((await params).code);
  return { title: p ? `${p.code} ${p.title}` : "Procedimiento" };
}

export default async function ProcedurePage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ ot?: string }> }) {
  const p = findProcedure(decodeURIComponent((await params).code));
  if (!p) notFound();
  const sp = await searchParams;
  const user = (await getCurrentUser())!;
  const today = todayInLima();
  // Difusión: firmas de los trabajadores (versión vigente y anteriores)
  const canDisseminate = hasPermission(user, "ssoma", "CREATE") || hasPermission(user, "library", "CREATE");
  const acks = await procedureAcks(p.code, p.version);
  const [wos, employees] = canDisseminate ? await Promise.all([workOrderOptions(user), employeeOptions(today)]) : [[], []];
  const signedIds = acks.filter((a) => a.current).map((a) => a.employeeId);
  const usedIn = ACTIVITY_GUIDES.filter((g) => g.documents.includes(p.code));
  let n = 0;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        back={{ href: "/biblioteca", label: "Biblioteca y PETS" }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-brand-navy dark:text-brand-cyan">{p.code}</span>
            <span>{p.title}</span>
          </span>
        }
        subtitle={`${PROCEDURE_TYPE_TITLE[p.docType]} · ${p.specialty} · versión ${p.version}`}
        actions={
          <>
            <Button asChild size="sm" variant="brand">
              <a href={`/api/biblioteca/${p.code}`}>
                <Download /> Descargar Word
              </a>
            </Button>
            <PrintButton>
              <Printer /> Imprimir / PDF
            </PrintButton>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge>{LIBRARY_DOC_TYPE_LABEL[p.docType]}</Badge>
          {(p.petar ?? []).map((t) => (
            <Badge key={t} variant="warning">
              Exige PETAR: {PETAR_LABEL[t]}
            </Badge>
          ))}
          <Badge variant="outline">{acks.filter((a) => a.current).length} firma(s) de difusión (v{p.version})</Badge>
          {usedIn.map((g) => (
            <Badge key={g.activity} variant="outline">
              {g.activity}
            </Badge>
          ))}
        </div>
      </PageHeader>

      <div className="grid gap-4 md:grid-cols-2">
        <Section title={`${++n}. Objetivo`}>
          <p className="text-sm">{p.objective}</p>
        </Section>
        <Section title={`${++n}. Alcance`}>
          <p className="text-sm">{p.scope}</p>
        </Section>
      </div>

      <Section title={`${++n}. Referencias normativas`}>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {p.references.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </Section>

      <Section title={`${++n}. Responsabilidades`}>
        <Table head={["Puesto", "Responsabilidad"]} rows={p.responsibilities} />
      </Section>

      <div className="grid gap-4 md:grid-cols-2">
        <Section
          title={
            <span className="inline-flex items-center gap-1.5">
              <HardHat className="size-4" aria-hidden /> {++n}. EPP
            </span>
          }
        >
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {p.ppe.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </Section>
        <Section
          title={
            <span className="inline-flex items-center gap-1.5">
              <Wrench className="size-4" aria-hidden /> {++n}. Equipos y herramientas
            </span>
          }
        >
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {p.tools.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </Section>
      </div>

      <Section
        title={
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="size-4" aria-hidden /> {++n}. Peligros, riesgos y controles
          </span>
        }
      >
        <Table head={["Peligro / riesgo", "Medida de control"]} rows={p.hazards} />
      </Section>

      <Section title={`${++n}. Procedimiento`}>
        <div className="grid gap-3 md:grid-cols-2">
          {p.steps.map((s) => (
            <div key={s.title} className="rounded-lg border bg-card p-4">
              <h3 className="mb-2 text-sm font-semibold text-brand-blue">{s.title}</h3>
              <ol className="list-decimal space-y-1.5 pl-5 text-sm">
                {s.items.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </Section>

      <Section
        title={
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="size-4" aria-hidden /> {++n}. Criterios de aceptación
          </span>
        }
      >
        <Table head={["Control", "Criterio"]} rows={p.acceptance} />
      </Section>

      <Section title={`${++n}. Registros`}>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {p.records.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          Antes de iniciar la tarea, el supervisor difunde este documento en la charla de 5 minutos y lo anota en la bitácora del parte diario. Los valores son referencias de buena práctica y normas citadas; prevalece la especificación del
          proyecto, la hoja técnica del fabricante y los estándares del cliente.
        </p>
      </Section>

      <section id="difusion" className="scroll-mt-20 space-y-3 print:hidden">
        <Section title="Difusión del procedimiento (firma de los trabajadores)">
          {canDisseminate && (
            <AckForm
              procedureCode={p.code}
              version={p.version}
              workOrders={wos}
              employees={employees}
              signedIds={signedIds}
              today={today}
              defaultWorkOrderId={wos.some((w) => w.id === sp.ot) ? sp.ot : undefined}
            />
          )}
          <div className="overflow-auto rounded-md border">
            <table className="w-full min-w-[760px] text-sm">
              <thead className={TABLE_HEAD}>
                <tr>
                  <th className={TH}>Trabajador</th>
                  <th className={TH}>Fecha</th>
                  <th className={TH}>Versión</th>
                  <th className={TH}>Obra</th>
                  <th className={TH}>Difundió</th>
                  <th className={TH}>Firma</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {acks.length === 0 && <EmptyRow colSpan={6}>Aún no hay firmas de difusión de este procedimiento.</EmptyRow>}
                {acks.map((a) => (
                  <tr key={a.id} className={cn(!a.current && "opacity-60")}>
                    <td className={TD}>
                      {a.worker}
                      <span className="block text-xs text-muted-foreground">DNI {a.dni}</span>
                    </td>
                    <td className={TD}>{fmt.date(a.date)}</td>
                    <td className={TD}>
                      {a.version}
                      {!a.current && <span className="block text-xs text-amber-700 dark:text-amber-300">versión anterior: volver a difundir</span>}
                    </td>
                    <td className={cn(TD, "font-mono")}>{a.workOrder ?? "—"}</td>
                    <td className={TD}>{a.instructor}</td>
                    <td className={TD}>
                      {a.signature ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={a.signature} alt={`Firma de ${a.worker}`} className="h-10 rounded bg-white object-contain" />
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      </section>

      <p className="text-sm">
        <Link href="/biblioteca" className="text-brand-blue hover:underline">
          ← Volver a la biblioteca
        </Link>
      </p>
    </div>
  );
}

function Table({ head, rows }: { head: [string, string]; rows: [string, string][] }) {
  return (
    <div className="overflow-auto rounded-md border">
      <table className="w-full min-w-[560px] text-sm">
        <thead className={TABLE_HEAD}>
          <tr>
            <th className={cn(TH, "w-1/3")}>{head[0]}</th>
            <th className={TH}>{head[1]}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([a, b]) => (
            <tr key={a} className="border-t align-top">
              <td className={cn(TD, "font-medium")}>{a}</td>
              <td className={TD}>{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
