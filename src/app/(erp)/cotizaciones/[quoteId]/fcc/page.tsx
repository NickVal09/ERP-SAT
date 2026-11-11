import { notFound, redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { FccWorkspace } from "@/components/documents/fcc-workspace";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadFccPage } from "@/server/documents/fcc.queries";
import { generateFccAction, removeLogoAction, saveCompanyAction, saveLogoAction, saveTermsAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "FCC" };

export default async function FccPage({ params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?callbackUrl=/cotizaciones/${quoteId}/fcc`);
  if (!hasPermission(user, "quote", "VIEW")) notFound();

  let data: Awaited<ReturnType<typeof loadFccPage>>;
  try {
    data = await loadFccPage(quoteId, user);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") notFound();
    throw e;
  }

  return (
    <FccWorkspace
      data={data}
      saveTermsAction={saveTermsAction}
      generateAction={generateFccAction}
      saveCompanyAction={saveCompanyAction}
      saveLogoAction={saveLogoAction}
      removeLogoAction={removeLogoAction}
    />
  );
}
