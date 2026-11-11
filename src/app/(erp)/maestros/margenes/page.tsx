import { notFound } from "next/navigation";
import { MarginsEditor } from "@/components/masters/margins-editor";
import { MaterialMarginEditor, RemypeParamsEditor } from "@/components/masters/pricing-settings";
import { CATEGORY_DOT } from "@/lib/masters/category-style";
import { CATEGORY_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadMarginsData } from "@/server/masters/margins.service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Márgenes" };

export default async function MargenesPage() {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "resource", "VIEW")) notFound();
  const canEdit = hasPermission(user, "settings", "UPDATE");
  const data = await loadMarginsData();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Márgenes y parámetros de precio</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Precio APU = costo base × factor. Los materiales usan el factor único del libro maestro APU.xlsx (1.30 por defecto) o los tramos de costo; la mano de
          obra MYPE se calcula con los parámetros REMYPE.
          {!canEdit && " Solo un administrador puede cambiar estos valores."}
        </p>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <MaterialMarginEditor setting={data.materialMargin} affected={data.generalMaterials} canEdit={canEdit} />
        <RemypeParamsEditor params={data.remype} affected={data.mypeLabor} canEdit={canEdit} />
      </div>
      <h2 className="pt-2 text-base font-semibold">Márgenes por tramo de costo</h2>
      <div className="grid gap-4 xl:grid-cols-2">
        {(["MATERIAL", "EQUIPO_HERRAMIENTA", "MANO_DE_OBRA"] as const).map((c) => (
          <MarginsEditor key={c} category={c} tiers={data.tiers[c]} affected={data.tierPriced[c]} canEdit={canEdit} />
        ))}
        <section className="space-y-2 rounded-lg border p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <span className={cn("size-2.5 rounded-full", CATEGORY_DOT.SUBCONTRATO)} aria-hidden />
            {CATEGORY_LABEL.SUBCONTRATO}
          </h2>
          <p className="text-sm text-muted-foreground">Cada subcontrato define su propio factor en su ficha; no usa tramos.</p>
        </section>
      </div>
    </div>
  );
}
