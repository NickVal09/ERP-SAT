"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, RotateCcw, Upload, X } from "lucide-react";
import { confirmInventoryImportAction, previewInventoryImportAction } from "@/app/(erp)/almacen/importar/actions";
import { StatCard, TABLE_HEAD, TD, TH, EmptyRow } from "@/components/erp/page-parts";
import { selectClass } from "@/components/masters/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { analyzeRows, planImport, rowLabel, rowsWithChoices, type ImportPreview, type PlannedLine } from "@/lib/inventory/import-plan";
import { IMPORT_CATEGORIES, IMPORT_CATEGORY_LABEL, matchText, type ImportCategory } from "@/lib/inventory/import-rules";
import { cn, fmt } from "@/lib/utils";

interface WarehouseOption {
  id: string;
  code: string;
  name: string;
}

interface Props {
  warehouses: WarehouseOption[];
  /** Puede registrar la importación (Almacén › Crear) */
  canImport: boolean;
  /** Puede ajustar stock existente (Almacén › Modificar) */
  canAdjust: boolean;
}

type Message = { kind: "ok" | "error"; text: string } | null;
type Done = { number: string; warehouseId: string; text: string };

const FILTERS = [
  ["TODAS", "Todas las filas"],
  ["ERRORES", "Con errores"],
  ["AVISOS", "Con avisos"],
  ["NUEVOS", "Ítems nuevos"],
  ["EXISTEN", "Ya existen"],
  ["MATERIAL", "Materiales"],
  ["EQUIPO", "Equipos"],
  ["OMITIR", "Omitidas"],
] as const;
type Filter = (typeof FILTERS)[number][0];

