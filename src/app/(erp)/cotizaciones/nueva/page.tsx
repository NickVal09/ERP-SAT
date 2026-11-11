import { notFound, redirect } from "next/navigation";
import { NewQuoteForm } from "@/components/quotes/new-quote-form";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadNewQuoteForm } from "@/server/quotes/quote-create.queries";
import { createQuoteAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nueva cotización" };

export default async function NuevaCotizacionPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?callbackUrl=/cotizaciones/nueva");
  if (!hasPermission(user, "quote", "CREATE")) notFound();

  const data = await loadNewQuoteForm(user);
  return <NewQuoteForm data={data} action={createQuoteAction} />;
}
