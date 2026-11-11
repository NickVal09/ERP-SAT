import { notFound, redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { ApprovalWorkflow } from "@/components/quotes/approval-workflow";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadApprovalPage } from "@/server/quotes/approval.queries";
import { signAction, transitionAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Aprobaciones" };

export default async function AprobacionesPage({ params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?callbackUrl=/cotizaciones/${quoteId}/aprobaciones`);
  if (!hasPermission(user, "quote", "VIEW")) notFound();

  let data: Awaited<ReturnType<typeof loadApprovalPage>>;
  try {
    data = await loadApprovalPage(quoteId, user);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") notFound();
    throw e;
  }

  return <ApprovalWorkflow data={data} transitionAction={transitionAction} signAction={signAction} />;
}
