import { notFound, redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { BudgetEditor } from "@/components/budget/budget-editor";
import { Toast } from "@/components/ui/toast";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadFieldAntecedents } from "@/server/quotes/antecedents.queries";
import { loadBudgetEditorData } from "@/server/quotes/budget.queries";
import { prisma } from "@/server/db";
import { stockPositions } from "@/server/logistics/supply-plan";
import { createRevisionAction, currentPricesAction, saveBudgetAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function PresupuestoPage({
  params,
  searchParams,
}: {
  params: Promise<{ quoteId: string }>;
  searchParams: Promise<{ creada?: string; antecedentes?: string; tdr?: string }>;
}) {
  const [{ quoteId }, { creada, antecedentes: openAntecedents, tdr }] = await Promise.all([params, searchParams]);
  const user = await getCurrentUser();
  if (!user) redirect(`/login?callbackUrl=/cotizaciones/${quoteId}/presupuesto`);
  if (!hasPermission(user, "apu", "VIEW")) notFound();

  let data: Awaited<ReturnType<typeof loadBudgetEditorData>>;
  try {
    data = await loadBudgetEditorData(quoteId);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") notFound();
    throw e;
  }

  // Semáforo de stock de los materiales (físico y disponible para este proyecto)
  const materialIds = data.resources.filter((r) => r.category === "MATERIAL").map((r) => r.id);
  const [positions, antecedents] = await Promise.all([
    stockPositions(prisma, quoteId, materialIds),
    // TDR y visita técnica: antecedentes para costear (los ve quien puede ver cotizaciones)
    hasPermission(user, "quote", "VIEW") ? loadFieldAntecedents(quoteId) : Promise.resolve(null),
  ]);
  const stock = Object.fromEntries([...positions].map(([id, p]) => [id, { physical: Number(p.physical ?? 0), available: Number(p.available) }] as const));

  // Sin permiso de edición → mismo editor en solo lectura
  const quote = hasPermission(user, "apu", "UPDATE") ? data.quote : { ...data.quote, isLocked: true };

  return (
    <>
      <BudgetEditor
        quote={quote}
        initial={data.initial}
        resources={data.resources}
        stock={stock}
        saveAction={saveBudgetAction}
        createRevisionAction={createRevisionAction}
        currentPricesAction={currentPricesAction}
        antecedents={antecedents && { data: antecedents, open: openAntecedents != null, docId: tdr ?? null }}
      />
      {creada === "1" && (
        <Toast
          title={`Cotización ${data.quote.code} Rev ${data.quote.revision} creada`}
          description="Revise las partidas y emita el FCC o el documento Word cuando esté lista."
          clearParam="creada"
        />
      )}
    </>
  );
}
