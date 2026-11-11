"use client";

import * as React from "react";
import { Calculator } from "lucide-react";
import { NumericCell } from "./numeric-cell";
import type { EditorCalcParams } from "./editor-state";

/**
 * Parámetros de cálculo de la revisión (cabecera de la hoja Gastos Generales de APU.xlsx):
 * método, plazo de ejecución (TIEMPO de los GG por día) y tipo de cambio de la oferta.
 */
export function CalcParamsBar({
  params,
  currency,
  workingDays,
  readOnly,
  onChange,
}: {
  params: EditorCalcParams;
  currency: "PEN" | "USD";
  workingDays: number;
  readOnly: boolean;
  onChange: (patch: Partial<EditorCalcParams>) => void;
}) {
  const sat = params.calcMethod === "SAT_APU";
  const box = "inline-block w-24 rounded-md border bg-background";
  return (
    <section aria-label="Parámetros de cálculo" className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md border bg-muted/30 px-3 py-1.5 text-sm">
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Calculator className="size-3.5" /> Parámetros de cálculo
      </span>
      <label className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">Método</span>
        <select
          className="h-7 rounded-sm border border-input bg-background px-1 text-xs disabled:opacity-60"
          value={params.calcMethod}
          disabled={readOnly || sat}
          title={sat ? "Reglas del libro maestro APU.xlsx" : "Convención S10: cambie a APU.xlsx para usar REMYPE, GG por plazo, % GG exigido y TC"}
          onChange={(e) => {
            const calcMethod = e.target.value as EditorCalcParams["calcMethod"];
            if (calcMethod === "SAT_APU" && !window.confirm("¿Pasar esta revisión al cálculo APU.xlsx? Los costos se recalculan sin redondeo intermedio y no se puede volver a S10.")) return;
            onChange({ calcMethod });
          }}
        >
          <option value="SAT_APU">APU.xlsx (SAT)</option>
          <option value="S10">S10 (anterior)</option>
        </select>
      </label>
      <label className="flex items-center gap-2" title="Plazo de ejecución ofertado: es el TIEMPO de los gastos generales por día">
        <span className="text-xs text-muted-foreground">Plazo (días calendario)</span>
        <span className={box}>
          <NumericCell
            aria-label="Plazo de ejecución en días"
            value={params.executionDays ?? workingDays}
            decimals={0}
            min={1}
            readOnly={readOnly}
            className={params.executionDays == null ? "h-7 italic text-muted-foreground" : "h-7"}
            onCommit={(v) => onChange({ executionDays: v > 0 ? Math.round(v) : null })}
          />
        </span>
        {params.executionDays == null && <span className="text-xs text-muted-foreground">= días hábiles del cronograma</span>}
      </label>
      {currency === "USD" && (
        <label className="flex items-center gap-2" title="Tipo de cambio SBS del día: los precios base están en soles">
          <span className="text-xs text-muted-foreground">TC (S/ por US$)</span>
          <span className={box}>
            <NumericCell
              aria-label="Tipo de cambio"
              value={params.exchangeRate ?? 0}
              decimals={3}
              min={0}
              readOnly={readOnly}
              onCommit={(v) => onChange({ exchangeRate: v > 0 ? v : null })}
            />
          </span>
        </label>
      )}
      <span className="text-xs text-muted-foreground">
        {sat
          ? currency === "USD"
            ? "Precios base en S/; oferta en US$ = ROUND(costo × k ÷ TC, 2)."
            : "Oferta en S/ = ROUND(costo × k, 2)."
          : "Redondeo S10 a 2 decimales en cada paso."}
      </span>
    </section>
  );
}
