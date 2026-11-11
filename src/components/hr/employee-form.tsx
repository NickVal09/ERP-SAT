"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Calculator, Loader2, Save } from "lucide-react";
import { saveEmployeeAction } from "@/app/(erp)/rrhh/actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { Labeled, SelectField, TextField, textareaClass } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { payrollWage } from "@/lib/hr/payroll-cost";
import { BANK_NAMES, COMMISSION_LABEL, PENSION_LABEL, type AfpCommissionCode, type PensionSystemCode } from "@/lib/hr/payroll-rules";
import { fieldFitness } from "@/lib/hr/tareo";
import { EMO_RESULT_LABEL, LABOR_REGIME_LABEL } from "@/lib/labels";
import type { EmployeeInput } from "@/lib/validation/hr";
import { FitnessBadge } from "./crew-panel";

type Regime = "CONSTRUCCION_CIVIL" | "REGIMEN_GENERAL" | "MYPE" | "LOCACION_SERVICIOS";
type Emo = "APTO" | "APTO_CON_RESTRICCIONES" | "NO_APTO";

export interface EmployeeFormValue {
  id?: string | null;
  dni: string;
  firstName: string;
  lastName: string;
  jobTitleId: string;
  laborRegime: Regime;
  hourlyRate: number;
  dailyRate: number;
  phone: string | null;
  email: string | null;
  hireDate: string | null;
  terminationDate: string | null;
  baseSalary: number | null;
  familyAllowance: boolean;
  familyAllowanceAmount: number | null;
  pensionSystem: PensionSystemCode | null;
  afpCommission: AfpCommissionCode | null;
  cuspp: string | null;
  bankName: string | null;
  bankAccount: string | null;
  sctrInsurer: string | null;
  sctrPolicy: string | null;
  sctrExpiry: string | null;
  emoDate: string | null;
  emoExpiry: string | null;
  emoResult: Emo | null;
  isActive: boolean;
  notes: string | null;
}

export const EMPTY_EMPLOYEE: EmployeeFormValue = {
  dni: "",
  firstName: "",
  lastName: "",
  jobTitleId: "",
  laborRegime: "CONSTRUCCION_CIVIL",
  hourlyRate: 0,
  dailyRate: 0,
  phone: null,
  email: null,
  hireDate: null,
  terminationDate: null,
  baseSalary: null,
  familyAllowance: false,
  familyAllowanceAmount: null,
  pensionSystem: null,
  afpCommission: null,
  cuspp: null,
  bankName: null,
  bankAccount: null,
  sctrInsurer: null,
  sctrPolicy: null,
  sctrExpiry: null,
  emoDate: null,
  emoExpiry: null,
  emoResult: null,
  isActive: true,
  notes: null,
};

function DateField({ label, value, onChange, hint }: { label: string; value: string | null; onChange: (v: string | null) => void; hint?: string }) {
  const id = React.useId();
  return (
    <Labeled id={id} label={label} hint={hint}>
      <Input id={id} type="date" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} />
    </Labeled>
  );
}

function NumberField({ label, value, onChange, hint }: { label: string; value: number; onChange: (v: number) => void; hint?: string }) {
  const id = React.useId();
  return (
    <Labeled id={id} label={label} hint={hint}>
      <Input id={id} type="number" min={0} step="0.01" value={value} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))} className="text-right font-mono" />
    </Labeled>
  );
}

function MoneyField({ label, value, onChange, hint }: { label: string; value: number | null; onChange: (v: number | null) => void; hint?: string }) {
  const id = React.useId();
  return (
    <Labeled id={id} label={label} hint={hint}>
      <Input
        id={id}
        type="number"
        min={0}
        step="0.01"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0))}
        className="text-right font-mono"
      />
    </Labeled>
  );
}

