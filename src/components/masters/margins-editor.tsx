"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { saveMarginsAction } from "@/app/(erp)/maestros/actions";
import { Button } from "@/components/ui/button";
import type { ResourceCategory } from "@/lib/engine/types";
import { CATEGORY_LABEL } from "@/lib/labels";
import { CATEGORY_DOT } from "@/lib/masters/category-style";
import { MAX_MARGIN_FACTOR, validateTiers, type TierInput } from "@/lib/masters/pricing";
import { cn, fmt } from "@/lib/utils";
import { NumberField } from "./number-field";

/** Fila editable: el inicio de cada tramo es el tope del anterior (siempre contiguos). */
interface Row {
  key: number;
  maxCost: number | null;
  factor: number;
}

let seq = 0;
const toRows = (tiers: TierInput[]): Row[] => tiers.map((t) => ({ key: ++seq, maxCost: t.maxCost, factor: t.factor }));
const toTiers = (rows: Row[]): TierInput[] =>
  rows.map((r, i) => ({
    minCost: i === 0 ? 0 : (rows[i - 1]!.maxCost ?? Number.NaN),
    maxCost: i === rows.length - 1 ? null : r.maxCost,
    factor: r.factor,
  }));

type Flash = { kind: "ok" | "error"; text: string } | null;

export function MarginsEditor({
  category,
  tiers,
  affected,
  canEdit,
}: {
  category: ResourceCategory;
  tiers: TierInput[];
  /** Recursos activos cuyo precio sale de estos tramos */
  affected: number;
  canEdit: boolean;
}) {
  const [flash, setFlash] = React.useState<Flash>(null);
  return <TierTable key={JSON.stringify(tiers)} category={category} tiers={tiers} affected={affected} canEdit={canEdit} flash={flash} setFlash={setFlash} />;
}

function TierTable({
  category,
  tiers,
  affected,
  canEdit,
  flash,
  setFlash,
}: {
  category: ResourceCategory;
  tiers: TierInput[];
  affected: number;
  canEdit: boolean;
  flash: Flash;
  setFlash: (f: Flash) => void;
}) {
  const router = useRouter();
  const initial = React.useMemo(() => toRows(tiers), [tiers]);
  const [rows, setRows] = React.useState<Row[]>(initial);
  const [pending, startTransition] = React.useTransition();

  const current = toTiers(rows);
  const validation = validateTiers(current);
  const dirty = JSON.stringify(current) !== JSON.stringify(toTiers(initial));

  const update = (key: number, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const remove = (key: number) => setRows((rs) => rs.filter((r) => r.key !== key));
  const add = () =>
    setRows((rs) => {
      if (rs.length === 0) return [{ key: ++seq, maxCost: null, factor: 1 }];
      const last = rs[rs.length - 1]!;
      const from = rs.length === 1 ? 0 : (rs[rs.length - 2]!.maxCost ?? 0);
      const cut = from > 0 ? from * 2 : 100;
      return [...rs.slice(0, -1), { ...last, maxCost: cut }, { key: ++seq, maxCost: null, factor: last.factor }];
    });

  function save() {
    setFlash(null);
    if (!validation.ok) return setFlash({ kind: "error", text: validation.error });
    startTransition(async () => {
      const res = await saveMarginsAction({ category, tiers: current });
      setFlash(res.ok ? { kind: "ok", text: res.message } : { kind: "error", text: res.error });
      if (res.ok) router.refresh();
    });
  }

  return (
    <section className="space-y-3 rounded-lg border p-4" aria-labelledby={`tiers-${category}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`tiers-${category}`} className="flex items-center gap-2 text-sm font-semibold">
          <span className={cn("size-2.5 rounded-full", CATEGORY_DOT[category])} aria-hidden />
          {CATEGORY_LABEL[category]}
        </h2>
        <span className="text-xs text-muted-foreground">
          {affected === 1 ? "1 recurso activo usa estos tramos" : `${affected} recursos activos usan estos tramos`}
          {category === "MATERIAL" && " (los de factor propio no)"}
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin tramos: el precio APU es igual al costo base.</p>
      ) : (
        <div className="overflow-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="pb-1 pr-2 font-medium">Costo desde</th>
                <th className="pb-1 pr-2 font-medium">Hasta (sin incluir)</th>
                <th className="pb-1 pr-2 font-medium">Factor</th>
                <th className="pb-1 pr-2 text-right font-medium">Margen</th>
                {canEdit && <th className="w-9 pb-1" aria-label="Quitar" />}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const t = current[i]!;
                const last = i === rows.length - 1;
                return (
                  <tr key={r.key} className="align-top">
                    <td className="py-1 pr-2 pt-2.5 font-mono tabular-nums text-muted-foreground">
                      {Number.isFinite(t.minCost) ? fmt.currency(t.minCost) : "—"}
                    </td>
                    <td className="py-1 pr-2">
                      {last ? (
                        <span className="inline-block pt-1.5 text-muted-foreground">sin tope</span>
                      ) : (
                        <NumberField
                          label={`Tope del tramo ${i + 1}`}
                          prefix="S/"
                          decimals={4}
                          value={r.maxCost}
                          nullable
                          onChange={(v) => update(r.key, { maxCost: v })}
                          disabled={!canEdit || pending}
                          className="[&>label]:sr-only"
                        />
                      )}
                    </td>
                    <td className="py-1 pr-2">
                      <NumberField
                        label={`Factor del tramo ${i + 1}`}
                        prefix="×"
                        decimals={4}
                        value={r.factor}
                        onChange={(v) => update(r.key, { factor: v ?? 0 })}
                        disabled={!canEdit || pending}
                        className="[&>label]:sr-only"
                      />
                    </td>
                    <td className="py-1 pr-2 pt-2.5 text-right font-mono tabular-nums text-muted-foreground">
                      {Number.isFinite(r.factor) ? fmt.pct(r.factor - 1) : "—"}
                    </td>
                    {canEdit && (
                      <td className="py-1">
                        <Button type="button" variant="ghost" size="icon" onClick={() => remove(r.key)} disabled={pending} aria-label={`Quitar tramo ${i + 1}`}>
                          <Trash2 aria-hidden />
                        </Button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {canEdit && dirty && !validation.ok && (
        <p className="flex items-start gap-2 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {validation.error}
        </p>
      )}

      {flash && (
        <p
          role={flash.kind === "error" ? "alert" : "status"}
          className={cn("flex items-start gap-2 text-sm", flash.kind === "ok" ? "text-emerald-700 dark:text-emerald-300" : "text-destructive")}
        >
          {flash.kind === "ok" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />}
          {flash.text}
        </p>
      )}

      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={add} disabled={pending || rows.length >= 20}>
            <Plus aria-hidden /> Agregar tramo
          </Button>
          {dirty && (
            <>
              <Button type="button" size="sm" onClick={save} disabled={pending || !validation.ok}>
                <Save aria-hidden /> {pending ? "Guardando…" : "Guardar y recalcular precios"}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setRows(initial)} disabled={pending}>
                <RotateCcw aria-hidden /> Descartar
              </Button>
            </>
          )}
        </div>
      )}
      {canEdit && dirty && (
        <p className="text-xs text-muted-foreground">
          Al guardar se recalcula el precio APU de los recursos de la categoría y queda en su historial. Las cotizaciones existentes no cambian. Factor entre 1
          (sin margen) y {MAX_MARGIN_FACTOR}.
        </p>
      )}
    </section>
  );
}
