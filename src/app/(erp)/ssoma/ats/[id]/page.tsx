import Link from "next/link";
import { notFound } from "next/navigation";
import { Printer } from "lucide-react";
import { PageHeader, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { PrintButton } from "@/components/ssoma/print-button";
import { SignatureBox } from "@/components/ssoma/signature-pad";
import { SHIFT_LABEL } from "@/lib/ssoma/catalog";
import { cn, fmt } from "@/lib/utils";
import { canAccessWorkOrder } from "@/lib/operations/scope";
import { getCurrentUser } from "@/server/auth/rbac";
import { atsDetail } from "@/server/ssoma/ssoma.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "ATS" };

export default async function AtsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = (await getCurrentUser())!;
  const a = await atsDetail((await params).id);
  if (!a || !canAccessWorkOrder(user, a.workOrder)) notFound();
  return (
    <div className="space-y-5">
      <PageHeader
        back={{ href: "/ssoma/ats", label: "ATS" }}
        title={
          <span>
            <span className="font-mono">{a.number}</span> · {a.activity}
          </span>
        }
        subtitle={
          <>
            <Link className="font-mono hover:underline" href={`/ssoma/legajo/${a.workOrder.id}`}>
              {a.workOrder.number}
            </Link>{" "}
            · {a.workOrder.title} · {fmt.date(a.workDate)} (turno {SHIFT_LABEL[a.shift]?.toLowerCase()}){a.location && ` · ${a.location}`}
          </>
        }
        actions={
          <PrintButton>
            <Printer /> Imprimir
          </PrintButton>
        }
      />
      {a.task && <p className="text-sm">Partida: {a.task}</p>}
      <Section title="Pasos, peligros y controles">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[720px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={cn(TH, "w-10")}>N°</th>
                <th className={TH}>Paso de la tarea</th>
                <th className={TH}>Peligros / riesgos</th>
                <th className={TH}>Controles</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {a.steps.map((s, i) => (
                <tr key={i} className="align-top">
                  <td className={cn(TD, "font-mono")}>{i + 1}</td>
                  <td className={TD}>{s.step}</td>
                  <td className={TD}>{s.hazards}</td>
                  <td className={TD}>{s.controls}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <p className="text-sm">
        <span className="text-muted-foreground">EPP:</span> {a.ppe.join(", ") || "—"}
      </p>
      <Section title={`Cuadrilla (${a.workers.length})`}>
        <ul className="grid gap-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {a.workers.map((w) => (
            <li key={w.id} className="rounded border bg-card px-2 py-1">
              {w.name} <span className="text-xs text-muted-foreground">· DNI {w.dni} · {w.jobTitle}</span>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Firma">
        <div className="grid max-w-md gap-3">
          {a.signatures.map((s) => (
            <SignatureBox key={s.id} src={s.src} name={s.signerName} role="Supervisor responsable" signedAt={s.signedAt} />
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Registrado por {a.createdBy} · {fmt.dateTime(a.createdAt)}
        </p>
      </Section>
    </div>
  );
}