const nf = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });
const n = (v: number) => nf.format(v);
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toLocaleString("es-PE", { maximumFractionDigits: 1 })} MB`;

function matches(line: PlannedLine, filter: Filter, search: string) {
  const active = line.category !== "OMITIR";
  const ok =
    filter === "TODAS" ||
    (filter === "ERRORES" && active && line.errors.length > 0) ||
    (filter === "AVISOS" && active && line.warnings.length > 0) ||
    (filter === "NUEVOS" && active && line.status === "NUEVO") ||
    (filter === "EXISTEN" && active && line.status === "EXISTE") ||
    (filter === "MATERIAL" && line.category === "MATERIAL") ||
    (filter === "EQUIPO" && line.category === "EQUIPO") ||
    (filter === "OMITIR" && !active);
  if (!ok || !search) return ok;
  return [line.description, line.brand, line.model, line.serial, line.location, line.match?.code].some((v) => v && matchText(v).includes(search));
}

/**
 * Importación del Excel de inventario: archivo → vista previa (nada se guarda)
 * → revisión (almacén y categoría por fila) → confirmación.
 */
export function ImportInventory({ warehouses, canImport, canAdjust }: Props) {
  const router = useRouter();
  const [file, setFile] = React.useState<File | null>(null);
  const [warehouseId, setWarehouseId] = React.useState(warehouses[0]?.id ?? "");
  const [preview, setPreview] = React.useState<ImportPreview | null>(null);
  const [choices, setChoices] = React.useState<Record<string, ImportCategory>>({});
  const [filter, setFilter] = React.useState<Filter>("TODAS");
  const [search, setSearch] = React.useState("");
  const [message, setMessage] = React.useState<Message>(null);
  const [confirming, setConfirming] = React.useState(false);
  const [done, setDone] = React.useState<Done | null>(null);
  const [pending, startTransition] = React.useTransition();
  const [busy, setBusy] = React.useState<string | null>(null);
  const fileInput = React.useRef<HTMLInputElement>(null);

  const lines = React.useMemo(() => (preview ? analyzeRows(preview.rows) : []), [preview]);
  const plan = React.useMemo(() => (preview ? planImport(lines, warehouseId, preview.context, choices) : null), [preview, lines, warehouseId, choices]);
  const warehouse = warehouses.find((w) => w.id === warehouseId) ?? null;
  const searchKey = matchText(search);
  const visible = React.useMemo(() => (plan ? plan.lines.filter((l) => matches(l, filter, searchKey)) : []), [plan, filter, searchKey]);

  const s = plan?.summary;
  const changed = plan ? plan.lines.filter((l) => l.category !== l.suggested).length : 0;
  const adjustments = plan ? plan.lines.filter((l) => l.category === "MATERIAL" && l.movement && l.movement.type !== "SALDO_INICIAL").length : 0;
  const newMaterials = plan ? plan.lines.filter((l) => l.category === "MATERIAL" && l.status === "NUEVO").length : 0;
  const newEquipment = plan ? plan.lines.filter((l) => l.category === "EQUIPO" && l.status === "NUEVO").length : 0;
  const updates = plan ? plan.lines.filter((l) => l.category === "EQUIPO" && l.equipmentUpdate).length : 0;
  const hasCostColumn = !!preview?.sheets.some((sh) => sh.columns.cost);
  const blockers = [
    !canImport && "Puede revisar el archivo, pero registrar la importación requiere permiso de creación en Almacén.",
    !warehouse && "Elija el almacén de destino.",
    s && s.errors > 0 && `Hay ${s.errors} ítem(s) con error: corríjalos en el archivo o márquelos «Omitir».`,
    s && s.materials + s.equipment === 0 && "Todas las filas están marcadas «Omitir».",
    adjustments > 0 && !canAdjust && `El conteo implica ${adjustments} ajuste(s) sobre stock ya registrado: requiere permiso para ajustar inventario.`,
  ].filter((x): x is string => typeof x === "string");

  const pickFile = (f: File | null) => {
    setFile(f);
    setPreview(null);
    setChoices({});
    setConfirming(false);
    setMessage(null);
  };

  const runPreview = () => {
    if (!file) {
      setMessage({ kind: "error", text: "Elija el archivo Excel del inventario." });
      return;
    }
    setMessage(null);
    setDone(null);
    setConfirming(false);
    setBusy("Leyendo el archivo… puede tardar unos segundos si trae muchas fotos.");
    startTransition(async () => {
      try {
        const form = new FormData();
        form.set("archivo", file);
        const res = await previewInventoryImportAction(form);
        if (!res.ok) {
          setMessage({ kind: "error", text: res.error });
          return;
        }
        setPreview(res.preview);
        setChoices({});
        setFilter("TODAS");
        setSearch("");
        if (!res.preview.warehouses.some((w) => w.id === warehouseId)) setWarehouseId(res.preview.warehouses[0]?.id ?? "");
      } catch {
        setMessage({ kind: "error", text: "No se pudo enviar el archivo. Revise la conexión e intente otra vez." });
      } finally {
        setBusy(null);
      }
    });
  };

  const runConfirm = () => {
    if (!preview || !plan || !warehouse) return;
    setMessage(null);
    setBusy(`Registrando la importación en ${warehouse.code}…`);
    startTransition(async () => {
      try {
        const res = await confirmInventoryImportAction({
          warehouseId: warehouse.id,
          fileName: preview.fileName,
          sha256: preview.sha256,
          rows: rowsWithChoices(preview.rows, lines, choices),
          expected: { newItems: plan.summary.newItems, movements: plan.summary.movements },
        });
        if (!res.ok) {
          setMessage({ kind: "error", text: res.error });
          setConfirming(false);
          return;
        }
        setDone({ number: res.number, warehouseId: res.warehouseId, text: res.message ?? `Importación ${res.number} registrada.` });
        setPreview(null);
        setFile(null);
        setChoices({});
        setConfirming(false);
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

  const setCategory = React.useCallback((key: string, c: ImportCategory) => {
    setConfirming(false);
    setChoices((prev) => ({ ...prev, [key]: c }));
  }, []);
  const changeWarehouse = (id: string) => {
    setWarehouseId(id);
    setConfirming(false);
  };
  const resetChoices = () => {
    setChoices({});
    setConfirming(false);
  };
  const omitErrors = () => {
    if (!plan) return;
    const next = { ...choices };
    for (const l of plan.lines) if (l.category !== "OMITIR" && l.errors.length) next[l.key] = "OMITIR";
    setChoices(next);
    setConfirming(false);
  };

  return (
    <div className="space-y-5">
      {/* 1. Archivo y almacén */}
      <section className="space-y-3 rounded-lg border bg-card p-4" aria-labelledby="import-file-title">
        <h2 id="import-file-title" className="text-sm font-semibold uppercase tracking-wide text-brand-navy dark:text-brand-cyan">
          1. Archivo y almacén
        </h2>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-56 space-y-1 text-xs font-medium text-muted-foreground">
            Almacén de destino
            <select value={warehouseId} onChange={(e) => changeWarehouse(e.target.value)} className={selectClass} disabled={pending}>
              {warehouses.length === 0 && <option value="">No hay almacenes activos</option>}
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} · {w.name}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-64 flex-1 space-y-1 text-xs font-medium text-muted-foreground">
            Excel de inventario (.xlsx, máx. 30 MB)
            <Input
              ref={fileInput}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
              disabled={pending}
              className="cursor-pointer file:mr-3 file:border-0 file:bg-transparent file:text-sm file:font-medium"
            />
          </label>
          <Button type="button" variant="brand" className="h-9" onClick={runPreview} disabled={pending || !file}>
            <Upload /> Previsualizar
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Formato del inventario institucional: una hoja por estante con UBICACIÓN, DESCRIPCIÓN, MARCA, MODELO, # SERIE, UND, STOCK FÍSICO y OBSERVACIONES
          (opcional: costo unitario). La vista previa no guarda nada.
        </p>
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
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> {done.text}
          </p>
          <div className="flex flex-wrap gap-3 pl-6 text-xs">
            <Link href={`/almacen?almacen=${done.warehouseId}`} className="font-medium underline-offset-2 hover:underline">
              Ver stock del almacén
            </Link>
            <Link href={`/almacen/movimientos?almacen=${done.warehouseId}`} className="font-medium underline-offset-2 hover:underline">
              Ver movimientos
            </Link>
            <Link href="/almacen/equipos" className="font-medium underline-offset-2 hover:underline">
              Ver equipos
            </Link>
          </div>
        </div>
      )}

      {preview && plan && s && (
        <section className="space-y-3" aria-labelledby="import-review-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="import-review-title" className="text-sm font-semibold uppercase tracking-wide text-brand-navy dark:text-brand-cyan">
              2. Revisión
            </h2>
            <p className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{preview.fileName}</span> · {mb(preview.size)} · {preview.sheets.filter((sh) => sh.headerRow != null).length} hoja(s)
            </p>
          </div>

          {preview.previous.length > 0 && (
            <Notice tone="warn">
              Este mismo archivo ya se importó:{" "}
              {preview.previous.map((p) => `${p.number} (${p.warehouse}, ${fmt.dateTime(p.createdAt)}${p.user ? `, ${p.user}` : ""})`).join("; ")}. Si lo importa otra vez,
              los materiales existentes solo se ajustan por la diferencia de conteo.
            </Notice>
          )}
          {!hasCostColumn && <Notice tone="info">El archivo no tiene columna de costo: los saldos iniciales sin costo de lista se valorizan en S/ 0 en el kardex.</Notice>}

          <details className="rounded-md border bg-card px-3 py-2 text-xs">
            <summary className="cursor-pointer font-medium">Hojas leídas y columnas</summary>
            <ul className="mt-2 space-y-1.5">
              {preview.sheets.map((sh) => (
                <li key={sh.name}>
                  <span className="font-medium">{sh.name}</span>
                  {sh.headerRow != null ? (
                    <span className="text-muted-foreground">
                      {" "}
                      — encabezados en la fila {sh.headerRow}, {sh.rows} fila(s). Columnas usadas: {Object.values(sh.columns).join(", ")}.
                      {sh.ignored.length > 0 && ` No se usan: ${sh.ignored.join(", ")}.`}
                    </span>
                  ) : null}
                  {sh.notes.map((note) => (
                    <span key={note} className="text-amber-700 dark:text-amber-300">
                      {" "}
                      {note}
                    </span>
                  ))}
                </li>
              ))}
              {preview.hiddenSheets.length > 0 && <li className="text-muted-foreground">Hojas ocultas (no se leen): {preview.hiddenSheets.join(", ")}.</li>}
            </ul>
          </details>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatCard label="Filas" value={s.rows} hint={s.duplicates ? `${s.lines} ítems · ${s.duplicates} repetida(s) sumada(s)` : `${s.lines} ítems`} />
            <StatCard label="Materiales" value={s.materials} hint="Con stock y kardex" />
            <StatCard label="Equipos" value={s.equipment} hint="Ficha de equipo, sin kardex" />
            <StatCard label="Ítems nuevos" value={s.newItems} hint={`${s.existing} ya existen · ${s.omitted} omitida(s)`} />
            <StatCard label="Movimientos" value={s.movements} hint={s.zeroCost ? `${s.zeroCost} valorizado(s) en 0` : "Saldo inicial o ajuste"} tone={s.zeroCost ? "warn" : "default"} />
            <StatCard label="Errores" value={s.errors} tone={s.errors ? "bad" : "good"} hint={`${s.warnings} ítem(s) con avisos`} />
          </div>
          {s.unitsToCreate.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Se crearán las unidades: {s.unitsToCreate.map((u) => `${u.code} (${u.name})`).join(", ")}.
            </p>
          )}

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
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Descripción, marca, modelo, serie o ubicación" />
            </label>
            {s.errors > 0 && (
              <Button type="button" variant="outline" size="sm" className="h-9" onClick={omitErrors}>
                Marcar errores como Omitir
              </Button>
            )}
            {changed > 0 && Object.keys(choices).length > 0 && (
              <Button type="button" variant="ghost" size="sm" className="h-9" onClick={resetChoices}>
                <RotateCcw /> Volver a las sugeridas
              </Button>
            )}
          </div>

          <p className="text-xs text-muted-foreground">
            Sugerencia: con serie o unidad EQUI → Equipo; el resto → Material; rótulos de pasillo → Omitir. Las filas repetidas (misma descripción, marca, modelo y serie)
            se importan una vez con las cantidades sumadas. Se muestran {visible.length} de {plan.lines.length}.
          </p>

          <div className="max-h-[70vh] overflow-auto rounded-md border">
            <table className="w-full min-w-[1280px] text-sm">
              <thead className={cn(TABLE_HEAD, "sticky top-0 z-10")}>
                <tr>
                  <th className={cn(TH, "w-32")}>Fila</th>
                  <th className={TH}>Ubicación</th>
                  <th className={cn(TH, "min-w-72")}>Descripción</th>
                  <th className={TH}>Und</th>
                  <th className={`${TH} text-right`}>Stock</th>
                  <th className={cn(TH, "w-36")}>Categoría</th>
                  <th className={TH}>Maestro</th>
                  <th className={TH}>Kardex / ficha</th>
                  <th className={cn(TH, "min-w-72")}>Errores y avisos</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((l) => (
                  <LineRow key={l.key} line={l} onCategory={setCategory} disabled={pending} />
                ))}
                {visible.length === 0 && <EmptyRow colSpan={9}>Ninguna fila coincide con el filtro.</EmptyRow>}
              </tbody>
            </table>
          </div>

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
            ) : confirming && warehouse ? (
              <div className="space-y-3">
                <p className="text-sm">
                  En <span className="font-medium">{warehouse.code} · {warehouse.name}</span> se crearán {newMaterials} material(es) y {newEquipment} equipo(s), se registrarán{" "}
                  {s.movements} movimiento(s) de kardex{updates ? ` y se actualizarán ${updates} ficha(s) de equipo` : ""}, todo con un número de importación INV. Se
                  guarda todo o nada; luego las correcciones se hacen con ajustes de inventario.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="brand" onClick={runConfirm} disabled={pending}>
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
                  <FileSpreadsheet /> Importar {s.materials + s.equipment} ítem(s) a {warehouse?.code}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {s.newItems} nuevo(s), {s.movements} movimiento(s){s.omitted ? `, ${s.omitted} omitida(s)` : ""}. Se pedirá confirmación.
                </p>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function Banner({ message, onClose }: { message: NonNullable<Message>; onClose: () => void }) {
  const ok = message.kind === "ok";
  return (
    <div
      role={ok ? "status" : "alert"}
      className={cn(
        "flex items-start gap-2 rounded-md border px-3 py-2 text-sm",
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

const MOVE_LABEL = { SALDO_INICIAL: "Saldo inicial", AJUSTE_POSITIVO: "Ajuste (+)", AJUSTE_NEGATIVO: "Ajuste (−)" } as const;
const COST_LABEL = { ARCHIVO: "costo del archivo", LISTA: "costo de lista", PROMEDIO: "costo promedio", CERO: "sin costo" } as const;

const LineRow = React.memo(function LineRow({ line: l, onCategory, disabled }: { line: PlannedLine; onCategory: (key: string, c: ImportCategory) => void; disabled: boolean }) {
  const omitted = l.category === "OMITIR";
  const hasError = !omitted && l.errors.length > 0;
  const details = [l.brand, l.model, l.serial && `S/N ${l.serial}`].filter(Boolean).join(" · ");
  const converted = l.unit.factor !== 1 && l.unit.raw;

  return (
    <tr className={cn("border-t align-top", hasError ? "bg-destructive/5" : "hover:bg-accent/40", omitted && "text-muted-foreground")}>
      <td className={cn(TD, "whitespace-nowrap text-xs")}>
        {l.refs.map((r) => (
          <div key={r.id}>
            <span className="text-muted-foreground">{r.sheet}</span> · {r.row}
          </div>
        ))}
      </td>
      <td className={cn(TD, "whitespace-nowrap font-mono text-xs")}>{l.location ?? "—"}</td>
      <td className={TD}>
        <p className={cn("font-medium", omitted && "font-normal")}>{l.description ?? <span className="italic">(sin descripción)</span>}</p>
        {details && <p className="text-xs text-muted-foreground">{details}</p>}
        {l.notes && (
          <p className="line-clamp-2 text-xs text-muted-foreground" title={l.notes}>
            Obs.: {l.notes}
          </p>
        )}
      </td>
      <td className={cn(TD, "whitespace-nowrap text-xs")}>
        <span className="text-muted-foreground">{l.unit.raw ?? "—"}</span>
        {!omitted && (
          <>
            {" → "}
            <span className="font-medium">{l.category === "EQUIPO" ? "ficha" : l.unitCode}</span>
            {l.category === "MATERIAL" && l.unitIsNew && (
              <Badge variant="outline" className="ml-1 px-1 py-0 text-[10px]">
                nueva
              </Badge>
            )}
          </>
        )}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-xs tabular-nums">
        {l.quantity == null ? "—" : n(l.quantity)}
        {converted && <div className="text-muted-foreground">({n(l.quantity == null ? 0 : l.quantity / l.unit.factor)} {l.unit.raw})</div>}
        {l.category === "MATERIAL" && l.groupQuantity != null && l.groupQuantity !== l.quantity && <div className="text-muted-foreground">Total: {n(l.groupQuantity)}</div>}
      </td>
      <td className={TD}>
        <select
          value={l.category}
          onChange={(e) => onCategory(l.key, e.target.value as ImportCategory)}
          disabled={disabled}
          aria-label={`Categoría de ${l.description ?? rowLabel(l.refs[0]!)}`}
          className={cn(selectClass, "h-8", hasError && "border-destructive")}
        >
          {IMPORT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {IMPORT_CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
        {l.category !== l.suggested && <p className="mt-0.5 text-[11px] text-muted-foreground">Sugerida: {IMPORT_CATEGORY_LABEL[l.suggested]}</p>}
      </td>
      <td className={cn(TD, "whitespace-nowrap text-xs")}>
        {l.status === "NUEVO" && <Badge variant="success">Nuevo</Badge>}
        {l.status === "EXISTE" && l.match && (
          <span title={l.match.name}>
            <Badge variant="secondary">Existe</Badge> <span className="font-mono">{l.match.code}</span>
          </span>
        )}
        {l.status === "SUMADO" && <span>Se suma a otra fila{l.match ? ` (${l.match.code})` : ""}</span>}
        {l.status === "OMITIR" && <span>Omitida</span>}
      </td>
      <td className={cn(TD, "text-xs")}>
        <PlanCell line={l} />
      </td>
      <td className={cn(TD, "text-xs")}>
        {l.errors.length > 0 && (
          <ul className={cn("space-y-0.5", omitted ? "text-muted-foreground line-through decoration-muted-foreground/50" : "text-destructive")}>
            {l.errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        )}
        {l.warnings.length > 0 && (
          <ul className={cn("space-y-0.5", omitted ? "text-muted-foreground" : "text-amber-700 dark:text-amber-300")}>
            {l.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        )}
      </td>
    </tr>
  );
});

function PlanCell({ line: l }: { line: PlannedLine }) {
  if (l.category === "OMITIR" || l.status === "SUMADO") return <span className="text-muted-foreground">—</span>;
  if (l.category === "EQUIPO") {
    if (l.status === "NUEVO") return <span>Ficha nueva · {l.equipmentUnits ?? 1} und</span>;
    if (l.equipmentUpdate) {
      return (
        <span>
          Actualiza ficha: {l.equipmentUpdate.location ?? "sin ubicación"} · {l.equipmentUpdate.units} und
        </span>
      );
    }
    return <span className="text-muted-foreground">Sin cambios</span>;
  }
  const m = l.movement;
  if (!m) return <span className="text-muted-foreground">Sin movimiento</span>;
  const sign = m.type === "AJUSTE_NEGATIVO" ? "−" : "+";
  return (
    <div className="whitespace-nowrap">
      <span className={cn("font-medium", m.type === "AJUSTE_NEGATIVO" ? "text-destructive" : "text-emerald-700 dark:text-emerald-300")}>
        {MOVE_LABEL[m.type]} {sign}
        {n(m.quantity)} {l.unitCode}
      </span>
      <div className="text-muted-foreground">
        {m.type === "SALDO_INICIAL" ? `a S/ ${fmt.money(m.unitCost)} (${COST_LABEL[m.costSource]})` : `saldo ${n(m.before)} → ${n(m.after)}`}
      </div>
    </div>
  );
}
