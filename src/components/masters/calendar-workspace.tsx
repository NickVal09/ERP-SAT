"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AlertTriangle, CalendarPlus, CheckCircle2, ChevronLeft, ChevronRight, Download, Lock, Pencil, Plus, Save, Star, Trash2, X } from "lucide-react";
import {
  deleteCalendarAction,
  deleteHolidayAction,
  loadNationalHolidaysAction,
  saveCalendarAction,
  saveHolidayAction,
} from "@/app/(erp)/maestros/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { networkDays } from "@/lib/engine/calendar";
import { STATUS_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { CalendarPageData } from "@/server/masters/calendar.queries";

// --- Fechas (siempre en UTC: son fechas de calendario, sin hora) ----------------------

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Setiembre", "Octubre", "Noviembre", "Diciembre"];
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const isoOf = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const weekdayIdx = (iso: string) => (utc(iso).getUTCDay() + 6) % 7;
const longDay = new Intl.DateTimeFormat("es-PE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const shortDay = new Intl.DateTimeFormat("es-PE", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const rangeDay = new Intl.DateTimeFormat("es-PE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const todayIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());

/** "Lun–Sáb", "Lun–Vie", "Lun, Mié, Vie"… */
function workingDaysLabel(mask: string) {
  const idx = [...mask].flatMap((c, i) => (c === "0" ? [i] : []));
  if (idx.length === 7) return "todos los días";
  const contiguous = idx.every((v, i) => i === 0 || v === idx[i - 1]! + 1);
  return contiguous && idx.length > 2 ? `${WEEKDAYS[idx[0]!]}–${WEEKDAYS[idx[idx.length - 1]!]}` : idx.map((i) => WEEKDAYS[i]).join(", ");
}

type Data = CalendarPageData;
type Holiday = Data["holidays"][number];
type Flash = { kind: "ok" | "error"; text: string } | null;
type Result = { ok: true; message: string; id?: string } | { ok: false; error: string };

// --- Vista anual ------------------------------------------------------------------------

function YearGrid({
  year,
  mask,
  holidays,
  onPick,
  selectedDate,
}: {
  year: number;
  mask: string;
  holidays: Map<string, Holiday>;
  onPick: ((iso: string) => void) | null;
  selectedDate: string;
}) {
  const today = todayIso();
  const dates = [...holidays.keys()];
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {MONTHS.map((monthName, m) => {
        const days = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
        const offset = weekdayIdx(isoOf(year, m, 1));
        const working = networkDays(isoOf(year, m, 1), isoOf(year, m, days), mask, dates);
        return (
          <section key={m} className="rounded-lg border p-2.5" aria-label={`${monthName} ${year}`}>
            <div className="mb-1.5 flex items-baseline justify-between">
              <h3 className="text-sm font-medium">{monthName}</h3>
              <span className="text-xs text-muted-foreground">{working} días hábiles</span>
            </div>
            <div className="grid grid-cols-7 gap-0.5 text-center text-[11px]">
              {WEEKDAYS.map((w, i) => (
                <span key={w} className={cn("pb-0.5 text-muted-foreground", mask[i] === "1" && "opacity-60")} aria-hidden>
                  {w[0]}
                </span>
              ))}
              {Array.from({ length: offset }, (_, i) => (
                <span key={`e${i}`} aria-hidden />
              ))}
              {Array.from({ length: days }, (_, i) => {
                const iso = isoOf(year, m, i + 1);
                const holiday = holidays.get(iso);
                const off = mask[weekdayIdx(iso)] === "1";
                const label = `${longDay.format(utc(iso))}${holiday ? `, ${holiday.name}` : off ? ", no laborable" : ""}`;
                const cls = cn(
                  "flex h-7 items-center justify-center rounded tabular-nums",
                  holiday
                    ? off
                      ? "bg-amber-500/10 text-amber-700/70 dark:text-amber-300/70"
                      : "bg-amber-500/25 font-semibold text-amber-800 ring-1 ring-inset ring-amber-500/50 dark:text-amber-200"
                    : off
                      ? "bg-muted text-muted-foreground"
                      : "",
                  iso === today && "outline outline-2 outline-primary",
                  iso === selectedDate && "ring-2 ring-inset ring-primary",
                );
                return onPick ? (
                  <button key={iso} type="button" title={label} aria-label={label} onClick={() => onPick(iso)} className={cn(cls, "hover:bg-accent")}>
                    {i + 1}
                  </button>
                ) : (
                  <span key={iso} title={label} className={cls}>
                    {i + 1}
                  </span>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

// --- Espacio de trabajo -------------------------------------------------------------------

export function CalendarWorkspace({ data, currentYear }: { data: Data; currentYear: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const [flash, setFlash] = React.useState<Flash>(null);
  const [pending, startTransition] = React.useTransition();
  const selected = data.calendars.find((c) => c.id === data.selectedId) ?? null;
  const canEdit = data.canEdit;

  const go = React.useCallback(
    (patch: { cal?: string | null; anio?: number }) => {
      const p = new URLSearchParams();
      const cal = patch.cal === undefined ? data.selectedId : patch.cal;
      if (cal) p.set("cal", cal);
      p.set("anio", String(patch.anio ?? data.year));
      router.push(`${pathname}?${p.toString()}`, { scroll: false });
    },
    [data.selectedId, data.year, pathname, router],
  );

  function run(action: () => Promise<Result>, onOk?: (r: Extract<Result, { ok: true }>) => void) {
    setFlash(null);
    startTransition(async () => {
      const res = await action();
      if (!res.ok) return setFlash({ kind: "error", text: res.error });
      setFlash({ kind: "ok", text: res.message });
      onOk?.(res);
      router.refresh();
    });
  }

  const yearChoices = [...new Set([...data.years, currentYear - 1, currentYear, currentYear + 1, data.year])].sort((a, b) => a - b);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Calendario laboral</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Feriados y días no laborables con los que se cuentan los días hábiles del plazo de cada cotización (gastos generales por día, cronograma). Una
            cotización enviada a aprobación conserva el calendario con el que se envió.
          </p>
        </div>
      </div>

      {flash && (
        <div
          role={flash.kind === "error" ? "alert" : "status"}
          className={cn(
            "flex items-start gap-2 rounded-md border px-3 py-2 text-sm",
            flash.kind === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
              : "border-destructive/40 bg-destructive/10 text-destructive",
          )}
        >
          {flash.kind === "ok" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />}
          <span className="flex-1">{flash.text}</span>
          <button type="button" onClick={() => setFlash(null)} aria-label="Cerrar aviso" className="opacity-70 hover:opacity-100">
            <X className="size-4" />
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {data.calendars.length > 0 && (
          <select
            aria-label="Calendario"
            value={data.selectedId ?? ""}
            onChange={(e) => go({ cal: e.target.value })}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          >
            {data.calendars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.isDefault ? " (predeterminado)" : ""}
              </option>
            ))}
          </select>
        )}
        {canEdit && <NewCalendar pending={pending} mask={selected?.weekendMask ?? "0000001"} run={run} onCreated={(id) => go({ cal: id })} />}
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Año">
          <Button type="button" variant="ghost" size="icon" onClick={() => go({ anio: data.year - 1 })} aria-label="Año anterior">
            <ChevronLeft aria-hidden />
          </Button>
          {yearChoices.map((y) => (
            <Button
              key={y}
              type="button"
              size="sm"
              variant={y === data.year ? "default" : "outline"}
              aria-current={y === data.year ? "true" : undefined}
              onClick={() => go({ anio: y })}
            >
              {y}
            </Button>
          ))}
          <Button type="button" variant="ghost" size="icon" onClick={() => go({ anio: data.year + 1 })} aria-label="Año siguiente">
            <ChevronRight aria-hidden />
          </Button>
        </div>
      </div>

      {!selected ? (
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
          No hay calendarios. {canEdit ? "Cree uno con «Nuevo calendario»." : "Pida a un administrador que cree uno."}
        </p>
      ) : (
        <CalendarBody key={`${selected.id}-${data.year}`} data={data} calendar={selected} pending={pending} run={run} />
      )}
    </div>
  );
}

function NewCalendar({
  pending,
  mask,
  run,
  onCreated,
}: {
  pending: boolean;
  mask: string;
  run: (a: () => Promise<Result>, onOk?: (r: Extract<Result, { ok: true }>) => void) => void;
  onCreated: (id: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Plus aria-hidden /> Nuevo calendario
      </Button>
    );
  }
  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => saveCalendarAction({ id: null, name, weekendMask: mask, isDefault: false }),
          (r) => {
            setOpen(false);
            setName("");
            if (r.id) onCreated(r.id);
          },
        );
      }}
    >
      <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre (p. ej. Obra Lun–Vie)" aria-label="Nombre del calendario nuevo" className="h-8 w-56" autoFocus />
      <Button type="submit" size="sm" disabled={pending || name.trim().length < 2}>
        Crear
      </Button>
      <Button type="button" variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Cancelar">
        <X aria-hidden />
      </Button>
    </form>
  );
}

const blankForm = (date = "") => ({ id: null as string | null, date, name: "", isNational: false });

function CalendarBody({
  data,
  calendar,
  pending,
  run,
}: {
  data: Data;
  calendar: Data["calendars"][number];
  pending: boolean;
  run: (a: () => Promise<Result>, onOk?: (r: Extract<Result, { ok: true }>) => void) => void;
}) {
  const canEdit = data.canEdit;
  const holidays = React.useMemo(() => new Map(data.holidays.map((h) => [h.date, h] as const)), [data.holidays]);
  const [form, setForm] = React.useState(blankForm());
  const nameRef = React.useRef<HTMLInputElement>(null);

  const mask = calendar.weekendMask;
  const dates = data.holidays.map((h) => h.date);
  const yearWorking = networkDays(`${data.year}-01-01`, `${data.year}-12-31`, mask, dates);
  const onWorkingDay = data.holidays.filter((h) => mask[weekdayIdx(h.date)] === "0").length;

  const pick = (iso: string) => {
    const h = holidays.get(iso);
    setForm(h ? { id: h.id, date: h.date, name: h.name, isNational: h.isNational } : blankForm(iso));
    requestAnimationFrame(() => nameRef.current?.focus());
  };

  const saveHoliday = () =>
    run(
      () => saveHolidayAction({ ...form, calendarId: calendar.id }),
      () => setForm(blankForm()),
    );

  return (
    <>
      <p className="text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{calendar.name}</span> · laborables {workingDaysLabel(mask)} · {data.holidays.length}{" "}
        {data.holidays.length === 1 ? "feriado" : "feriados"} en {data.year}
        {data.holidays.length > 0 && ` (${onWorkingDay} en día laborable)`} ·{" "}
        <span className="font-medium text-foreground">{yearWorking} días hábiles</span> en el año
      </p>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="space-y-2">
          <YearGrid year={data.year} mask={mask} holidays={holidays} onPick={canEdit ? pick : null} selectedDate={form.date} />
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-3 rounded bg-amber-500/25 ring-1 ring-inset ring-amber-500/50" aria-hidden /> Feriado en día laborable
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-3 rounded bg-muted" aria-hidden /> No laborable
            </span>
            {canEdit && <span>Toque un día para agregar o editar su feriado.</span>}
          </p>
        </div>

        <aside className="space-y-4">
          <section className="space-y-3 rounded-lg border p-4" aria-labelledby="holidays-title">
            <div className="flex items-center justify-between gap-2">
              <h2 id="holidays-title" className="text-sm font-semibold">
                Feriados {data.year}
              </h2>
              {canEdit &&
                (data.nationalMissing > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => run(() => loadNationalHolidaysAction({ calendarId: calendar.id, year: data.year }))}
                    title="Agrega los feriados nacionales que falten; no modifica los que ya existen."
                  >
                    <Download aria-hidden />
                    {data.nationalMissing === data.nationalTotal ? `Cargar nacionales ${data.year}` : `Cargar ${data.nationalMissing} nacionales faltantes`}
                  </Button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="size-3.5" aria-hidden /> Nacionales completos
                  </span>
                ))}
            </div>

            {canEdit && (
              <form
                className="space-y-2 rounded-md bg-muted/40 p-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  saveHoliday();
                }}
                aria-label={form.id ? "Editar feriado" : "Agregar feriado"}
              >
                <div className="flex gap-2">
                  <Input
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                    aria-label="Fecha"
                    className="h-8 w-[9.5rem]"
                    required
                  />
                  <Input
                    ref={nameRef}
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Nombre del feriado"
                    aria-label="Nombre del feriado"
                    maxLength={120}
                    className="h-8"
                    required
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={form.isNational}
                      onChange={(e) => setForm((f) => ({ ...f, isNational: e.target.checked }))}
                      className="size-3.5 accent-primary"
                    />
                    Feriado nacional
                  </label>
                  <div className="flex gap-1.5">
                    {(form.id || form.date || form.name) && (
                      <Button type="button" size="sm" variant="ghost" onClick={() => setForm(blankForm())} disabled={pending}>
                        Cancelar
                      </Button>
                    )}
                    <Button type="submit" size="sm" disabled={pending || !form.date || form.name.trim().length < 2}>
                      {form.id ? <Save aria-hidden /> : <CalendarPlus aria-hidden />}
                      {form.id ? "Guardar" : "Agregar"}
                    </Button>
                  </div>
                </div>
              </form>
            )}

            {data.holidays.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin feriados en {data.year}.</p>
            ) : (
              <ul className="divide-y text-sm">
                {data.holidays.map((h) => {
                  const off = mask[weekdayIdx(h.date)] === "1";
                  return (
                    <li key={h.id} className={cn("flex items-center gap-2 py-1.5", form.id === h.id && "bg-accent/60")}>
                      <span className="w-[6.5rem] shrink-0 tabular-nums text-muted-foreground">{shortDay.format(utc(h.date))}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate" title={h.name}>
                          {h.name}
                        </span>
                        {off && <span className="block text-xs text-muted-foreground">cae en día no laborable</span>}
                      </span>
                      <Badge variant={h.isNational ? "secondary" : "outline"}>{h.isNational ? "Nacional" : "Local"}</Badge>
                      {canEdit && (
                        <span className="flex shrink-0">
                          <Button type="button" variant="ghost" size="icon" className="size-7" onClick={() => pick(h.date)} aria-label={`Editar ${h.name}`}>
                            <Pencil aria-hidden />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-7"
                            disabled={pending}
                            onClick={() =>
                              run(
                                () => deleteHolidayAction(h.id),
                                () => form.id === h.id && setForm(blankForm()),
                              )
                            }
                            aria-label={`Eliminar ${h.name}`}
                          >
                            <Trash2 aria-hidden />
                          </Button>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">
              Los nacionales siguen la normativa vigente; verifíquelos en El Peruano. Los días no laborables del sector público no son feriados: agréguelos solo si la
              obra los respetará.
            </p>
          </section>

          <CalendarSettings key={`${calendar.id}-${calendar.name}-${calendar.weekendMask}-${calendar.isDefault}`} calendar={calendar} canEdit={canEdit} pending={pending} run={run} />

          <QuotesCard quotes={data.quotes} />
        </aside>
      </div>
    </>
  );
}

function CalendarSettings({
  calendar,
  canEdit,
  pending,
  run,
}: {
  calendar: Data["calendars"][number];
  canEdit: boolean;
  pending: boolean;
  run: (a: () => Promise<Result>, onOk?: (r: Extract<Result, { ok: true }>) => void) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [name, setName] = React.useState(calendar.name);
  const [mask, setMask] = React.useState(calendar.weekendMask);
  const [isDefault, setIsDefault] = React.useState(calendar.isDefault);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const dirty = name !== calendar.name || mask !== calendar.weekendMask || isDefault !== calendar.isDefault;
  const toggle = (i: number) => setMask((m) => [...m].map((c, j) => (j === i ? (c === "1" ? "0" : "1") : c)).join(""));

  return (
    <section className="space-y-3 rounded-lg border p-4" aria-labelledby="calendar-settings">
      <h2 id="calendar-settings" className="flex items-center gap-2 text-sm font-semibold">
        Calendario
        {calendar.isDefault && (
          <Badge variant="secondary">
            <Star className="size-3" aria-hidden /> Predeterminado
          </Badge>
        )}
      </h2>
      <div className="space-y-1">
        <label htmlFor="cal-name" className="block text-xs font-medium text-muted-foreground">
          Nombre
        </label>
        <Input id="cal-name" value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} maxLength={80} />
      </div>
      <div className="space-y-1">
        <span id="cal-days" className="block text-xs font-medium text-muted-foreground">
          Días laborables
        </span>
        <div role="group" aria-labelledby="cal-days" className="flex gap-1">
          {WEEKDAYS.map((w, i) => {
            const working = mask[i] === "0";
            return (
              <button
                key={w}
                type="button"
                aria-pressed={working}
                disabled={!canEdit}
                onClick={() => toggle(i)}
                className={cn(
                  "h-8 flex-1 rounded-md border text-xs font-medium disabled:cursor-not-allowed",
                  working ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent",
                )}
              >
                {w}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">Laborables: {mask === "1111111" ? "ninguno (marque al menos uno)" : workingDaysLabel(mask)}.</p>
      </div>
      {canEdit && (
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={isDefault}
            disabled={calendar.isDefault}
            onChange={(e) => setIsDefault(e.target.checked)}
            className="size-3.5 accent-primary"
          />
          Predeterminado para cotizaciones nuevas
        </label>
      )}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={pending || !dirty || mask === "1111111" || name.trim().length < 2}
            onClick={() => run(() => saveCalendarAction({ id: calendar.id, name, weekendMask: mask, isDefault }))}
          >
            <Save aria-hidden /> Guardar
          </Button>
          {dirty && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                setName(calendar.name);
                setMask(calendar.weekendMask);
                setIsDefault(calendar.isDefault);
              }}
            >
              Descartar
            </Button>
          )}
          {!calendar.isDefault && calendar.quotes === 0 && (
            <span className="ml-auto flex items-center gap-1">
              {confirmDelete ? (
                <>
                  <span className="text-xs text-muted-foreground">¿Eliminar con sus feriados?</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={pending}
                    onClick={() => run(() => deleteCalendarAction(calendar.id), () => router.push(pathname))}
                  >
                    Sí, eliminar
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                    No
                  </Button>
                </>
              ) : (
                <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(true)}>
                  <Trash2 aria-hidden /> Eliminar
                </Button>
              )}
            </span>
          )}
        </div>
      )}
    </section>
  );
}

function QuotesCard({ quotes }: { quotes: Data["quotes"] }) {
  return (
    <section className="space-y-2 rounded-lg border p-4" aria-labelledby="cal-quotes">
      <h2 id="cal-quotes" className="text-sm font-semibold">
        Cotizaciones con este calendario
      </h2>
      {quotes.length === 0 ? (
        <p className="text-sm text-muted-foreground">Ninguna.</p>
      ) : (
        <ul className="space-y-1.5 text-sm">
          {quotes.map((q) => (
            <li key={q.id} className="flex items-start justify-between gap-2">
              <span className="min-w-0">
                <Link href={`/cotizaciones/${q.id}/presupuesto`} className="font-mono underline-offset-2 hover:underline">
                  {q.code} Rev {q.revision}
                </Link>
                <span className="block text-xs text-muted-foreground">
                  {q.startDate && q.endDate ? `${rangeDay.format(utc(q.startDate))} – ${rangeDay.format(utc(q.endDate))}` : "sin plazo"}
                  {" · "}
                  {q.frozen ? (
                    <span className="inline-flex items-center gap-0.5">
                      <Lock className="size-3" aria-hidden /> calendario congelado
                    </span>
                  ) : (
                    "sigue este calendario"
                  )}
                </span>
              </span>
              <Badge variant={q.isLocked ? "secondary" : "outline"}>{STATUS_LABEL[q.status]}</Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
