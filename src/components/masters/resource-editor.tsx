"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Info, Lock, Power, RotateCcw, Save } from "lucide-react";
import { saveResourceAction, setResourceActiveAction } from "@/app/(erp)/maestros/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  CATEGORY_LABEL,
  CATEGORY_SINGULAR,
  DISCIPLINE_LABEL,
  LABOR_CATEGORY_LABEL,
  OWNERSHIP_LABEL,
  PRICE_SOURCE_LABEL,
  STATUS_LABEL,
} from "@/lib/labels";
import { CATEGORY_DOT } from "@/lib/masters/category-style";
import { MAX_MARGIN_FACTOR, priceResource, type Pricing, type TierInput } from "@/lib/masters/pricing";
import { REMYPE_DEFAULTS, REMYPE_RATE_DEFAULTS, type RemypeParams } from "@/lib/engine/labor-remype";
import { cn, fmt } from "@/lib/utils";
import type { ResourceEditorData } from "@/server/masters/resources.queries";
import { FlashBanner, Labeled, Section, SelectField, TextField, textareaClass, type Flash } from "./form-parts";
import { NumberField } from "./number-field";
import {
  buildPayload,
  fingerprint,
  initialState,
  pricingInput,
  type Discipline,
  type EquipmentForm,
  type FormState,
  type LaborForm,
  type MaterialForm,
  type PriceSource,
  type SubcontractForm,
} from "./resource-form";

// --- Piezas de formulario (ver form-parts.tsx) -------------------------------------------

const grid = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3";
const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));

