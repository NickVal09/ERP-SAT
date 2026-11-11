import { notFound, redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { TdrWorkspace } from "@/components/quotes/tdr-workspace";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadTdrPage } from "@/server/quotes/antecedents.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "TDR y visita técnica" };

export default async function TdrPage({ params, searchParams }: { params: Promise<{ quoteId: string }>; searchParams: Promise<{ seccion?: string }> }) {
  const [{ quoteId }, { seccion }] = await Promise.all([params, searchParams]);
  const user = await getCurrentUser();
  if (!user) redirect(`/login?callbackUrl=/cotizaciones/${quoteId}/tdr`);
  if (!hasPermission(user, "quote", "VIEW")) notFound();

  let data: Awaited<ReturnType<typeof loadTdrPage>>;
  try {
    data = await loadTdrPage(quoteId, user);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") notFound();
    throw e;
  }
  return <TdrWorkspace data={data} initialSection={seccion === "visita" ? "visita" : "tdr"} />;
}
