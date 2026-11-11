"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, RotateCcw, Save } from "lucide-react";
import { saveMaterialMarginAction, saveRemypeParamsAction } from "@/app/(erp)/maestros/actions";
import { Button } from "@/components/ui/button";
import { REMYPE_DEFAULTS, remypeLaborCost, type RemypeParams } from "@/lib/engine/labor-remype";
import { DEFAULT_MATERIAL_FACTOR, MAX_MARGIN_FACTOR, type MaterialMarginSetting } from "@/lib/masters/pricing";
import { cn, fmt } from "@/lib/utils";
import { NumberField } from "./number-field";

type Flash = { kind: "ok" | "error"; text: string } | null;

function FlashLine({ flash }: { flash: Flash }) {
  if (!flash) return null;
  return (
    <p
      role={flash.kind === "error" ? "alert" : "status"}
      className={cn("flex items-start gap-2 text-sm", flash.kind === "ok" ? "text-emerald-700 dark:text-emerald-300" : "text-destructive")}
    >
      {flash.kind === "ok" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />}
      {flash.text}
    </p>
  );
}

/** Guardar / descartar con transición y mensaje. */
function useSave<T>(initial: T, save: (v: T) => Promise<{ ok: true; message: string } | { ok: false; error: string }>) {
  const router = useRouter();
  const [value, setValue] = React.useState<T>(initial);
  const [flash, setFlash] = React.useState<Flash>(null);
  const [pending, startTransition] = React.useTransition();
  const dirty = JSON.stringify(value) !== JSON.stringify(initial);
  const submit = () => {
    setFlash(null);
    startTransition(async () => {
      const res = await save(value);
      setFlash(res.ok ? { kind: "ok", text: res.message } : { kind: "error", text: res.error });
      if (res.ok) router.refresh();
    });
  };
  return { value, setValue, flash, pending, dirty, submit, reset: () => setValue(initial) };
}

function Actions({ dirty, pending, onSave, onReset, label }: { dirty: boolean; pending: boolean; onSave: () => void; onReset: () => void; label: string }) {
  if (!dirty) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" onClick={onSave} disabled={pending}>
        <Save aria-hidden /> {pending ? "Guardando…" : label}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onReset} disabled={pending}>
        <RotateCcw aria-hidden /> Descartar
      </Button>
    </div>
  );
}

