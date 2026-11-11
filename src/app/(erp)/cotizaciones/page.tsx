import Link from "next/link";
import { notFound } from "next/navigation";
import { PenLine, Plus } from "lucide-react";
import { DeleteProjectButton } from "@/components/quotes/delete-project-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Toast } from "@/components/ui/toast";
import { Hint } from "@/components/ui/tooltip";
import { approvalOutcome, canSignStage } from "@/lib/engine/apu-engine";
import { STAGE_LABEL, STATUS_LABEL } from "@/lib/labels";
import { quoteStatusHint } from "@/lib/ui/help-texts";
import { fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { prisma } from "@/server/db";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cotizaciones" };

export default async function CotizacionesPage({ searchParams }: { searchParams: Promise<{ eliminado?: string }> }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "quote", "VIEW")) notFound();
  const { eliminado } = await searchParams;
  const isAdmin = user.roles.includes("ADMIN");
  const mayApprove = hasPermission(user, "quote", "APPROVE");
  const mayCreate = hasPermission(user, "quote", "CREATE");

  const quotes = await prisma.projectQuote.findMany({
    orderBy: [{ code: "desc" }, { revisionNumber: "desc" }],
    take: 200,
    select: {
      id: true, code: true, revision: true, title: true, status: true, isLocked: true, currency: true,
      cacheTotal: true, quoteDate: true, client: { select: { businessName: true } },
      approvals: { select: { stage: true, decision: true, approverId: true } },
    },
  });

  const rows = quotes.map((q) => {
    const pending = q.status === "EN_REVISION" ? approvalOutcome(q.approvals) : null;
    const nextStage = pending?.outcome === "PENDIENTE" ? pending.nextStage : null;
    const myTurn = nextStage != null && mayApprove && canSignStage(user, nextStage, q.approvals).ok;
    return { ...q, nextStage, myTurn };
  });
  const myTurnCount = rows.filter((r) => r.myTurn).length;
  // El borrado es por proyecto (todas las revisiones): el botón va en la fila de la revisión más reciente
  const seen = new Set<string>();
  const latestRevision = new Set(rows.filter((r) => !seen.has(r.code) && seen.add(r.code)).map((r) => r.id));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold">Cotizaciones</h1>
          {myTurnCount > 0 && (
            <p className="text-sm text-amber-700 dark:text-amber-300">
              <PenLine className="mr-1 inline size-4" />
              {myTurnCount === 1 ? "1 cotización espera su firma" : `${myTurnCount} cotizaciones esperan su firma`}
            </p>
          )}
        </div>
        {mayCreate && (
          <Button asChild variant="brand">
            <Link href="/cotizaciones/nueva">
              <Plus /> Nueva Cotización
            </Link>
          </Button>
        )}
      </div>
      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-brand-navy text-left text-xs uppercase tracking-wide text-white">
            <tr>
              <th className="px-3 py-2 font-medium">Código</th>
              <th className="px-3 py-2 font-medium">Proyecto</th>
              <th className="px-3 py-2 font-medium">Cliente</th>
              <th className="px-3 py-2 font-medium">Estado</th>
              <th className="px-3 py-2 text-right font-medium">Total</th>
              {isAdmin && <th className="w-12 px-3 py-2 font-medium"><span className="sr-only">Acciones</span></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((q) => (
              <tr key={q.id} className="border-t hover:bg-accent/50">
                <td className="whitespace-nowrap px-3 py-2 font-mono">
                  <Link className="underline-offset-2 hover:underline" href={`/cotizaciones/${q.id}/presupuesto`}>
                    {q.code} Rev {q.revision}
                  </Link>
                </td>
                <td className="px-3 py-2">{q.title}</td>
                <td className="px-3 py-2 text-muted-foreground">{q.client.businessName}</td>
                <td className="px-3 py-2">
                  <Hint help={quoteStatusHint(q.status, q.nextStage, q.myTurn)} side="left" asChild>
                    <Link href={`/cotizaciones/${q.id}/aprobaciones`} className="inline-flex flex-wrap items-center gap-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <Badge variant={q.isLocked ? "secondary" : "outline"}>{STATUS_LABEL[q.status]}</Badge>
                      {q.myTurn ? (
                        <Badge variant="warning">
                          <PenLine className="size-3" /> Su firma
                        </Badge>
                      ) : (
                        q.nextStage && <span className="text-xs text-muted-foreground">espera {STAGE_LABEL[q.nextStage]}</span>
                      )}
                    </Link>
                  </Hint>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">{fmt.currency(q.cacheTotal.toNumber(), q.currency)}</td>
                {isAdmin && <td className="px-1 py-1 text-right">{latestRevision.has(q.id) && <DeleteProjectButton quoteId={q.id} code={q.code} compact afterDelete="list" />}</td>}
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={isAdmin ? 6 : 5} className="p-8 text-center text-muted-foreground">
                  Sin cotizaciones.{mayCreate && " Use «Nueva Cotización» para crear la primera."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {eliminado && <Toast title="Proyecto eliminado" description={`${eliminado} y todo lo vinculado se borraron. El kardex de almacén se conservó.`} clearParam="eliminado" />}
    </div>
  );
}
