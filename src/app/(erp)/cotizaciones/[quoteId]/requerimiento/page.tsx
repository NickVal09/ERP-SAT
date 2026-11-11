import { notFound, redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { RequirementView } from "@/components/quotes/requirement-view";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { loadQuoteRequirement } from "@/server/quotes/requirement.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Requerimiento de recursos" };

export default async function RequerimientoPage({ params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?callbackUrl=/cotizaciones/${quoteId}/requerimiento`);
  if (!hasPermission(user, "quote", "VIEW") && !hasPermission(user, "requisition", "VIEW")) notFound();

  let data: Awaited<ReturnType<typeof loadQuoteRequirement>>;
  try {
    data = await loadQuoteRequirement(prisma, quoteId);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") notFound();
    throw e;
  }
  return <RequirementView data={data} />;
}
