import { notFound, redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { SupplyPlanView } from "@/components/logistics/supply-plan-view";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadInsumosPage } from "@/server/logistics/insumos.queries";
import { cancelRequisitionAction, generateRequisitionAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Explosión de insumos" };

export default async function InsumosPage({ params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?callbackUrl=/cotizaciones/${quoteId}/insumos`);
  if (!hasPermission(user, "quote", "VIEW") && !hasPermission(user, "requisition", "VIEW")) notFound();

  let data: Awaited<ReturnType<typeof loadInsumosPage>>;
  try {
    data = await loadInsumosPage(quoteId, user);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") notFound();
    throw e;
  }

  return <SupplyPlanView data={data} generateAction={generateRequisitionAction} cancelAction={cancelRequisitionAction} />;
}