export function EmployeeForm({
  initial,
  jobTitles,
  today,
  canEdit,
}: {
  initial: EmployeeFormValue;
  jobTitles: { id: string; name: string; specialty: string | null; isActive: boolean }[];
  today: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [v, setV] = React.useState(initial);
  const { run, pending, message, clear } = useAction();
  const set = <K extends keyof EmployeeFormValue>(k: K, val: EmployeeFormValue[K]) => setV((s) => ({ ...s, [k]: val }));
  const fit = fieldFitness({ sctrExpiry: v.sctrExpiry, emoExpiry: v.emoExpiry, emoResult: v.emoResult, isActive: v.isActive }, today);
  const text = (k: keyof EmployeeFormValue) => (val: string) => set(k, (val === "" ? null : val) as never);
  const ceased = !!v.terminationDate && v.terminationDate <= today;
  const afp = !!v.pensionSystem && v.pensionSystem !== "ONP";
  const wage = v.baseSalary ? payrollWage(v.baseSalary, v.familyAllowance ? (v.familyAllowanceAmount ?? 0) : 0) : null;
  const applyWage = () => {
    if (!wage) return;
    setV((s) => ({ ...s, hourlyRate: wage.wageHourly, dailyRate: wage.wageDaily }));
  };

  const save = () => {
    const input: EmployeeInput = { ...v, id: v.id ?? null };
    run(() => saveEmployeeAction(input), { onOk: (r) => (!v.id ? router.push(`/rrhh/personal/${r.id}`) : router.refresh()) });
  };

  return (
    <fieldset disabled={!canEdit || pending} className="space-y-5">
      <div className="grid gap-3 rounded-md border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        <TextField label="DNI / C.E." value={v.dni} onChange={(x) => set("dni", x.trim())} mono maxLength={12} inputMode="numeric" autoFocus={!v.id} />
        <TextField label="Nombres" value={v.firstName} onChange={(x) => set("firstName", x)} maxLength={80} />
        <TextField label="Apellidos" value={v.lastName} onChange={(x) => set("lastName", x)} maxLength={80} />
        <SelectField
          label="Cargo / especialidad"
          value={v.jobTitleId || null}
          onChange={(x) => set("jobTitleId", x ?? "")}
          empty="— Elija el cargo —"
          options={jobTitles.filter((j) => j.isActive || j.id === v.jobTitleId).map((j) => ({ value: j.id, label: j.specialty ? `${j.name} · ${j.specialty}` : j.name }))}
        />
        <SelectField<Regime> label="Régimen laboral" value={v.laborRegime} onChange={(x) => set("laborRegime", x ?? "CONSTRUCCION_CIVIL")} options={Object.entries(LABOR_REGIME_LABEL).map(([value, label]) => ({ value: value as Regime, label }))} />
        <NumberField label="Tarifa por hora (S/)" value={v.hourlyRate} onChange={(x) => set("hourlyRate", x)} hint="Base del tareo (HN, 25 %, 35 %, dominical)" />
        <NumberField label="Jornal diario (S/)" value={v.dailyRate} onChange={(x) => set("dailyRate", x)} hint="Si deja uno en 0 se calcula con 8 h" />
        <DateField label="Fecha de ingreso" value={v.hireDate} onChange={(x) => set("hireDate", x)} />
        <DateField
          label="Fecha de cese"
          value={v.terminationDate}
          onChange={(x) => setV((s) => ({ ...s, terminationDate: x, isActive: x && x <= today ? false : s.isActive }))}
          hint={ceased ? "Cese ya ocurrido: queda CESADO" : v.terminationDate ? "Cese programado: sigue activo hasta esa fecha" : "Vacía = vigente. Para un reingreso, bórrela"}
        />
        <TextField label="Teléfono" value={v.phone ?? ""} onChange={text("phone")} type="tel" maxLength={30} />
        <TextField label="Correo" value={v.email ?? ""} onChange={text("email")} type="email" maxLength={120} />
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={v.isActive} disabled={ceased} onChange={(e) => set("isActive", e.target.checked)} /> Activo (desmarcar = cesado; libera sus asignaciones)
        </label>
      </div>

      <div className="space-y-3 rounded-md border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Planilla</h3>
          {wage && (Math.abs(wage.wageHourly - v.hourlyRate) > 0.005 || Math.abs(wage.wageDaily - v.dailyRate) > 0.005) && (
            <Button type="button" size="sm" variant="outline" onClick={applyWage} title="Valor-hora = (sueldo + AF) ÷ 30 ÷ 8; jornal = (sueldo + AF) ÷ 30">
              <Calculator /> Tarifa desde el sueldo: S/ {wage.wageHourly.toFixed(2)}/h · S/ {wage.wageDaily.toFixed(2)}/día
            </Button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MoneyField label="Sueldo básico mensual (S/)" value={v.baseSalary} onChange={(x) => set("baseSalary", x)} />
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input
              type="checkbox"
              checked={v.familyAllowance}
              onChange={(e) => {
                const on = e.target.checked;
                setV((s) => ({ ...s, familyAllowance: on, familyAllowanceAmount: on ? s.familyAllowanceAmount : null }));
              }}
            />{" "}
            Asignación familiar
          </label>
          {v.familyAllowance ? <MoneyField label="Monto asignación familiar (S/)" value={v.familyAllowanceAmount} onChange={(x) => set("familyAllowanceAmount", x)} hint="10 % de la RMV" /> : <div />}
          <div />
          <SelectField<PensionSystemCode>
            label="Sistema de pensiones"
            value={v.pensionSystem}
            onChange={(x) => setV((s) => ({ ...s, pensionSystem: x, afpCommission: x && x !== "ONP" ? (s.afpCommission ?? "FLUJO") : null, cuspp: x && x !== "ONP" ? s.cuspp : null }))}
            empty="— Sin registrar —"
            options={Object.entries(PENSION_LABEL).map(([value, label]) => ({ value: value as PensionSystemCode, label }))}
          />
          {afp ? (
            <>
              <SelectField<AfpCommissionCode>
                label="Comisión AFP"
                value={v.afpCommission}
                onChange={(x) => set("afpCommission", x ?? "FLUJO")}
                options={Object.entries(COMMISSION_LABEL).map(([value, label]) => ({ value: value as AfpCommissionCode, label }))}
              />
              <TextField label="CUSPP" value={v.cuspp ?? ""} onChange={(x) => set("cuspp", x.toUpperCase() || null)} mono maxLength={20} hint="12 caracteres" />
            </>
          ) : (
            <>
              <div />
              <div />
            </>
          )}
          <div />
          <TextField label="Banco (haberes)" value={v.bankName ?? ""} onChange={text("bankName")} maxLength={80} list="emp-banks" />
          <TextField label="N° de cuenta" value={v.bankAccount ?? ""} onChange={text("bankAccount")} mono maxLength={40} inputMode="numeric" hint="Solo dígitos; se quitan guiones y espacios" />
          <datalist id="emp-banks">
            {BANK_NAMES.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </div>
        <p className="text-xs text-muted-foreground">
          Datos de la planilla mensual (también los llena la carga masiva desde Excel). La tarifa por hora y el jornal del tareo son aparte: el botón los recalcula desde el sueldo.
        </p>
      </div>

      <div className="space-y-3 rounded-md border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Habilitación para campo</h3>
          <FitnessBadge fitness={fit} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <TextField label="SCTR · aseguradora" value={v.sctrInsurer ?? ""} onChange={text("sctrInsurer")} maxLength={80} placeholder="Rímac, Pacífico…" />
          <TextField label="SCTR · póliza" value={v.sctrPolicy ?? ""} onChange={text("sctrPolicy")} maxLength={40} mono />
          <DateField label="SCTR · vigente hasta" value={v.sctrExpiry} onChange={(x) => set("sctrExpiry", x)} />
          <div />
          <DateField label="EMO · fecha del examen" value={v.emoDate} onChange={(x) => set("emoDate", x)} />
          <DateField label="EMO · vigente hasta" value={v.emoExpiry} onChange={(x) => set("emoExpiry", x)} />
          <SelectField<Emo> label="EMO · resultado" value={v.emoResult} onChange={(x) => set("emoResult", x)} empty="— Sin resultado —" options={Object.entries(EMO_RESULT_LABEL).map(([value, label]) => ({ value: value as Emo, label }))} />
        </div>
        <p className="text-xs text-muted-foreground">Sin SCTR o EMO vigente («pendiente de documento», vencido o EMO «no apto») el colaborador no se puede asignar a una OT ni cargar en un parte. Se avisa 15 días antes del vencimiento.</p>
      </div>

      <Labeled id="emp-notes" label="Observaciones">
        <textarea id="emp-notes" className={textareaClass} rows={2} maxLength={2000} value={v.notes ?? ""} onChange={(e) => set("notes", e.target.value || null)} />
      </Labeled>

      {canEdit && (
        <Button variant="brand" onClick={save} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />} {v.id ? "Guardar cambios" : "Registrar colaborador"}
        </Button>
      )}
      <ActionMessage message={message} onClose={clear} />
    </fieldset>
  );
}