function Breakdown({ rows, currency }: { rows: ([string, number] | [string, number, "total" | "sub"] | null)[]; currency: "PEN" | "USD" }) {
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.filter(Boolean).map((row) => {
          const [label, value, kind] = row!;
          return (
            <tr key={label} className={cn(kind && "border-t", kind === "total" && "font-semibold")}>
              <td className={cn("py-1 pr-3", !kind && "text-muted-foreground")}>{label}</td>
              <td className="py-1 text-right font-mono tabular-nums">{fmt.currency(value, currency)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// --- Secciones por categoría ---------------------------------------------------------

/** Pasa la ficha al régimen REMYPE con las tasas de la hoja Personal de APU.xlsx. */
function remypePatch(value: LaborForm, params: RemypeParams): Partial<LaborForm> {
  return {
    regime: "MYPE",
    familyAllowance: value.familyAllowance || Number(params.rmv) * Number(params.familyAllowancePct),
    gratificationBonusRate: REMYPE_RATE_DEFAULTS.gratificationBonusRate,
    essaludRate: REMYPE_RATE_DEFAULTS.essaludRate,
    sctrPensionRate: REMYPE_RATE_DEFAULTS.sctrPensionRate,
    sctrHealthRate: REMYPE_RATE_DEFAULTS.sctrHealthRate,
    lifeInsuranceRate: REMYPE_RATE_DEFAULTS.lifeInsuranceRate,
    otherChargesRate: REMYPE_RATE_DEFAULTS.senatiRate,
    overtimeTier1Hours: REMYPE_RATE_DEFAULTS.overtimeTier1Hours,
    overtimeTier1Factor: REMYPE_RATE_DEFAULTS.overtimeTier1Factor,
    overtimeTier2Factor: REMYPE_RATE_DEFAULTS.overtimeTier2Factor,
    eppMonthly: value.eppMonthly || REMYPE_RATE_DEFAULTS.eppMonthly,
    medicalExamMonthly: value.medicalExamMonthly || REMYPE_RATE_DEFAULTS.medicalExamMonthly,
  };
}

function RegimeSwitch({ value, set, disabled, params }: { value: LaborForm; set: (patch: Partial<LaborForm>) => void; disabled: boolean; params: RemypeParams }) {
  return (
    <Section title="Régimen laboral" description="Define cómo se calcula el costo de la hora-hombre.">
      <div className={grid}>
        <SelectField
          label="Régimen"
          value={value.regime ?? "REGIMEN_GENERAL"}
          onChange={(v) => {
            if (v === "MYPE") set(remypePatch(value, params));
            else if (v === "REGIMEN_GENERAL") set({ regime: "REGIMEN_GENERAL" });
          }}
          options={[
            { value: "MYPE" as const, label: "Pequeña empresa REMYPE (APU.xlsx)" },
            { value: "REGIMEN_GENERAL" as const, label: "Régimen general (tasas)" },
          ]}
          disabled={disabled}
        />
      </div>
    </Section>
  );
}

function RemypeLaborSection({
  value,
  set,
  pricing,
  disabled,
  currency,
  params,
}: {
  value: LaborForm;
  set: (patch: Partial<LaborForm>) => void;
  pricing: Pricing | null;
  disabled: boolean;
  currency: "PEN" | "USD";
  params: RemypeParams;
}) {
  const pct = (key: keyof LaborForm, label: string, hint?: string) => (
    <NumberField label={label} percent decimals={4} value={value[key] as number} onChange={(v) => set({ [key]: v ?? 0 })} disabled={disabled} hint={hint} />
  );
  const money = (key: keyof LaborForm, label: string, hint?: string) => (
    <NumberField label={label} prefix="S/" decimals={2} value={value[key] as number} onChange={(v) => set({ [key]: v ?? 0 })} disabled={disabled} hint={hint} />
  );
  const af = Number(params.rmv) * Number(params.familyAllowancePct);
  const r = pricing?.remype;
  const money4 = (n: number) => `${currency === "PEN" ? "S/" : "US$"} ${fmt.qty(n)}`;
  return (
    <>
      <Section
        title="Remuneración"
        description={`Pequeña empresa REMYPE: CTS ×${params.ctsFactor} y gratificaciones ×${params.gratificationFactor}, vacaciones de ${params.vacationDaysPerYear} días y ${params.holidayDaysPerYear} feriados al año; RMV S/ ${fmt.money(Number(params.rmv))}. Estos parámetros se cambian en Maestros › Márgenes.`}
      >
        <div className={grid}>
          <SelectField
            label="Categoría"
            value={value.laborCategory}
            onChange={(v) => v && set({ laborCategory: v })}
            options={options(LABOR_CATEGORY_LABEL) as { value: LaborForm["laborCategory"]; label: string }[]}
            disabled={disabled}
          />
          <NumberField label="Salario mensual" prefix="S/" decimals={2} value={value.monthlySalary} onChange={(v) => set({ monthlySalary: v ?? 0 })} disabled={disabled} />
          <div className="space-y-1">
            <NumberField
              label="Asignación familiar"
              prefix="S/"
              decimals={2}
              value={value.familyAllowance}
              onChange={(v) => set({ familyAllowance: v ?? 0 })}
              disabled={disabled}
              hint={`Ley 25129: ${fmt.pct(Number(params.familyAllowancePct))} de la RMV; 0 si no corresponde.`}
            />
            {!disabled && value.familyAllowance !== af && (
              <button type="button" className="text-xs text-primary hover:underline" onClick={() => set({ familyAllowance: af })}>
                Usar S/ {fmt.money(af)}
              </button>
            )}
          </div>
          <NumberField
            label="Total de horas diarias"
            suffix="h"
            decimals={2}
            value={value.dailyHours}
            onChange={(v) => set({ dailyHours: v ?? 0 })}
            disabled={disabled}
            hint={`Más de ${params.ordinaryHours} h genera sobretiempo: 25 % las 2 primeras y 35 % las siguientes.`}
          />
        </div>
      </Section>

      <Section
        title="Pólizas, seguros y aportes"
        description="EsSalud sobre sueldo + asignación familiar + sobretiempo + feriados + vacaciones; los demás sobre sueldo + asignación + sobretiempo + feriados."
      >
        <div className={grid}>
          {pct("essaludRate", "EsSalud")}
          {pct("sctrPensionRate", "SCTR pensión")}
          {pct("sctrHealthRate", "SCTR salud")}
          {pct("lifeInsuranceRate", "Vida Ley")}
          {pct("otherChargesRate", "SENATI", "0.75 % (CIIU 3312, más de 20 trabajadores).")}
          {pct("gratificationBonusRate", "Bonif. extraordinaria grati", "Ley 30334: 9 % sobre la gratificación.")}
        </div>
      </Section>

      <Section title="EPP y exámenes médicos" description="Montos en S/ por mes.">
        <div className={grid}>
          {money("eppMonthly", "EPP")}
          {money("eppSpecialMonthly", "EPP especial")}
          {money("covidMonthly", "COVID")}
          {money("medicalExamMonthly", "Exámenes médicos (EMO)", "S/ 254 cada 2 meses = S/ 127 al mes.")}
        </div>
      </Section>

      <Section title="Sobretiempo">
        <div className={grid}>
          <NumberField label="Sobretasa primeras 2 h" percent decimals={2} value={value.overtimeTier1Factor} onChange={(v) => set({ overtimeTier1Factor: v ?? 0 })} disabled={disabled} />
          <NumberField label="Sobretasa siguientes horas" percent decimals={2} value={value.overtimeTier2Factor} onChange={(v) => set({ overtimeTier2Factor: v ?? 0 })} disabled={disabled} />
        </div>
      </Section>

      {r && (
        <Section title="Costo de la mano de obra (hoja Personal)">
          <div className="grid gap-4 md:grid-cols-2">
            <Breakdown
              currency={currency}
              rows={[
                ["Salario mensual", r.salary],
                r.overtime25 ? [`Sobretiempo 25 % (${r.overtime25Hours} h)`, r.overtime25] : null,
                r.overtime35 ? [`Sobretiempo 35 % (${r.overtime35Hours} h)`, r.overtime35] : null,
                ["Asignación familiar", r.familyAllowance],
                ["Feriados", r.holidays],
                ["CTS", r.cts],
                ["Gratificación", r.gratification],
                ["Vacaciones", r.vacation],
                ["EsSalud", r.essalud],
                ["SCTR pensión", r.sctrPension],
                ["SCTR salud", r.sctrHealth],
                ["Vida Ley", r.lifeInsurance],
                ["SENATI", r.senati],
                ["EPP y EPP especial", r.epp + r.eppSpecial],
                ["COVID y EMO", r.covid + r.medicalExam],
                ["Costo mensual", r.monthlyCost, "total"],
              ]}
            />
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Costo diario (mensual ÷ 30)</dt>
                <dd className="font-mono tabular-nums">{money4(r.dailyCost)}</dd>
              </div>
              <div className="flex justify-between gap-3 border-t pt-1.5 font-semibold">
                <dt>Costo horario (mensual ÷ 30 ÷ {fmt.qty(Number(value.dailyHours))} h)</dt>
                <dd className="font-mono tabular-nums">{money4(r.hourlyCost)}</dd>
              </div>
              <p className="pt-1 text-xs text-muted-foreground">
                El costo horario es el precio de la M.O. en el APU; el diario, el del personal de Gastos Generales por plazo.
              </p>
            </dl>
          </div>
        </Section>
      )}
    </>
  );
}

function LaborSection({
  value,
  set,
  pricing,
  disabled,
  currency,
  params = REMYPE_DEFAULTS,
}: {
  value: LaborForm;
  set: (patch: Partial<LaborForm>) => void;
  pricing: Pricing | null;
  disabled: boolean;
  currency: "PEN" | "USD";
  params?: RemypeParams;
}) {
  if (value.regime === "MYPE") {
    return (
      <>
        <RegimeSwitch value={value} set={set} disabled={disabled} params={params} />
        <RemypeLaborSection value={value} set={set} pricing={pricing} disabled={disabled} currency={currency} params={params} />
      </>
    );
  }
  const pct = (key: keyof LaborForm, label: string, hint?: string) => (
    <NumberField label={label} percent decimals={4} value={value[key] as number} onChange={(v) => set({ [key]: v ?? 0 })} disabled={disabled} hint={hint} />
  );
  const l = pricing?.labor;
  return (
    <>
      <RegimeSwitch value={value} set={set} disabled={disabled} params={params} />
      <Section title="Remuneración" description="Régimen laboral general. El costo hora-hombre incluye cargas sociales, aportes y asignaciones fijas.">
        <div className={grid}>
          <SelectField
            label="Categoría"
            value={value.laborCategory}
            onChange={(v) => v && set({ laborCategory: v })}
            options={options(LABOR_CATEGORY_LABEL) as { value: LaborForm["laborCategory"]; label: string }[]}
            disabled={disabled}
          />
          <NumberField label="Sueldo básico mensual" prefix="S/" decimals={2} value={value.monthlySalary} onChange={(v) => set({ monthlySalary: v ?? 0 })} disabled={disabled} />
          <NumberField
            label="Asignación familiar"
            prefix="S/"
            decimals={2}
            value={value.familyAllowance}
            onChange={(v) => set({ familyAllowance: v ?? 0 })}
            disabled={disabled}
            hint="Si corresponde."
          />
          <NumberField
            label="Asignaciones fijas mensuales"
            prefix="S/"
            decimals={2}
            value={value.monthlyFixedAllowances}
            onChange={(v) => set({ monthlyFixedAllowances: v ?? 0 })}
            disabled={disabled}
            hint="EPP, alimentación, movilidad."
          />
          <NumberField label="Jornada diaria" suffix="h" decimals={2} value={value.dailyHours} onChange={(v) => set({ dailyHours: v ?? 0 })} disabled={disabled} />
          <NumberField
            label="Horas semanales"
            suffix="h"
            decimals={2}
            value={value.weeklyHours}
            onChange={(v) => set({ weeklyHours: v ?? 0 })}
            disabled={disabled}
            hint={l ? `${fmt.money(l.productiveHoursPerMonth)} h productivas al mes.` : undefined}
          />
        </div>
      </Section>

      <Section title="Cargas sociales y aportes" description="Porcentajes sobre la remuneración (sueldo + asignación familiar), salvo donde se indica.">
        <div className={grid}>
          {pct("gratificationRate", "Gratificación", "2 sueldos al año = 16.6667 %.")}
          {pct("gratificationBonusRate", "Bonificación extraordinaria", "Sobre la gratificación (Ley 30334).")}
          {pct("ctsRate", "CTS")}
          {pct("vacationRate", "Vacaciones")}
          {pct("essaludRate", "EsSalud", "Sobre remuneración + vacaciones.")}
          {pct("sctrHealthRate", "SCTR salud")}
          {pct("sctrPensionRate", "SCTR pensión")}
          {pct("lifeInsuranceRate", "Vida Ley")}
          {pct("otherChargesRate", "Otros aportes")}
        </div>
      </Section>

      <Section title="Sobretiempo" description="Valor-hora legal = remuneración ÷ 30 ÷ jornada diaria; se usa en los partes diarios.">
        <div className={grid}>
          <NumberField
            label="Horas extra del primer tramo"
            suffix="h"
            decimals={2}
            value={value.overtimeTier1Hours}
            onChange={(v) => set({ overtimeTier1Hours: v ?? 0 })}
            disabled={disabled}
          />
          <NumberField label="Sobretasa primer tramo" percent decimals={2} value={value.overtimeTier1Factor} onChange={(v) => set({ overtimeTier1Factor: v ?? 0 })} disabled={disabled} />
          <NumberField label="Sobretasa siguientes horas" percent decimals={2} value={value.overtimeTier2Factor} onChange={(v) => set({ overtimeTier2Factor: v ?? 0 })} disabled={disabled} />
        </div>
      </Section>

      {l && (
        <Section title="Costo de la hora-hombre">
          <div className="grid gap-4 md:grid-cols-2">
            <Breakdown
              currency={currency}
              rows={[
                ["Remuneración", l.remuneration],
                ["Gratificación", l.gratification],
                ["Bonificación extraordinaria", l.gratificationBonus],
                ["CTS", l.cts],
                ["Vacaciones", l.vacation],
                ["EsSalud", l.essalud],
                ["SCTR, Vida Ley y otros", l.otherContributions],
                ["Asignaciones fijas", l.fixedAllowances],
                ["Costo mensual empresa", l.monthlyCost, "total"],
              ]}
            />
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Horas productivas al mes</dt>
                <dd className="font-mono tabular-nums">{fmt.money(l.productiveHoursPerMonth)} h</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Cargas sociales</dt>
                <dd className="font-mono tabular-nums">{fmt.pct(l.socialChargesFactor)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Valor-hora legal</dt>
                <dd className="font-mono tabular-nums">{fmt.currency(l.legalHourlyWage, currency)}</dd>
              </div>
              <div className="flex justify-between gap-3 border-t pt-1.5 font-semibold">
                <dt>Costo hora-hombre</dt>
                <dd className="font-mono tabular-nums">
                  {currency === "PEN" ? "S/" : "US$"} {fmt.qty(l.hourlyCost)}
                </dd>
              </div>
            </dl>
          </div>
        </Section>
      )}
    </>
  );
}

function EquipmentSection({
  value,
  set,
  pricing,
  disabled,
  currency,
}: {
  value: EquipmentForm;
  set: (patch: Partial<EquipmentForm>) => void;
  pricing: Pricing | null;
  disabled: boolean;
  currency: "PEN" | "USD";
}) {
  const rented = value.ownership === "ALQUILADO";
  const calc = value.rateMode === "CALCULADA";
  const e = pricing?.equipment;
  const num = (key: keyof EquipmentForm, label: string, extra: Partial<React.ComponentProps<typeof NumberField>> = {}) => (
    <NumberField label={label} value={value[key] as number | null} onChange={(v) => set({ [key]: v ?? 0 })} disabled={disabled} decimals={4} {...extra} />
  );
  const modes = [
    { value: "CALCULADA" as const, label: rented ? "Alquiler + operación" : "Calculada (IMA)" },
    { value: "DIRECTA" as const, label: "Tarifa directa" },
  ];

  return (
    <>
      <Section title="Equipo" description="La tarifa se calcula por el método de inversión media anual (propios) o alquiler más operación (alquilados), o se ingresa directa.">
        <div className={grid}>
          <SelectField
            label="Tipo"
            value={value.ownership}
            onChange={(v) => v && set({ ownership: v })}
            options={options(OWNERSHIP_LABEL) as { value: EquipmentForm["ownership"]; label: string }[]}
            disabled={disabled}
          />
          <div className="space-y-1 sm:col-span-1 lg:col-span-2">
            <span className="block text-xs font-medium text-muted-foreground" id="rate-mode-label">
              Tarifa
            </span>
            <div role="radiogroup" aria-labelledby="rate-mode-label" className="inline-flex h-9 rounded-md border p-0.5">
              {modes.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={value.rateMode === m.value}
                  disabled={disabled}
                  onClick={() => set({ rateMode: m.value })}
                  className={cn(
                    "rounded px-3 text-xs font-medium disabled:cursor-not-allowed",
                    value.rateMode === m.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent",
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          <TextField label="Marca" value={value.brand} onChange={(v) => set({ brand: v })} disabled={disabled} maxLength={60} />
          <TextField label="Modelo" value={value.model} onChange={(v) => set({ model: v })} disabled={disabled} maxLength={60} />
          <TextField label="Capacidad" value={value.capacity} onChange={(v) => set({ capacity: v })} disabled={disabled} maxLength={60} placeholder="12 t, 5 kV…" />
        </div>
      </Section>

      {!calc && (
        <Section title="Tarifa directa" description="Costo por unidad del recurso ya conocido (p. ej. alquiler todo costo cotizado, o porcentaje de mano de obra).">
          <div className={grid}>{num("directCost", "Costo por unidad", { prefix: "S/" })}</div>
        </Section>
      )}

      {calc && !rented && (
        <Section title="Costo de posesión" description="Inversión media anual: IMA = [Va (n + 1) + Vr (n − 1)] / 2n.">
          <div className={grid}>
            {num("acquisitionValue", "Valor de adquisición (Va)", { prefix: "S/", decimals: 2 })}
            {num("residualValuePct", "Valor residual", { percent: true, decimals: 2, hint: "Porcentaje de Va." })}
            {num("usefulLifeYears", "Vida útil", { suffix: "años", decimals: 2 })}
            {num("annualHours", "Horas de trabajo por año", { suffix: "h", decimals: 0 })}
            {num("interestRate", "Tasa de interés anual", { percent: true, decimals: 2 })}
            {num("insuranceRate", "Seguros e impuestos anuales", { percent: true, decimals: 2 })}
          </div>
        </Section>
      )}

      {calc && rented && (
        <Section title="Alquiler">
          <div className={grid}>
            <NumberField
              label="Tarifa de alquiler por hora"
              prefix="S/"
              value={value.rentalRatePerHour}
              onChange={(v) => set({ rentalRatePerHour: v })}
              nullable
              disabled={disabled}
            />
          </div>
        </Section>
      )}

      {calc && (
        <Section title="Costo de operación">
          <div className={grid}>
            {!rented && num("maintenanceFactor", "Mantenimiento", { percent: true, decimals: 2, hint: "Porcentaje de la depreciación." })}
            {num("fuelGalPerHour", "Consumo de combustible", { suffix: "gal/h" })}
            {num("fuelPricePerGal", "Precio del combustible", { prefix: "S/", suffix: "/gal", decimals: 2 })}
            {num("lubricantFactor", "Lubricantes y filtros", { percent: true, decimals: 2, hint: "Porcentaje del combustible." })}
            {num("wearCostPerHour", "Desgaste (llantas, piezas)", { prefix: "S/", suffix: "/h" })}
          </div>
        </Section>
      )}

      {calc && e && (
        <Section title="Tarifa horaria">
          <div className="grid gap-4 md:grid-cols-2">
            <Breakdown
              currency={currency}
              rows={
                rented
                  ? [
                      ["Alquiler", e.rental],
                      ["Combustible", e.fuel],
                      ["Lubricantes y filtros", e.lubricants],
                      ["Desgaste", e.wear],
                      ["Tarifa horaria", e.hourlyRate, "total"],
                    ]
                  : [
                      ["Depreciación", e.depreciation],
                      ["Intereses", e.interest],
                      ["Seguros e impuestos", e.insurance],
                      ["Costo de posesión", e.ownershipCost, "sub"],
                      ["Mantenimiento", e.maintenance],
                      ["Combustible", e.fuel],
                      ["Lubricantes y filtros", e.lubricants],
                      ["Desgaste", e.wear],
                      ["Costo de operación", e.operatingCost, "sub"],
                      ["Tarifa horaria", e.hourlyRate, "total"],
                    ]
              }
            />
            {!rented && (
              <p className="text-xs text-muted-foreground">
                IMA: {fmt.currency(e.ima, currency)}. La operación del equipo (operador) se agrega en el APU como mano de obra.
              </p>
            )}
          </div>
        </Section>
      )}
    </>
  );
}

function MaterialSection({
  value,
  set,
  suppliers,
  disabled,
}: {
  value: MaterialForm;
  set: (patch: Partial<MaterialForm>) => void;
  suppliers: ResourceEditorData["suppliers"];
  disabled: boolean;
}) {
  const ownFactor = value.marginOverride != null;
  return (
    <>
      <Section title="Precio y margen">
        <div className={grid}>
          <NumberField label="Precio de lista (costo)" prefix="S/" value={value.listCost} onChange={(v) => set({ listCost: v ?? 0 })} disabled={disabled} hint="Sin IGV, por unidad." />
          <div className="space-y-1 lg:col-span-2">
            <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <input
                type="checkbox"
                checked={ownFactor}
                disabled={disabled}
                onChange={(e) => set({ marginOverride: e.target.checked ? 1 : null })}
                className="size-4 accent-primary"
              />
              Factor propio (no usar el margen general de Materiales)
            </label>
            {ownFactor && (
              <NumberField
                label="Factor propio"
                prefix="×"
                value={value.marginOverride}
                onChange={(v) => set({ marginOverride: v })}
                nullable
                disabled={disabled}
                hint={`1 = sin margen; máximo ${MAX_MARGIN_FACTOR}.`}
                className="max-w-[12rem]"
              />
            )}
          </div>
        </div>
      </Section>
      <Section title="Ficha técnica y abastecimiento">
        <div className={grid}>
          <TextField label="Marca" value={value.brand} onChange={(v) => set({ brand: v })} disabled={disabled} maxLength={60} />
          <TextField label="Modelo" value={value.model} onChange={(v) => set({ model: v })} disabled={disabled} maxLength={60} />
          <TextField label="N° de parte" value={value.sku} onChange={(v) => set({ sku: v })} disabled={disabled} maxLength={60} mono />
          <Labeled id="material-spec" label="Especificación técnica" className="sm:col-span-2 lg:col-span-3">
            <textarea
              id="material-spec"
              rows={3}
              maxLength={500}
              value={value.specification}
              disabled={disabled}
              onChange={(e) => set({ specification: e.target.value })}
              className={textareaClass}
            />
          </Labeled>
          <SelectField
            label="Proveedor sugerido"
            value={value.suggestedSupplierId}
            onChange={(v) => set({ suggestedSupplierId: v })}
            options={suppliers.map((s) => ({ value: s.id, label: s.businessName }))}
            empty="— Ninguno —"
            disabled={disabled}
          />
          <NumberField label="Stock mínimo" value={value.minStock} onChange={(v) => set({ minStock: v ?? 0 })} disabled={disabled} decimals={4} />
          <NumberField
            label="Plazo de entrega"
            suffix="días"
            decimals={0}
            value={value.leadTimeDays}
            onChange={(v) => set({ leadTimeDays: Math.round(v ?? 0) })}
            disabled={disabled}
          />
        </div>
      </Section>
    </>
  );
}

function SubcontractSection({
  value,
  set,
  suppliers,
  disabled,
}: {
  value: SubcontractForm;
  set: (patch: Partial<SubcontractForm>) => void;
  suppliers: ResourceEditorData["suppliers"];
  disabled: boolean;
}) {
  return (
    <Section title="Subcontrato" description="Los subcontratos usan su propio factor, no los tramos de margen.">
      <div className={grid}>
        <Labeled id="sc-scope" label="Alcance" className="sm:col-span-2 lg:col-span-3">
          <textarea
            id="sc-scope"
            rows={4}
            maxLength={2000}
            value={value.scope}
            disabled={disabled}
            onChange={(e) => set({ scope: e.target.value })}
            className={textareaClass}
            placeholder="Qué incluye y qué no: suministro, mano de obra, pruebas, entregables…"
          />
        </Labeled>
        <SelectField
          label="Subcontratista"
          value={value.supplierId}
          onChange={(v) => set({ supplierId: v })}
          options={suppliers.map((s) => ({ value: s.id, label: s.businessName }))}
          empty="— Sin definir —"
          disabled={disabled}
        />
        <NumberField label="Costo del subcontrato" prefix="S/" value={value.baseCost} onChange={(v) => set({ baseCost: v ?? 0 })} disabled={disabled} hint="Por unidad, sin IGV." />
        <NumberField
          label="Factor"
          prefix="×"
          value={value.marginFactor}
          onChange={(v) => set({ marginFactor: v ?? 1 })}
          disabled={disabled}
          hint={`1 = sin margen; máximo ${MAX_MARGIN_FACTOR}.`}
        />
      </div>
    </Section>
  );
}

// --- Panel lateral ---------------------------------------------------------------------

const money4 = (n: number, currency: "PEN" | "USD") => `${currency === "PEN" ? "S/" : "US$"} ${fmt.qty(n)}`;

function tierText(t: TierInput, currency: "PEN" | "USD") {
  const from = fmt.currency(t.minCost, currency);
  return t.maxCost == null ? `desde ${from}` : `${from} a ${fmt.currency(t.maxCost, currency)}`;
}

function PriceBox({
  pricing,
  error,
  data,
  unit,
}: {
  pricing: Pricing | null;
  error: string | null;
  data: ResourceEditorData;
  unit: string;
}) {
  const currency = data.resource.currency;
  const before = data.resource.id ? data.resource.unitPrice : null;
  const delta = pricing && before != null && before > 0 ? pricing.unitPrice / before - 1 : null;
  const changed = pricing && before != null && (pricing.unitPrice !== before || pricing.baseCost !== data.resource.baseCost);
  return (
    <div className="space-y-3 rounded-lg border bg-muted/30 p-4" aria-live="polite">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Precio APU</div>
      {error || !pricing ? (
        <p className="flex items-start gap-2 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error ?? "Revise los datos de la ficha."}
        </p>
      ) : (
        <>
          <div className="font-mono text-2xl font-semibold tabular-nums">
            {money4(pricing.unitPrice, currency)}
            <span className="ml-1 text-sm font-normal text-muted-foreground">/ {unit}</span>
          </div>
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Costo base</dt>
              <dd className="font-mono tabular-nums">{money4(pricing.baseCost, currency)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Factor</dt>
              <dd className="text-right">
                <span className="font-mono tabular-nums">× {pricing.factor.toFixed(4).replace(/0{1,2}$/, "")}</span>
                <div className="text-xs text-muted-foreground">
                  {pricing.factorSource === "PROPIO"
                    ? "factor propio"
                    : pricing.factorSource === "GENERAL"
                      ? "factor general de materiales"
                      : pricing.factorSource === "TRAMO" && pricing.tier
                      ? `tramo ${tierText(pricing.tier, currency)}`
                      : "sin margen (no hay tramo)"}
                </div>
              </dd>
            </div>
          </dl>
          {changed && (
            <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-200">
              Antes {money4(before!, currency)}
              {delta != null && ` (${delta >= 0 ? "+" : ""}${fmt.pct(delta)})`}. Las cotizaciones existentes conservan su precio hasta usar «Actualizar precios» en cada
              presupuesto.
            </p>
          )}
          {pricing.unitPrice === 0 && <p className="text-xs text-muted-foreground">El precio es 0: solo tiene sentido para recursos por porcentaje (p. ej. %MO).</p>}
        </>
      )}
    </div>
  );
}

function UsageCard({ usage }: { usage: NonNullable<ResourceEditorData["usage"]> }) {
  const items = [
    [usage.apuLines, "línea de APU", "líneas de APU"],
    [usage.overheadLines, "gasto general", "gastos generales"],
    [usage.templates, "plantilla de APU", "plantillas de APU"],
    [usage.requisitions, "línea de SolPed", "líneas de SolPed"],
    [usage.purchaseOrders, "línea de OC", "líneas de OC"],
    [usage.stock, "almacén con stock", "almacenes con stock"],
    [usage.movements, "movimiento de inventario", "movimientos de inventario"],
  ] as const;
  const used = items.filter(([n]) => n > 0);
  return (
    <section className="space-y-2 rounded-lg border p-4">
      <h2 className="text-sm font-semibold">Uso</h2>
      {used.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aún no se usa en APU, pedidos ni inventario.</p>
      ) : (
        <ul className="space-y-0.5 text-sm">
          {used.map(([n, one, many]) => (
            <li key={many}>
              <span className="font-mono tabular-nums">{n}</span> {n === 1 ? one : many}
            </li>
          ))}
        </ul>
      )}
      {usage.quotes.length > 0 && (
        <ul className="space-y-1 border-t pt-2 text-sm">
          {usage.quotes.map((q) => (
            <li key={q.id} className="flex items-center justify-between gap-2">
              <Link href={`/cotizaciones/${q.id}/presupuesto`} className="font-mono underline-offset-2 hover:underline">
                {q.code} Rev {q.revision}
              </Link>
              <Badge variant={q.isLocked ? "secondary" : "outline"}>
                {q.isLocked && <Lock className="size-3" aria-hidden />}
                {STATUS_LABEL[q.status]}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function HistoryCard({ history, currency }: { history: ResourceEditorData["history"]; currency: "PEN" | "USD" }) {
  return (
    <section className="space-y-2 rounded-lg border p-4">
      <h2 className="text-sm font-semibold">Historial de precios</h2>
      {history.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin registros.</p>
      ) : (
        <ol className="space-y-2 text-sm">
          {history.map((h) => (
            <li key={h.id} className="border-b pb-2 last:border-0 last:pb-0">
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">{fmt.dateTime(h.validFrom)}</span>
                <span className="font-mono font-medium tabular-nums">{money4(h.unitPrice, currency)}</span>
              </div>
              <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {PRICE_SOURCE_LABEL[h.source] ?? h.source}
                  {h.reference && ` · ${h.reference}`}
                  {h.supplier && ` · ${h.supplier}`}
                </span>
                <span className="whitespace-nowrap font-mono tabular-nums">costo {money4(h.baseCost, currency)}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// --- Ficha ---------------------------------------------------------------------------


/**
 * Ficha de un recurso. El formulario se vuelve a montar cuando el servidor
 * devuelve una versión nueva (updatedAt), así siempre parte de lo guardado.
 */
export function ResourceEditor({ data, initialMessage }: { data: ResourceEditorData; initialMessage?: string | null }) {
  const [flash, setFlash] = React.useState<Flash>(initialMessage ? { kind: "ok", text: initialMessage } : null);
  React.useEffect(() => {
    // Quita "?creado=1" de la URL para que recargar no repita el aviso
    if (initialMessage) window.history.replaceState(null, "", window.location.pathname);
  }, [initialMessage]);
  return <ResourceForm key={data.resource.updatedAt ?? "nuevo"} data={data} flash={flash} setFlash={setFlash} />;
}

function ResourceForm({ data, flash, setFlash }: { data: ResourceEditorData; flash: Flash; setFlash: (f: Flash) => void }) {
  const router = useRouter();
  const category = data.resource.category;
  const currency = data.resource.currency;
  const isNew = data.resource.id == null;
  const readOnly = !data.canEdit;

  const initial = React.useMemo(() => initialState(data), [data]);
  const [state, setState] = React.useState<FormState>(initial);
  const [pending, startTransition] = React.useTransition();

  const patch = (p: Partial<FormState>) => setState((s) => ({ ...s, ...p }));
  const patchDetail =
    <K extends "labor" | "equipment" | "material" | "subcontract">(key: K) =>
    (p: Partial<NonNullable<FormState[K]>>) =>
      setState((s) => ({ ...s, [key]: { ...s[key]!, ...p } }));

  const { pricing, pricingError } = React.useMemo(() => {
    try {
      return { pricing: priceResource(pricingInput(category, state), data.tiers, data.pricingContext), pricingError: null };
    } catch (e) {
      return { pricing: null, pricingError: e instanceof Error ? e.message : "No se pudo calcular el precio." };
    }
  }, [category, state, data.tiers, data.pricingContext]);

  const dirty = isNew || fingerprint(state) !== fingerprint(initial);
  const priceChanged = isNew || (pricing != null && (pricing.unitPrice !== data.resource.unitPrice || pricing.baseCost !== data.resource.baseCost));

  // Aviso al salir con cambios sin guardar
  React.useEffect(() => {
    if (!dirty || isNew || readOnly) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty, isNew, readOnly]);

  const unitCode = data.units.find((u) => u.id === state.unitId)?.code ?? "und";
  const unitLocked = data.usage?.inUse ?? false;
  const supplierName = (id: string | null | undefined) => data.suppliers.find((s) => s.id === id)?.businessName ?? null;
  const linkedSupplier =
    category === "MATERIAL" ? supplierName(state.material?.suggestedSupplierId) : category === "SUBCONTRATO" ? supplierName(state.subcontract?.supplierId) : null;

  function save() {
    setFlash(null);
    if (state.name.trim().length < 2) return setFlash({ kind: "error", text: "Ingrese el nombre del recurso." });
    if (category === "SUBCONTRATO" && state.subcontract!.scope.trim().length < 3) return setFlash({ kind: "error", text: "Describa el alcance del subcontrato." });
    if (pricingError) return setFlash({ kind: "error", text: pricingError });
    startTransition(async () => {
      const res = await saveResourceAction(buildPayload(data, state));
      if (!res.ok) {
        setFlash({ kind: "error", text: res.error });
        return;
      }
      if (isNew && res.id) {
        router.replace(`/maestros/recursos/${res.id}?creado=1`);
        return;
      }
      setFlash({ kind: "ok", text: res.message });
      router.refresh();
    });
  }

  function toggleActive() {
    if (!data.resource.id) return;
    const active = !data.resource.isActive;
    setFlash(null);
    startTransition(async () => {
      const res = await setResourceActiveAction({ id: data.resource.id!, active });
      setFlash(res.ok ? { kind: "ok", text: res.message } : { kind: "error", text: res.error });
      if (res.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Link href="/maestros/recursos" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" aria-hidden /> Recursos
          </Link>
          <h1 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
            <span className={cn("size-2.5 rounded-full", CATEGORY_DOT[category])} aria-hidden />
            {isNew ? (
              `Nuevo ${CATEGORY_SINGULAR[category]}`
            ) : (
              <>
                <span className="font-mono">{data.resource.code}</span>
                <span className="font-normal">{initial.name}</span>
              </>
            )}
          </h1>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline">{CATEGORY_LABEL[category]}</Badge>
            {!isNew && (data.resource.isActive ? <Badge variant="success">Activo</Badge> : <Badge variant="secondary">Inactivo</Badge>)}
            {readOnly && (
              <Badge variant="secondary">
                <Lock className="size-3" aria-hidden /> Solo lectura
              </Badge>
            )}
          </div>
        </div>
        {!isNew && !readOnly && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggleActive}
            disabled={pending || dirty}
            title={dirty ? "Guarde o descarte los cambios primero." : undefined}
          >
            <Power aria-hidden />
            {data.resource.isActive ? "Desactivar" : "Activar"}
          </Button>
        )}
      </div>

      <FlashBanner flash={flash} />

      {!isNew && !data.resource.isActive && (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden /> Inactivo: no aparece al armar APU. Las cotizaciones que ya lo usan no cambian.
        </p>
      )}

      <form
        className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]"
        onSubmit={(e) => {
          e.preventDefault();
          if (!readOnly) save();
        }}
      >
        <div className="space-y-4">
          <Section title="Datos generales">
            <div className={grid}>
              {isNew ? (
                <TextField
                  label="Código"
                  value={state.code}
                  onChange={(v) => patch({ code: v.toUpperCase() })}
                  maxLength={20}
                  mono
                  disabled={readOnly}
                  hint="Sugerido; no se podrá cambiar después."
                />
              ) : (
                <Labeled id="code-ro" label="Código" hint="Inmutable: lo citan APU, pedidos y documentos.">
                  <Input id="code-ro" value={state.code} readOnly disabled className="font-mono" />
                </Labeled>
              )}
              <TextField
                label="Nombre"
                value={state.name}
                onChange={(v) => patch({ name: v })}
                maxLength={200}
                disabled={readOnly}
                className="sm:col-span-1 lg:col-span-2"
                placeholder={category === "MANO_DE_OBRA" ? "Operario electricista" : undefined}
              />
              <SelectField
                label="Unidad"
                value={state.unitId}
                onChange={(v) => v && patch({ unitId: v })}
                options={data.units.map((u) => ({ value: u.id, label: `${u.code} — ${u.name}` }))}
                disabled={readOnly || unitLocked}
                hint={unitLocked ? "Ya se usa: la unidad no se puede cambiar." : undefined}
              />
              <SelectField
                label="Especialidad"
                value={state.discipline}
                onChange={(v) => v && patch({ discipline: v })}
                options={options(DISCIPLINE_LABEL) as { value: Discipline; label: string }[]}
                disabled={readOnly}
              />
              <Labeled id="currency-ro" label="Moneda">
                <Input id="currency-ro" value={currency === "PEN" ? "Soles (S/)" : "Dólares (US$)"} readOnly disabled />
              </Labeled>
            </div>
          </Section>

          {category === "MANO_DE_OBRA" && state.labor && (
            <LaborSection value={state.labor} set={patchDetail("labor")} pricing={pricing} disabled={readOnly} currency={currency} params={data.pricingContext.remype} />
          )}
          {category === "EQUIPO_HERRAMIENTA" && state.equipment && (
            <EquipmentSection value={state.equipment} set={patchDetail("equipment")} pricing={pricing} disabled={readOnly} currency={currency} />
          )}
          {category === "MATERIAL" && state.material && (
            <MaterialSection value={state.material} set={patchDetail("material")} suppliers={data.suppliers} disabled={readOnly} />
          )}
          {category === "SUBCONTRATO" && state.subcontract && (
            <SubcontractSection value={state.subcontract} set={patchDetail("subcontract")} suppliers={data.suppliers} disabled={readOnly} />
          )}

          {!readOnly && priceChanged && (
            <Section title="Origen del precio" description="Queda en el historial de precios del recurso.">
              <div className={grid}>
                <SelectField
                  label="Origen"
                  value={state.priceSource}
                  onChange={(v) => v && patch({ priceSource: v })}
                  options={options(PRICE_SOURCE_LABEL) as { value: PriceSource; label: string }[]}
                  hint={
                    state.priceSource === "COTIZACION_PROVEEDOR" || state.priceSource === "ORDEN_COMPRA"
                      ? linkedSupplier
                        ? `Se asocia a ${linkedSupplier}.`
                        : category === "MATERIAL" || category === "SUBCONTRATO"
                          ? "Elija el proveedor en la ficha para asociarlo."
                          : undefined
                      : undefined
                  }
                />
                <TextField
                  label="Referencia"
                  value={state.priceReference}
                  onChange={(v) => patch({ priceReference: v })}
                  maxLength={120}
                  placeholder="N° de cotización, OC o lista"
                  className="lg:col-span-2"
                />
              </div>
            </Section>
          )}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-4">
          <PriceBox pricing={pricing} error={pricingError} data={data} unit={unitCode} />
          {!readOnly && (
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={pending || !dirty} className="flex-1">
                <Save aria-hidden />
                {pending ? "Guardando…" : isNew ? "Crear recurso" : "Guardar cambios"}
              </Button>
              {!isNew && dirty && (
                <Button type="button" variant="outline" disabled={pending} onClick={() => setState(initial)}>
                  <RotateCcw aria-hidden /> Descartar
                </Button>
              )}
            </div>
          )}
          {data.usage && <UsageCard usage={data.usage} />}
          {!isNew && <HistoryCard history={data.history} currency={currency} />}
        </aside>
      </form>
    </div>
  );
}
