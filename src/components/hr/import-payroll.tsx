"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, RotateCcw, Upload, X } from "lucide-react";
import { confirmPayrollImportAction, previewPayrollImportAction } from "@/app/(erp)/rrhh/personal/importar/actions";
import { EmptyRow, StatCard, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { selectClass } from "@/components/masters/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { payrollCostFormula } from "@/lib/hr/payroll-cost";
import { analyzePayrollRows, NEW_EMPLOYEE_REGIMES, planPayroll, type CargoChoice, type CargoPlan, type NewEmployeeRegime, type PlannedRow } from "@/lib/hr/payroll-import";
import { cargoDisplayName, PAYROLL_FIELD_LABEL, PAYROLL_FIELDS, pensionLabel, REQUIRED_FIELDS, SAT_COLUMNS } from "@/lib/hr/payroll-rules";
import { foldText } from "@/lib/inventory/import-rules";
import { LABOR_REGIME_LABEL } from "@/lib/labels";
import { cn, fmt } from "@/lib/utils";
import type { PayrollPreview } from "@/server/hr/payroll-import.service";

interface Props {
  /** Puede registrar la importación (RR. HH. › Crear) */
  canImport: boolean;
  /** Puede actualizar fichas existentes y crear cargos (RR. HH. › Modificar) */
  canUpdate: boolean;
}

type Message = { kind: "ok" | "error"; text: string } | null;

const FILTERS = [
  ["TODAS", "Todas las filas"],
  ["LISTAS", "Listas (verde)"],
  ["ERRORES", "Con error (rojo)"],
  ["NUEVO", "Nuevos"],
  ["ACTUALIZA", "Se actualizan"],
  ["SIN_CAMBIOS", "Sin cambios"],
  ["AVISOS", "Con avisos"],
  ["EXCLUIDA", "Excluidas"],
] as const;
type Filter = (typeof FILTERS)[number][0];

const STATUS: Record<PlannedRow["status"], { label: string; variant: "success" | "secondary" | "destructive" | "outline" }> = {
  NUEVO: { label: "Nuevo", variant: "success" },
  ACTUALIZA: { label: "Actualiza", variant: "success" },
  SIN_CAMBIOS: { label: "Sin cambios", variant: "secondary" },
  ERROR: { label: "Error", variant: "destructive" },
  EXCLUIDA: { label: "Excluida", variant: "outline" },
};

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toLocaleString("es-PE", { maximumFractionDigits: 2 })} MB`;
const pct = (a: number, b: number) => (b > 0 ? ((a - b) / b) * 100 : 0);

function matches(r: PlannedRow, filter: Filter, search: string) {
  const ok =
    filter === "TODAS" ||
    (filter === "LISTAS" && (r.status === "NUEVO" || r.status === "ACTUALIZA" || r.status === "SIN_CAMBIOS")) ||
    (filter === "ERRORES" && r.status === "ERROR") ||
    (filter === "AVISOS" && r.status !== "ERROR" && r.warnings.length > 0) ||
    filter === r.status;
  if (!ok || !search) return ok;
  return [r.dni, r.fullName, r.cargoRaw, r.jobTitleName].some((v) => v && foldText(v).includes(search));
}

/**
 * Carga masiva de personal desde la planilla mensual: archivo (arrastrar y
 * soltar) → vista previa por fila (nada se guarda) → cargos, régimen y filas →
 * confirmación explícita.
 */
export function ImportPayroll({ canImport, canUpdate }: Props) {
  const router = useRouter();
  const [file, setFile] = React.useState<File | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const [preview, setPreview] = React.useState<PayrollPreview | null>(null);
  const [cargos, setCargos] = React.useState<Record<string, CargoChoice>>({});
  const [regime, setRegime] = React.useState<NewEmployeeRegime>("MYPE");
  const [excluded, setExcluded] = React.useState<string[]>([]);
  const [filter, setFilter] = React.useState<Filter>("TODAS");
  const [search, setSearch] = React.useState("");
  const [message, setMessage] = React.useState<Message>(null);
  const [confirming, setConfirming] = React.useState(false);
  const [reviewed, setReviewed] = React.useState(false);
  const [done, setDone] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();
  const fileInput = React.useRef<HTMLInputElement>(null);

  const analyzed = React.useMemo(
    () =>
      preview
        ? analyzePayrollRows(preview.rows, { today: preview.context.today, rmv: Number(preview.context.remype.rmv), familyAllowancePct: Number(preview.context.remype.familyAllowancePct) })
        : [],
    [preview],
  );
  const plan = React.useMemo(() => (preview ? planPayroll(analyzed, preview.context, { cargos, regime, excluded }) : null), [preview, analyzed, cargos, regime, excluded]);
  const searchKey = foldText(search);
  const visible = React.useMemo(() => (plan ? plan.rows.filter((r) => matches(r, filter, searchKey)) : []), [plan, filter, searchKey]);
  const s = plan?.summary;
  const toImport = s ? s.create + s.update : 0;
  const usedCargos = plan ? plan.cargos.filter((c) => plan.rows.some((r) => r.cargoKey === c.key && (r.status === "NUEVO" || r.status === "ACTUALIZA"))) : [];
  const cargoErrors = usedCargos.filter((c) => c.errors.length);
  const needsUpdate = !!s && (s.update > 0 || usedCargos.some((c) => c.action === "CREAR" || c.addAlias));

  const blockers = [
    !canImport && "Puede revisar el archivo, pero registrar la importación requiere permiso de creación en RR. HH.",
    preview?.parsed.problem,
    cargoErrors.length > 0 && `Revise los cargos: ${cargoErrors.map((c) => `«${c.raw}» — ${c.errors[0]}`).join(" ")}`,
    s && toImport === 0 && !preview?.parsed.problem && "No hay filas para importar: todas están sin cambios, excluidas o con error.",
    needsUpdate && !canUpdate && "Actualizar fichas existentes o crear cargos requiere permiso de modificación en RR. HH.",
  ].filter((x): x is string => typeof x === "string" && x.length > 0);

  const resetReview = () => {
    setCargos({});
    setExcluded([]);
    setConfirming(false);
    setReviewed(false);
  };

  const runPreview = (f: File, sheet?: string) => {
    setMessage(null);
    setDone(null);
    setConfirming(false);
    setReviewed(false);
    setBusy("Leyendo la planilla…");
    startTransition(async () => {
      try {
        const form = new FormData();
        form.set("archivo", f);
        if (sheet) form.set("hoja", sheet);
        const res = await previewPayrollImportAction(form);
        if (!res.ok) {
          setMessage({ kind: "error", text: res.error });
          setPreview(null);
          return;
        }
        setPreview(res.preview);
        if (!sheet) resetReview();
        else setExcluded([]);
        setFilter("TODAS");
        setSearch("");
      } catch {
        setMessage({ kind: "error", text: "No se pudo enviar el archivo. Revise la conexión e intente otra vez." });
      } finally {
        setBusy(null);
      }
    });
  };

  const pickFile = (f: File | null) => {
    setFile(f);
    setPreview(null);
    resetReview();
    setMessage(null);
    if (!f) return;
    if (!/\.xls[xm]$/i.test(f.name)) {
      setMessage({ kind: "error", text: "El archivo debe ser un Excel .xlsx o .xlsm (si es .xls, ábralo y guárdelo como .xlsx)." });
      return;
    }
    runPreview(f);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (pending) return;
    pickFile(e.dataTransfer.files?.[0] ?? null);
  };

  const runConfirm = () => {
    if (!preview || !plan || !file) return;
    setMessage(null);
    setBusy("Registrando la importación…");
    startTransition(async () => {
      try {
        const form = new FormData();
        form.set("archivo", file);
        form.set(
          "datos",
          JSON.stringify({
            sha256: preview.sha256,
            sheet: preview.parsed.sheet,
            regime,
            cargos,
            excluded,
            expected: { create: plan.summary.create, update: plan.summary.update, jobTitles: plan.summary.jobTitlesToCreate },
          }),
        );
        const res = await confirmPayrollImportAction(form);
        if (!res.ok) {
          setMessage({ kind: "error", text: res.error });
          setConfirming(false);
          return;
        }
        setDone(res.message ?? `Importación ${res.result.number} registrada.`);
        setPreview(null);
        setFile(null);
        resetReview();
        if (fileInput.current) fileInput.current.value = "";
        router.refresh();
      } catch {
        setMessage({ kind: "error", text: "No se pudo registrar la importación. Revise la conexión e intente otra vez; nada se guardó a medias." });
        setConfirming(false);
      } finally {
        setBusy(null);
      }
    });
  };

  const setCargo = (key: string, choice: CargoChoice) => {
    setConfirming(false);
    setReviewed(false);
    setCargos((prev) => ({ ...prev, [key]: choice }));
  };
  const toggleRow = (id: string, include: boolean) => {
    setConfirming(false);
    setReviewed(false);
    setExcluded((prev) => (include ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const jobs = preview?.context.jobTitles ?? [];
  const resources = preview?.context.laborResources.filter((r) => r.isActive) ?? [];
  const parsed = preview?.parsed;

  return (
    <div className="space-y-5">
      {/* 1. Archivo */}
      <section className="space-y-3 rounded-lg border bg-card p-4" aria-labelledby="payroll-file-title">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="payroll-file-title" className="text-sm font-semibold uppercase tracking-wide text-brand-navy dark:text-brand-cyan">
            1. Archivo de planilla
          </h2>
          <Button asChild size="sm" variant="outline">
            <a href="/api/rrhh/personal/plantilla" download>
              <Download /> Descargar plantilla modelo (.xlsx)
            </a>
          </Button>
        </div>
        <label
          onDragOver={(e) => {
            e.preventDefault();
            if (!pending) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors",
            dragging ? "border-brand-blue bg-brand-blue/5" : "border-muted-foreground/30 hover:border-brand-blue/60 hover:bg-accent/40",
            pending && "pointer-events-none opacity-60",
          )}
        >
          <FileSpreadsheet className="size-8 text-brand-blue" aria-hidden />
          <span className="text-sm font-medium">{file ? file.name : "Arrastre aquí la planilla mensual (.xlsx o .xlsm) o haga clic para elegirla"}</span>
          <span className="text-xs text-muted-foreground">
            {file ? `${mb(file.size)} · haga clic o arrastre otro archivo para cambiarlo` : "Formato «PLANILLA MENSUAL SAT …» o la plantilla modelo · máx. 15 MB · la vista previa no guarda nada"}
          </span>
          <input
            ref={fileInput}
            type="file"
            accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel.sheet.macroEnabled.12"
            className="sr-only"
            onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
            disabled={pending}
          />
        </label>
        {parsed && file && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-64 space-y-1 text-xs font-medium text-muted-foreground">
              Hoja (pestaña) que se lee
              <select value={parsed.sheet} onChange={(e) => runPreview(file, e.target.value)} className={selectClass} disabled={pending}>
                {parsed.sheets.map((sh) => (
                  <option key={sh.name} value={sh.name}>
                    {sh.name.trim()}
                    {sh.hidden ? " (oculta)" : ""}
                    {sh.hasHeader ? " · planilla" : ""}
                  </option>
                ))}
              </select>
            </label>
            <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => runPreview(file, parsed.sheet)} disabled={pending}>
              <Upload /> Volver a leer
            </Button>
          </div>
        )}
      </section>

      {busy && (
        <p role="status" className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          <FileSpreadsheet className="size-4 animate-pulse" aria-hidden /> {busy}
        </p>
      )}
      {message && <Banner message={message} onClose={() => setMessage(null)} />}
      {done && (
        <div role="status" className="space-y-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-200">
          <p className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> {done}
          </p>
          <p className="pl-6 text-xs">
            Los nuevos quedan con SCTR y EMO «Pendiente de documento»: complételos en su ficha para habilitarlos a campo.
          </p>
          <div className="flex flex-wrap gap-3 pl-6 text-xs">
            <Link href="/rrhh/personal" className="font-medium underline-offset-2 hover:underline">
              Ver personal
            </Link>
            <Link href="/rrhh/personal?filtro=alertas" className="font-medium underline-offset-2 hover:underline">
              Ver pendientes de SCTR / EMO
            </Link>
            <Link href="/rrhh/cargos" className="font-medium underline-offset-2 hover:underline">
              Ver cargos
            </Link>
          </div>
        </div>
      )}

      {preview && parsed && plan && s && (
        <section className="space-y-4" aria-labelledby="payroll-review-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="payroll-review-title" className="text-sm font-semibold uppercase tracking-wide text-brand-navy dark:text-brand-cyan">
              2. Vista previa
            </h2>
            <p className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{preview.fileName}</span> · {mb(preview.size)} · hoja «{parsed.sheet.trim()}»
              {parsed.title.period ? ` · periodo ${parsed.title.period}` : ""}
              {parsed.headerRows ? ` · encabezados en ${parsed.headerRows[0] === parsed.headerRows[1] ? `la fila ${parsed.headerRows[0]}` : `las filas ${parsed.headerRows[0]} a ${parsed.headerRows[1]}`}` : ""}
            </p>
          </div>

          {parsed.problem && (
            <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {parsed.problem}
            </p>
          )}
          {preview.previous.length > 0 && (
            <Notice tone="warn">
              Este mismo archivo ya se importó: {preview.previous.map((p) => `${p.number} (hoja ${p.sheet.trim()}, ${fmt.dateTime(p.createdAt)}${p.user ? `, ${p.user}` : ""})`).join("; ")}. Si lo importa otra vez, solo
              se aplican las diferencias (upsert por DNI): no se duplica a nadie.
            </Notice>
          )}
          {preview.context.activeNotInFile > 0 && (
            <Notice tone="info">
              {preview.context.activeNotInFile} colaborador(es) activo(s) del ERP no figuran en este archivo: no se modifican (cada planilla — Outsourcing, Oficina, GAT… — se carga por separado; el cese se registra
              con la fecha de cese o en la ficha).
            </Notice>
          )}

          <details className="rounded-md border bg-card px-3 py-2 text-xs">
            <summary className="cursor-pointer font-medium">
              Columnas leídas{Object.values(parsed.columns).some((c) => !c.standard) ? " (alguna no está en la letra del formato SAT)" : " (formato SAT)"}
            </summary>
            <ul className="mt-2 grid gap-1 sm:grid-cols-2">
              {PAYROLL_FIELDS.map((f) => {
                const c = parsed.columns[f];
                return (
                  <li key={f}>
                    <span className="font-medium">{PAYROLL_FIELD_LABEL[f]}</span>:{" "}
                    {c ? (
                      <span className={cn(!c.standard && "text-amber-700 dark:text-amber-300")}>
                        columna {c.letter} «{c.header}»{!c.standard && ` (en el formato SAT es ${SAT_COLUMNS[f]})`}
                      </span>
                    ) : (
                      <span className={REQUIRED_FIELDS.includes(f) ? "text-destructive" : "text-muted-foreground"}>no encontrada{REQUIRED_FIELDS.includes(f) ? " (obligatoria)" : ""}</span>
                    )}
                  </li>
                );
              })}
            </ul>
            {parsed.legend.length > 0 && <p className="mt-2 text-muted-foreground">Leyenda de colores: {parsed.legend.map((l) => l.label).join(" · ")}. «PERSONAL DE BAJA» sin fecha de cese se registra cesado.</p>}
          </details>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatCard label="Filas" value={s.rows} hint={s.excluded ? `${s.excluded} excluida(s)` : "personas leídas"} />
            <StatCard label="Nuevos" value={s.create} tone={s.create ? "good" : "default"} hint="se crean activos" />
            <StatCard label="Se actualizan" value={s.update} hint="mismo DNI en el ERP" />
            <StatCard label="Sin cambios" value={s.unchanged} hint="ya están al día" />
            <StatCard label="Cesados" value={s.ceased} tone={s.ceased ? "warn" : "default"} hint={s.rehired ? `${s.rehired} reingreso(s)` : "cese pasado o de baja"} />
            <StatCard label="Errores" value={s.errors} tone={s.errors ? "bad" : "good"} hint={`${s.withWarnings} con avisos`} />
          </div>

          {/* Cargos y régimen */}
          <div className="space-y-3 rounded-lg border bg-card p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">Cargos de la planilla → cargos del ERP</h3>
                <p className="text-xs text-muted-foreground">
                  Se asocian por nombre (o por un alias recordado de importaciones anteriores). Si elige otro cargo, el texto de la planilla se recuerda para la próxima vez. El cargo
                  nuevo se vincula a la tarifa de mano de obra del APU con el mismo puesto; la tarifa no se modifica.
                </p>
              </div>
              <label className="min-w-56 space-y-1 text-xs font-medium text-muted-foreground">
                Régimen laboral de los nuevos
                <select
                  value={regime}
                  onChange={(e) => {
                    setRegime(e.target.value as NewEmployeeRegime);
                    setConfirming(false);
                  }}
                  className={selectClass}
                  disabled={pending}
                >
                  {NEW_EMPLOYEE_REGIMES.map((r) => (
                    <option key={r} value={r}>
                      {LABOR_REGIME_LABEL[r] ?? r}
                      {r === "MYPE" ? " (pequeña empresa, como el APU)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="overflow-auto rounded-md border">
              <table className="w-full min-w-[900px] text-sm">
                <thead className={TABLE_HEAD}>
                  <tr>
                    <th className={TH}>Cargo en la planilla</th>
                    <th className={TH}>Cargo del ERP</th>
                    <th className={TH}>Tarifa de mano de obra (APU)</th>
                    <th className={TH}>Observaciones</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.cargos.map((c) => (
                    <CargoRow key={c.key} cargo={c} jobs={jobs} resources={resources} onChange={setCargo} disabled={pending} />
                  ))}
                  {plan.cargos.length === 0 && <EmptyRow colSpan={4}>Sin cargos en el archivo.</EmptyRow>}
                </tbody>
              </table>
            </div>
          </div>

          {/* Filas */}
          <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-card p-3">
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              Mostrar
              <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className={`${selectClass} min-w-44`}>
                {FILTERS.map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-56 flex-1 space-y-1 text-xs font-medium text-muted-foreground">
              Buscar
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="DNI, nombre o cargo" />
            </label>
            {(excluded.length > 0 || Object.keys(cargos).length > 0) && (
              <Button type="button" variant="ghost" size="sm" className="h-9" onClick={resetReview}>
                <RotateCcw /> Deshacer cambios de la revisión
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Verde = listo para crear o actualizar · rojo = error (no se importa; corrija el archivo y vuelva a cargarlo) · ámbar = aviso. Desmarque una fila para excluirla. Se muestran{" "}
            {visible.length} de {plan.rows.length}.
          </p>

          <div className="max-h-[70vh] overflow-auto rounded-md border">
            <table className="w-full min-w-[1500px] text-sm">
              <thead className={cn(TABLE_HEAD, "sticky top-0 z-10")}>
                <tr>
                  <th className={cn(TH, "w-10")}>
                    <span className="sr-only">Incluir</span>
                  </th>
                  <th className={TH}>Fila</th>
                  <th className={TH}>Estado</th>
                  <th className={TH}>DNI / C.E.</th>
                  <th className={cn(TH, "min-w-56")}>Apellidos · nombres</th>
                  <th className={cn(TH, "min-w-48")}>Cargo</th>
                  <th className={TH}>Ingreso / cese</th>
                  <th className={cn(TH, "text-right")}>Sueldo + AF</th>
                  <th className={TH}>Pensiones</th>
                  <th className={TH}>Banco · cuenta</th>
                  <th className={cn(TH, "text-right")}>Costo empresa</th>
                  <th className={cn(TH, "min-w-72")}>Cambios, errores y avisos</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <PayrollLine key={r.id} row={r} onToggle={toggleRow} disabled={pending} />
                ))}
                {visible.length === 0 && <EmptyRow colSpan={12}>Ninguna fila coincide con el filtro.</EmptyRow>}
              </tbody>
            </table>
          </div>

          <details className="rounded-md border bg-card px-3 py-2 text-xs">
            <summary className="cursor-pointer font-medium">¿Cómo se calculan la tarifa de planilla y el costo hora-hombre?</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
              <li>
                <span className="font-medium text-foreground">Tarifa de planilla (tareo)</span>: valor-hora = (sueldo + asignación familiar) ÷ 30 ÷ 8 y jornal = (sueldo + AF) ÷ 30. Es la base
                de las horas extra al 25 % y 35 % y del dominical en el tareo.
              </li>
              <li>
                <span className="font-medium text-foreground">Costo empresa</span> (misma fórmula del tarifario de Maestros › Recursos y de la hoja Personal del APU): {payrollCostFormula({ method: "REMYPE", dailyHours: 8, ratesFrom: "TARIFA" })}
              </li>
              <li>{payrollCostFormula({ method: "GENERAL", dailyHours: 8, ratesFrom: "TARIFA" })}</li>
              <li>
                Se compara con la <span className="font-medium text-foreground">tarifa APU</span> del recurso de mano de obra vinculado al cargo (precio por hh que congelan las cotizaciones).
                La importación <span className="font-medium text-foreground">no cambia</span> esa tarifa: si la planilla real difiere, actualícela usted en Maestros › Recursos.
              </li>
            </ul>
          </details>

          {/* 3. Confirmación */}
          <div className="space-y-2 rounded-lg border bg-card p-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-brand-navy dark:text-brand-cyan">3. Confirmación</h2>
            {blockers.length > 0 ? (
              <ul className="space-y-1 text-sm text-destructive" role="alert">
                {blockers.map((b) => (
                  <li key={b} className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {b}
                  </li>
                ))}
              </ul>
            ) : confirming ? (
              <div className="space-y-3">
                <ul className="list-disc space-y-0.5 pl-5 text-sm">
                  <li>
                    Se crearán <b>{s.create}</b> colaborador(es) ({LABOR_REGIME_LABEL[regime]}) y se actualizarán <b>{s.update}</b> por DNI{s.unchanged ? `; ${s.unchanged} ya están al día` : ""}.
                  </li>
                  {s.ceased > 0 && <li>{s.ceased} quedarán cesados (salen de cuadrillas y partes; se liberan sus asignaciones abiertas).</li>}
                  {s.jobTitlesToCreate > 0 && <li>Se crearán {s.jobTitlesToCreate} cargo(s) en RR. HH. › Cargos.</li>}
                  {s.errors + s.excluded > 0 && <li>{s.errors} fila(s) con error y {s.excluded} excluida(s) NO se importan.</li>}
                  <li>SCTR y EMO de los nuevos quedan «Pendiente de documento»: no podrán asignarse a una OT ni ir en un parte hasta completarlos.</li>
                  <li>Las tarifas de mano de obra del APU no cambian. Todo se guarda o nada, con un número PER y auditoría.</li>
                </ul>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} disabled={pending} /> Revisé la vista previa y confirmo la carga.
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="brand" onClick={runConfirm} disabled={pending || !reviewed}>
                    <CheckCircle2 /> Confirmar importación
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setConfirming(false)} disabled={pending}>
                    Cancelar
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="brand" onClick={() => setConfirming(true)} disabled={pending}>
                  <FileSpreadsheet /> Importar {toImport} colaborador(es)
                </Button>
                <p className="text-xs text-muted-foreground">
                  {s.create} nuevo(s), {s.update} actualización(es){s.errors ? `, ${s.errors} con error (se omiten)` : ""}. Se pedirá confirmación.
                </p>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function CargoRow({
  cargo: c,
  jobs,
  resources,
  onChange,
  disabled,
}: {
  cargo: CargoPlan;
  jobs: PayrollPreview["context"]["jobTitles"];
  resources: PayrollPreview["context"]["laborResources"];
  onChange: (key: string, choice: CargoChoice) => void;
  disabled: boolean;
}) {
  const value = c.action === "CREAR" ? "__NUEVO__" : c.jobTitle.id!;
  return (
    <tr className={cn("border-t align-top", c.errors.length && "bg-destructive/5")}>
      <td className={TD}>
        <p className="font-medium">{c.raw}</p>
        <p className="text-xs text-muted-foreground">{c.rows} persona(s)</p>
      </td>
      <td className={TD}>
        <select
          value={value}
          onChange={(e) => onChange(c.key, e.target.value === "__NUEVO__" ? { jobTitleId: null, laborResourceId: c.suggestedResourceId } : { jobTitleId: e.target.value })}
          className={cn(selectClass, "h-8 min-w-60")}
          disabled={disabled}
          aria-label={`Cargo del ERP para ${c.raw}`}
        >
          <option value="__NUEVO__">+ Crear «{c.action === "CREAR" ? c.jobTitle.name : cargoDisplayName(c.raw)}»</option>
          {jobs
            .filter((j) => j.isActive || j.id === c.jobTitle.id)
            .map((j) => (
              <option key={j.id} value={j.id}>
                {j.name} ({j.code})
              </option>
            ))}
        </select>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          {c.action === "CREAR" ? `Nuevo · código ${c.jobTitle.code}` : c.match?.id === c.jobTitle.id ? `Coincide por ${c.match.via === "NOMBRE" ? "nombre" : c.match.via === "CODIGO" ? "código" : c.match.via === "ALIAS" ? "alias" : "nombre parecido"}` : "Elegido en la revisión"}
          {c.addAlias ? " · se recordará el texto de la planilla" : ""}
        </p>
      </td>
      <td className={cn(TD, "text-xs")}>
        {c.action === "CREAR" ? (
          <select
            value={c.laborResource?.id ?? ""}
            onChange={(e) => onChange(c.key, { jobTitleId: null, laborResourceId: e.target.value || null })}
            className={cn(selectClass, "h-8 min-w-60")}
            disabled={disabled}
            aria-label={`Tarifa de mano de obra para ${c.raw}`}
          >
            <option value="">— Sin vincular —</option>
            {resources.map((r) => (
              <option key={r.id} value={r.id}>
                {r.code} · {r.name} (S/ {r.unitPrice.toFixed(2)}/h){r.id === c.suggestedResourceId ? " · sugerida" : ""}
              </option>
            ))}
          </select>
        ) : c.laborResource ? (
          <span>
            <span className="font-mono">{c.laborResource.code}</span> · {c.laborResource.name} · S/ {c.laborResource.unitPrice.toFixed(2)}/h
          </span>
        ) : (
          <span className="text-muted-foreground">Sin vincular (se define en RR. HH. › Cargos)</span>
        )}
      </td>
      <td className={cn(TD, "text-xs")}>
        {c.errors.map((e) => (
          <p key={e} className="text-destructive">
            {e}
          </p>
        ))}
        {c.warnings.map((w) => (
          <p key={w} className="text-amber-700 dark:text-amber-300">
            {w}
          </p>
        ))}
        {!c.errors.length && !c.warnings.length && <span className="text-muted-foreground">—</span>}
      </td>
    </tr>
  );
}

const PayrollLine = React.memo(function PayrollLine({ row: r, onToggle, disabled }: { row: PlannedRow; onToggle: (id: string, include: boolean) => void; disabled: boolean }) {
  const error = r.status === "ERROR";
  const out = r.status === "EXCLUIDA";
  const ready = !error && !out;
  const st = STATUS[r.status];
  const diff = r.cost && r.apuRate ? pct(r.cost.hourlyCost, r.apuRate.hourly) : null;
  return (
    <tr className={cn("border-t align-top", error ? "bg-destructive/10" : out ? "bg-muted/40 text-muted-foreground" : "bg-emerald-500/[0.06] hover:bg-emerald-500/10")}>
      <td className={TD}>
        <input
          type="checkbox"
          checked={ready}
          disabled={disabled || error}
          onChange={(e) => onToggle(r.id, e.target.checked)}
          aria-label={`Incluir la fila ${r.row}`}
          title={error ? "Fila con error: no se importa" : "Incluir en la importación"}
        />
      </td>
      <td className={cn(TD, "whitespace-nowrap font-mono text-xs")}>{r.row}</td>
      <td className={TD}>
        <Badge variant={st.variant}>{st.label}</Badge>
        {r.legend && <p className="mt-0.5 max-w-36 text-[11px] text-muted-foreground">{r.legend}</p>}
      </td>
      <td className={cn(TD, "whitespace-nowrap font-mono text-xs")}>
        {r.dni ?? <span className="text-destructive">—</span>}
        {r.docKind === "CE" && <p className="font-sans text-[11px] text-muted-foreground">Carné ext.</p>}
      </td>
      <td className={TD}>
        {r.lastName ? (
          <>
            <p className="font-medium">{r.lastName}</p>
            <p className="text-xs">{r.firstName}</p>
          </>
        ) : (
          <p className="text-xs">{r.fullName ?? "—"}</p>
        )}
        {r.existing && (
          <Link href={`/rrhh/personal/${r.existing.id}`} className="text-[11px] text-brand-blue hover:underline">
            Ficha en el ERP{r.existing.isActive ? "" : " (cesado)"}
          </Link>
        )}
      </td>
      <td className={cn(TD, "text-xs")}>
        <p>{r.cargoRaw ?? "—"}</p>
        {r.jobTitleName && foldText(r.jobTitleName) !== foldText(r.cargoRaw) && <p className="text-muted-foreground">→ {r.jobTitleName}</p>}
      </td>
      <td className={cn(TD, "whitespace-nowrap text-xs")}>
        <p>{r.hireDate ? fmt.date(r.hireDate) : "—"}</p>
        {r.endDate && <p className={cn(!r.active && "font-medium text-destructive")}>Cese {fmt.date(r.endDate)}</p>}
        {!r.endDate && !r.active && ready && <p className="font-medium text-destructive">Cesado</p>}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-xs tabular-nums">
        {r.salary != null ? fmt.money(r.salary) : "—"}
        {r.familyAllowance && <p className="text-muted-foreground">+ AF {fmt.money(r.familyAmount)}</p>}
      </td>
      <td className={cn(TD, "text-xs")}>
        <p>{pensionLabel(r.pensionSystem, r.afpCommission)}</p>
        {r.cuspp && <p className="font-mono text-muted-foreground">{r.cuspp}</p>}
      </td>
      <td className={cn(TD, "text-xs")}>
        <p>{r.bankName ?? "—"}</p>
        {r.bankAccount && <p className="font-mono text-muted-foreground">{r.bankAccount}</p>}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right text-xs tabular-nums" title={r.cost ? payrollCostFormula(r.cost) : undefined}>
        {r.cost ? (
          <>
            <p className="font-mono">S/ {r.cost.hourlyCost.toFixed(2)}/h</p>
            <p className="font-mono text-muted-foreground">S/ {r.cost.dailyCost.toFixed(2)}/día</p>
            {r.apuRate ? (
              <p className={cn("mt-0.5", diff != null && Math.abs(diff) >= 5 ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>
                APU {r.apuRate.code}: S/ {r.apuRate.hourly.toFixed(2)} ({diff! >= 0 ? "+" : ""}
                {diff!.toFixed(1)} %)
              </p>
            ) : (
              <p className="mt-0.5 text-muted-foreground">Sin tarifa APU</p>
            )}
          </>
        ) : (
          "—"
        )}
      </td>
      <td className={cn(TD, "text-xs")}>
        {r.errors.length > 0 && (
          <ul className="space-y-0.5 text-destructive">
            {r.errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        )}
        {r.changes.length > 0 && (
          <ul className="space-y-0.5">
            {r.changes.map((c) => (
              <li key={c.field}>
                <span className="font-medium">{c.label}</span>: {c.from} → {c.to}
              </li>
            ))}
          </ul>
        )}
        {r.warnings.length > 0 && (
          <ul className="space-y-0.5 text-amber-700 dark:text-amber-300">
            {r.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        )}
        {r.status === "NUEVO" && <p className="text-muted-foreground">SCTR / EMO: pendiente de documento</p>}
      </td>
    </tr>
  );
});

function Banner({ message, onClose }: { message: NonNullable<Message>; onClose: () => void }) {
  const ok = message.kind === "ok";
  return (
    <div
      role={ok ? "status" : "alert"}
      className={cn(
        "flex items-start gap-2 whitespace-pre-line rounded-md border px-3 py-2 text-sm",
        ok ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200" : "border-destructive/40 bg-destructive/10 text-destructive",
      )}
    >
      {ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <p className="min-w-0 flex-1">{message.text}</p>
      <button type="button" onClick={onClose} className="opacity-70 hover:opacity-100" aria-label="Cerrar mensaje">
        <X className="size-4" />
      </button>
    </div>
  );
}

function Notice({ tone, children }: { tone: "warn" | "info"; children: React.ReactNode }) {
  return (
    <p
      className={cn(
        "rounded-md border px-3 py-2 text-sm",
        tone === "warn" ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200" : "bg-muted/40 text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}
