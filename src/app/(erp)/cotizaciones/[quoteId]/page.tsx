import { redirect } from "next/navigation";

/** /cotizaciones/[id] abre el presupuesto (conserva el aviso «?creada=1» tras crearla). */
export default async function CotizacionPage({
  params,
  searchParams,
}: {
  params: Promise<{ quoteId: string }>;
  searchParams: Promise<{ creada?: string }>;
}) {
  const [{ quoteId }, { creada }] = await Promise.all([params, searchParams]);
  redirect(`/cotizaciones/${encodeURIComponent(quoteId)}/presupuesto${creada === "1" ? "?creada=1" : ""}`);
}