/** Materiales!B7 de APU.xlsx: un factor para toda la lista, o los tramos por costo. */
export function MaterialMarginEditor({ setting, affected, canEdit }: { setting: MaterialMarginSetting; affected: number; canEdit: boolean }) {
  const s = useSave(setting, saveMaterialMarginAction);
  const v = s.value;
  const set = (p: Partial<MaterialMarginSetting>) => s.setValue({ ...v, ...p });
  const disabled = !canEdit || s.pending;
  return (
    <section className="space-y-3 rounded-lg border p-4" aria-labelledby="material-margin">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="material-margin" className="text-sm font-semibold">
          Margen de materiales
        </h2>
        <span className="text-xs text-muted-foreground">
          {affected === 1 ? "1 material activo lo usa" : `${affected} materiales activos lo usan`} (los de factor propio no)
        </span>
      </div>
      <fieldset className="flex flex-wrap gap-4 text-sm" disabled={disabled}>
        <legend className="sr-only">Modo</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="material-mode" checked={v.mode === "FACTOR_UNICO"} onChange={() => set({ mode: "FACTOR_UNICO" })} />
          Factor único (APU.xlsx)
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="material-mode" checked={v.mode === "TRAMOS"} onChange={() => set({ mode: "TRAMOS" })} />
          Por tramos de costo
        </label>
      </fieldset>
      {v.mode === "FACTOR_UNICO" ? (
        <div className="flex flex-wrap items-end gap-3">
          <NumberField
            label="Factor de margen"
            prefix="×"
            decimals={4}
            value={v.factor}
            onChange={(factor) => set({ factor: factor ?? DEFAULT_MATERIAL_FACTOR })}
            disabled={disabled}
            className="w-40"
          />
          <p className="pb-2 text-xs text-muted-foreground">
            Margen {fmt.pct(v.factor - 1)} · un material de S/ 100 entra a los APU a S/ {fmt.money(100 * v.factor)}
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Cada material toma el factor del tramo de su costo (tabla «Material» más abajo).</p>
      )}
      <FlashLine flash={s.flash} />
      {canEdit && (
        <>
          <Actions dirty={s.dirty} pending={s.pending} onSave={s.submit} onReset={s.reset} label="Guardar y repreciar materiales" />
          {s.dirty && (
            <p className="text-xs text-muted-foreground">
              Precio APU = costo de lista × factor (entre 1 y {MAX_MARGIN_FACTOR}). Queda en el historial de cada material; las cotizaciones existentes no cambian.
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** Parámetros REMYPE de la hoja Personal de APU.xlsx (pequeña empresa). */
export function RemypeParamsEditor({ params, affected, canEdit }: { params: RemypeParams; affected: number; canEdit: boolean }) {
  const s = useSave(params, saveRemypeParamsAction);
  const v = s.value;
  const set = (p: Partial<RemypeParams>) => s.setValue({ ...v, ...p });
  const disabled = !canEdit || s.pending;
  // Ejemplo: operario con la RMV, asignación familiar y sin sobretiempo
  const example = React.useMemo(() => {
    try {
      return remypeLaborCost({ monthlySalary: v.rmv, familyAllowance: Number(v.rmv) * Number(v.familyAllowancePct), dailyHours: v.ordinaryHours }, v);
    } catch {
      return null;
    }
  }, [v]);
  const field = (k: keyof RemypeParams, label: string, opts: { prefix?: string; suffix?: string; decimals?: number; percent?: boolean } = {}) => (
    <NumberField
      label={label}
      value={Number(v[k])}
      decimals={opts.decimals ?? 2}
      prefix={opts.prefix}
      suffix={opts.suffix}
      percent={opts.percent}
      onChange={(x) => set({ [k]: x ?? REMYPE_DEFAULTS[k] } as Partial<RemypeParams>)}
      disabled={disabled}
    />
  );
  return (
    <section className="space-y-3 rounded-lg border p-4" aria-labelledby="remype-params">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="remype-params" className="text-sm font-semibold">
          Parámetros REMYPE (planilla)
        </h2>
        <span className="text-xs text-muted-foreground">{affected === 1 ? "1 puesto MYPE activo" : `${affected} puestos MYPE activos`}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {field("rmv", "RMV", { prefix: "S/" })}
        {field("familyAllowancePct", "Asig. familiar", { percent: true, suffix: "% RMV" })}
        {field("ctsFactor", "CTS (sueldos/año)", { decimals: 4 })}
        {field("gratificationFactor", "Gratificación (sueldos/año)", { decimals: 4 })}
        {field("holidayDaysPerYear", "Feriados", { suffix: "días/año", decimals: 0 })}
        {field("vacationDaysPerYear", "Vacaciones", { suffix: "días/año", decimals: 0 })}
        {field("ordinaryHours", "Jornada ordinaria", { suffix: "h", decimals: 2 })}
      </div>
      {example && (
        <p className="text-xs text-muted-foreground">
          Ejemplo con la RMV y asignación familiar: costo mensual S/ {fmt.money(example.monthlyCost)} · día S/{" "}
          {fmt.money(example.dailyCost)} · hora S/ {fmt.money(example.hourlyCost)}
        </p>
      )}
      <FlashLine flash={s.flash} />
      {canEdit && (
        <>
          <Actions dirty={s.dirty} pending={s.pending} onSave={s.submit} onReset={s.reset} label="Guardar y recalcular planilla" />
          {s.dirty && (
            <p className="text-xs text-muted-foreground">
              Se recalcula el costo por hora y por día de cada puesto MYPE; quien percibe asignación familiar la actualiza al % de la nueva RMV. Las
              cotizaciones existentes no cambian.
            </p>
          )}
        </>
      )}
    </section>
  );
}
