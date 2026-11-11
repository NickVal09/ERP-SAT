import { redirect } from "next/navigation";

/** Ruta anterior del parte diario: ahora vive en /operaciones/partes/nuevo. */
export default async function LegacyDailyLogPage({ params }: { params: Promise<{ workOrderId: string }> }) {
  const { workOrderId } = await params;
  redirect(`/operaciones/partes/nuevo?ot=${encodeURIComponent(workOrderId)}`);
}
