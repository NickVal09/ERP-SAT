import Link from "next/link";
import { notFound } from "next/navigation";
import { Printer } from "lucide-react";
import { PageHeader, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { PermitCloseActions, PermitSignSlot } from "@/components/ssoma/permit-actions";
import { SignatureBox } from "@/components/ssoma/signature-pad";
import { PrintButton } from "@/components/ssoma/print-button";
import { Badge } from "@/components/ui/badge";
import { canAccessWorkOrder } from "@/lib/operations/scope";
import { canSignAs, canSsoma, PETAR_SIGNERS, SIGNER_LABEL } from "@/lib/ssoma/access";
import { PERMIT_STATUS_LABEL, PERMIT_STATUS_VARIANT, PETAR_LABEL } from "@/lib/ssoma/catalog";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser } from "@/server/auth/rbac";
import { permitDetail } from "@/server/ssoma/ssoma.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "PETAR" };

const ANSWER_LABEL = { SI: "Sí", NO: "No", NA: "N.A." } as const;

export default async function PermitPage({ params }: { params: Promise<{ id: string }> }) {
  const user = (await getCurrentUser())!;
  const p = await permitDetail((await params).id);
  if (!p || !canAccessWorkOrder(user, p.workOrder)) notFound();
  const woOpen = ["PLANIFICADA", "LIBERADA", "EN_EJECUCION"].includes(p.workOrder.status);
  const canAct = canSsoma(user, "CREATE") && woOpen;
  // Firmar es autorizar (ssoma:APPROVE): residente, gerencia técnica y SSOMA
  const canSign = canSsoma(user, "APPROVE") && woOpen;

  return (
    <div className="space-y-5 print:space-y-3">
      <PageHeader
        back={{ href: "/ssoma/petar", label: "PETAR" }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{p.number}</span> {PETAR_LABEL[p.type]}
            <Badge variant={PERMIT_STATUS_VARIANT[p.status] ?? "outline"}>{PERMIT_STATUS_LABEL[p.status] ?? p.status}</Badge>
          </span>
        }
        subtitle={
          <>
            <Link className="font-mono hover:underline" href={`/ssoma/legajo/${p.workOrder.id}`}>
              {p.workOrder.number}
            </Link>{" "}
            · {p.workOrder.title} · {fmt.date(p.workDate)}
            {p.startTime && ` · ${p.startTime}–${p.endTime ?? ""}`}
          </>
        }
        actions={
          <PrintButton>
            <Printer /> Imprimir
          </PrintButton>
        }
      >
        {p.status === "ANULADO" && p.closeNote && <p className="text-sm text-muted-foreground">Anulado: {p.closeNote}</p>}
        {p.status === "CERRADO" && <p className="text-sm text-muted-foreground">Cerrado {p.closedAt && fmt.dateTime(p.closedAt)}{p.closeNote ? `: ${p.closeNote}` : ""}</p>}
      </PageHeader>

      <dl className="grid gap-3 rounded-md border bg-card p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-xs text-muted-foreground">Lugar</dt>
          <dd>{p.location}</dd>
        </div>
        <div className="sm:col-span-2 lg:col-span-3">
          <dt className="text-xs text-muted-foreground">Trabajo</dt>
          <dd className="whitespace-pre-line">{p.description}</dd>
        </div>
        <div className="sm:col-span-2 lg:col-span-4">
          <dt className="text-xs text-muted-foreground">Partidas cubiertas</dt>
          <dd>{p.tasks.length ? p.tasks.join(" · ") : "Toda la OT en la fecha"}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-xs text-muted-foreground">EPP verificado</dt>
          <dd>{p.ppe.join(", ") || "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Emitido por</dt>
          <dd>
            {p.createdBy} · {fmt.dateTime(p.createdAt)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Autorizado</dt>
          <dd>{p.authorizedAt ? fmt.dateTime(p.authorizedAt) : "Pendiente de firmas"}</dd>
        </div>
      </dl>

      <Section title="Condiciones críticas verificadas">
        <div className="overflow-auto rounded-md border">
          <table className="w-full text-sm">
            <tbody className="divide-y">
              {p.checklist.map((c) => (
                <tr key={c.key}>
                  <td className={TD}>{c.label}</td>
                  <td className={cn(TD, "w-20 text-right font-medium", c.answer === "NO" ? "text-destructive" : "")}>{c.answer ? ANSWER_LABEL[c.answer] : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title={`Personal autorizado (${p.workers.length})`}>
        <div className="overflow-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Trabajador</th>
                <th className={TH}>DNI</th>
                <th className={TH}>Cargo</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {p.workers.map((w) => (
                <tr key={w.id}>
                  <td className={TD}>{w.name}</td>
                  <td className={cn(TD, "font-mono")}>{w.dni}</td>
                  <td className={TD}>{w.jobTitle}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Firmas de autorización">
        <div className="grid gap-3 md:grid-cols-2">
          {PETAR_SIGNERS.map((role) => {
            const s = p.signatures.find((x) => x.role === role);
            return (
              <div key={role} className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{SIGNER_LABEL[role]}</p>
                {s ? (
                  <SignatureBox src={s.src} name={s.signerName} signedAt={s.signedAt} />
                ) : p.status === "BORRADOR" && canSign && canSignAs(user, role) ? (
                  <div className="print:hidden">
                    <PermitSignSlot permitId={p.id} role={role as "SUPERVISOR_SSOMA" | "RESIDENTE"} label={SIGNER_LABEL[role]} defaultName={user.name ?? ""} />
                  </div>
                ) : (
                  <SignatureBox src={null} name="Pendiente" role={p.status === "BORRADOR" ? `Firma el ${SIGNER_LABEL[role].toLowerCase()}` : undefined} />
                )}
              </div>
            );
          })}
        </div>
      </Section>

      {canAct && ["BORRADOR", "AUTORIZADO"].includes(p.status) && (
        <div className="print:hidden">
          <PermitCloseActions permitId={p.id} status={p.status} />
        </div>
      )}
    </div>
  );
}
