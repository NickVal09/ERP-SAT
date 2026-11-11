"use client";

import * as React from "react";
import { CalendarClock, Flame } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SchedulePageData } from "@/server/operations/schedule.queries";

/**
 * Diagrama de Gantt de la OT.
 *   Barra       fechas vigentes (azul; roja si está en la ruta crítica)
 *   Relleno     avance físico aprobado (% del metrado)
 *   Raya gris   línea base vigente (para ver el desplazamiento)
 *   Flechas     dependencias FS / SS
 *   Fondo       días no laborables (gris) y feriados (ámbar) del calendario de la OT
 */

type Task = SchedulePageData["tasks"][number];

const ROW = 30;
const HEAD = 44;
const ZOOMS = [
  { key: "dia", label: "Días", dw: 26 },
  { key: "semana", label: "Semanas", dw: 12 },
  { key: "mes", label: "Meses", dw: 5 },
] as const;
type ZoomKey = (typeof ZOOMS)[number]["key"];

const DAY = 86_400_000;
const toTime = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const addDays = (iso: string, n: number) => new Date(toTime(iso) + n * DAY).toISOString().slice(0, 10);
const diffDays = (a: string, b: string) => Math.round((toTime(b) - toTime(a)) / DAY);
const weekday = (iso: string) => (new Date(toTime(iso)).getUTCDay() + 6) % 7; // 0 = lunes
const MONTH = new Intl.DateTimeFormat("es-PE", { month: "short", year: "numeric", timeZone: "UTC" });
const SHORT = new Intl.DateTimeFormat("es-PE", { day: "2-digit", month: "short", timeZone: "UTC" });
const short = (iso: string | null) => (iso ? SHORT.format(new Date(toTime(iso))) : "—");
const pct = (v: number) => `${Math.round(v * 100)} %`;

export function GanttChart({ tasks, calendar, today }: { tasks: Task[]; calendar: SchedulePageData["calendar"]; today: string }) {
  const [zoom, setZoom] = React.useState<ZoomKey>(tasks.length && spanDays(tasks, today) > 120 ? "semana" : "dia");
  const [tip, setTip] = React.useState<{ task: Task; x: number; y: number } | null>(null);
  const outer = React.useRef<HTMLDivElement>(null);
  const scroller = React.useRef<HTMLDivElement>(null);
  const dw = ZOOMS.find((z) => z.key === zoom)!.dw;

  const dated = tasks.filter((t) => t.start && t.end);
  const all = dated.flatMap((t) => [t.start!, t.end!, t.baselineStart, t.baselineEnd]).filter((x): x is string => !!x);
  all.push(today);
  const from = addDays(all.reduce((a, b) => (b < a ? b : a)), -3);
  const to = addDays(all.reduce((a, b) => (b > a ? b : a)), 6);
  const days = diffDays(from, to) + 1;
  const width = days * dw;
  const height = HEAD + tasks.length * ROW;
  const x = (iso: string) => diffDays(from, iso) * dw;
  const holidays = React.useMemo(() => new Map(calendar.holidays.map((h) => [h.date, h.name])), [calendar.holidays]);
  const rowOf = new Map(tasks.map((t, i) => [t.id, i]));
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const codeOf = (id: string) => byId.get(id)?.code ?? "?";

  const scrollToToday = React.useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, x(today) - (el.clientWidth - LEFT_WIDTH) / 3);
  }, [today, from, dw]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    scrollToToday();
  }, [scrollToToday]);

  const showTip = (task: Task, e: React.PointerEvent | React.FocusEvent) => {
    const box = outer.current?.getBoundingClientRect();
    if (!box) return;
    if ("clientX" in e) setTip({ task, x: e.clientX - box.left, y: e.clientY - box.top });
    else {
      const r = (e.target as Element).getBoundingClientRect();
      setTip({ task, x: r.left - box.left + r.width / 2, y: r.bottom - box.top });
    }
  };

  // Escala de tiempo: meses arriba; días o lunes abajo
  const dayCells: React.ReactNode[] = [];
  const monthLabels: React.ReactNode[] = [];
  let monthStart = 0;
  for (let i = 0; i < days; i++) {
    const iso = addDays(from, i);
    const off = calendar.weekendMask[weekday(iso)] === "1";
    const hol = holidays.get(iso);
    if (hol || off) {
      dayCells.push(
        <rect key={`bg${i}`} x={i * dw} y={HEAD} width={dw} height={height - HEAD} fill={hol ? "var(--viz-holiday)" : "var(--viz-off)"}>
          <title>{hol ? `Feriado: ${hol} (${short(iso)})` : `No laborable (${short(iso)})`}</title>
        </rect>,
      );
    }
    const dom = Number(iso.slice(8, 10));
    if (dw >= 18) {
      dayCells.push(
        <text key={`d${i}`} x={i * dw + dw / 2} y={HEAD - 8} textAnchor="middle" fontSize={10} fill={off || hol ? "var(--viz-base)" : "var(--viz-axis)"}>
          {dom}
        </text>,
      );
    } else if (weekday(iso) === 0) {
      dayCells.push(<line key={`w${i}`} x1={i * dw} x2={i * dw} y1={HEAD - 18} y2={height} stroke="var(--viz-grid)" strokeWidth={1} />);
      if (dw * 7 >= 28)
        dayCells.push(
          <text key={`wl${i}`} x={i * dw + 3} y={HEAD - 8} fontSize={10} fill="var(--viz-axis)">
            {dom}
          </text>,
        );
    }
    const last = i === days - 1 || addDays(iso, 1).slice(8, 10) === "01";
    if (last) {
      const w = (i + 1 - monthStart) * dw;
      monthLabels.push(
        <g key={`m${i}`}>
          <line x1={monthStart * dw} x2={monthStart * dw} y1={0} y2={height} stroke="var(--viz-grid)" strokeWidth={1} />
          {w >= 44 && (
            <text x={monthStart * dw + 6} y={15} fontSize={11} fontWeight={600} fill="var(--viz-axis)">
              {MONTH.format(new Date(toTime(addDays(from, monthStart))))}
            </text>
          )}
        </g>,
      );
      monthStart = i + 1;
    }
  }

  const links: React.ReactNode[] = [];
  tasks.forEach((t, i) => {
    if (!t.start) return;
    for (const p of t.predecessors) {
      const pt = byId.get(p.id);
      const j = rowOf.get(p.id);
      if (!pt?.start || !pt.end || j == null) continue;
      const y1 = HEAD + j * ROW + 13;
      const y2 = HEAD + i * ROW + 13;
      const x2 = x(t.start);
      let d: string;
      if (p.type === "SS") {
        const x1 = x(pt.start);
        d = `M${x1} ${y1} H${Math.min(x1, x2) - 7} V${y2} H${x2 - 1}`;
      } else {
        const x1 = x(pt.end) + dw;
        if (x2 - x1 >= 12) d = `M${x1} ${y1} H${x1 + 5} V${y2} H${x2 - 1}`;
        else {
          const ym = HEAD + i * ROW + (i > j ? 2 : ROW - 2);
          d = `M${x1} ${y1} H${x1 + 5} V${ym} H${x2 - 7} V${y2} H${x2 - 1}`;
        }
      }
      const crit = t.critical && pt.critical;
      links.push(
        <path key={`${p.id}-${t.id}`} d={d} fill="none" stroke={crit ? "var(--viz-crit-done)" : "var(--viz-link)"} strokeWidth={1.2} markerEnd={crit ? "url(#gantt-arrow-crit)" : "url(#gantt-arrow)"} opacity={0.85} />,
      );
    }
  });

  const todayX = x(today) + dw / 2;

  return (
    <div className="viz space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Legend />
        <div className="flex items-center gap-1" role="group" aria-label="Escala de tiempo">
          {ZOOMS.map((z) => (
            <Button key={z.key} size="sm" variant={zoom === z.key ? "default" : "outline"} aria-pressed={zoom === z.key} onClick={() => setZoom(z.key)}>
              {z.label}
            </Button>
          ))}
          <Button size="sm" variant="ghost" onClick={scrollToToday} title="Desplazar hasta hoy">
            <CalendarClock /> Hoy
          </Button>
        </div>
      </div>

      <div ref={outer} className="relative">
        <div ref={scroller} className="overflow-auto rounded-md border bg-card">
          <div className="flex" style={{ width: LEFT_WIDTH + width }}>
            {/* Tabla fija a la izquierda */}
            <div className="sticky left-0 z-10 shrink-0 border-r bg-card text-xs" style={{ width: LEFT_WIDTH }}>
              <div className="grid items-end border-b bg-brand-navy px-2 pb-1.5 font-medium uppercase tracking-wide text-white" style={{ height: HEAD, gridTemplateColumns: GRID }}>
                <span>Partida</span>
                <span>Descripción</span>
                <span className="text-right">Días</span>
                <span className="text-right">Inicio</span>
                <span className="text-right">Fin</span>
                <span className="text-right">Avance</span>
              </div>
              {tasks.map((t, i) => (
                <div
                  key={t.id}
                  className={cn("grid items-center border-b border-border/60 px-2", i % 2 && "bg-muted/40")}
                  style={{ height: ROW, gridTemplateColumns: GRID }}
                  onPointerEnter={(e) => showTip(t, e)}
                  onPointerLeave={() => setTip(null)}
                >
                  <span className="flex items-center gap-1 font-mono">
                    {t.critical && <Flame className="size-3 shrink-0 text-[color:var(--viz-crit-done)]" aria-label="Ruta crítica" />}
                    {t.code}
                  </span>
                  <span className="truncate pr-1" title={t.description}>
                    {t.description}
                  </span>
                  <span className="text-right font-mono tabular-nums">{t.durationDays}</span>
                  <span className="text-right tabular-nums">{short(t.start)}</span>
                  <span className="text-right tabular-nums">{short(t.end)}</span>
                  <span className={cn("text-right font-mono tabular-nums", t.progress >= 1 && "font-semibold text-emerald-700 dark:text-emerald-300")}>{pct(t.progress)}</span>
                </div>
              ))}
            </div>

            {/* Línea de tiempo */}
            <svg width={width} height={height} role="img" aria-label={`Diagrama de Gantt: ${tasks.length} partidas del ${short(from)} al ${short(to)}`} className="block shrink-0 text-xs">
              <defs>
                <marker id="gantt-arrow" viewBox="0 0 6 6" refX={5} refY={3} markerWidth={6} markerHeight={6} orient="auto">
                  <path d="M0 0 L6 3 L0 6 z" fill="var(--viz-link)" />
                </marker>
                <marker id="gantt-arrow-crit" viewBox="0 0 6 6" refX={5} refY={3} markerWidth={6} markerHeight={6} orient="auto">
                  <path d="M0 0 L6 3 L0 6 z" fill="var(--viz-crit-done)" />
                </marker>
              </defs>
              {tasks.map((_, i) => i % 2 === 1 && <rect key={`z${i}`} x={0} y={HEAD + i * ROW} width={width} height={ROW} fill="var(--viz-off)" opacity={0.45} />)}
              {dayCells}
              {monthLabels}
              <line x1={0} x2={width} y1={HEAD} y2={HEAD} stroke="var(--viz-grid)" />
              {tasks.map((t, i) => {
                const y = HEAD + i * ROW;
                const bars: React.ReactNode[] = [];
                if (t.baselineStart && t.baselineEnd) {
                  bars.push(<rect key="b" x={x(t.baselineStart)} y={y + 21} width={(diffDays(t.baselineStart, t.baselineEnd) + 1) * dw} height={4} rx={2} fill="var(--viz-base)" />);
                }
                if (t.start && t.end) {
                  const bx = x(t.start);
                  const bw = (diffDays(t.start, t.end) + 1) * dw;
                  bars.push(
                    <rect key="p" x={bx} y={y + 5} width={bw} height={13} rx={4} fill={t.critical ? "var(--viz-crit)" : "var(--viz-bar)"} />,
                    t.progress > 0 && <rect key="a" x={bx} y={y + 5} width={Math.max(3, bw * t.progress)} height={13} rx={4} fill={t.critical ? "var(--viz-crit-done)" : "var(--viz-bar-done)"} />,
                    bw >= 0 && (
                      <text key="l" x={bx + bw + 4} y={y + 15.5} fontSize={10} fill="var(--viz-axis)">
                        {pct(t.progress)}
                      </text>
                    ),
                  );
                }
                return (
                  <g key={t.id}>
                    {bars}
                    <rect
                      x={0}
                      y={y}
                      width={width}
                      height={ROW}
                      fill="transparent"
                      tabIndex={0}
                      aria-label={`${t.code} ${t.description}: ${short(t.start)} a ${short(t.end)}, avance ${pct(t.progress)}`}
                      onPointerMove={(e) => showTip(t, e)}
                      onPointerLeave={() => setTip(null)}
                      onFocus={(e) => showTip(t, e)}
                      onBlur={() => setTip(null)}
                      className="outline-none focus-visible:stroke-[color:var(--viz-today)]"
                    />
                  </g>
                );
              })}
              <g pointerEvents="none">{links}</g>
              {today >= from && today <= to && (
                <g pointerEvents="none">
                  <line x1={todayX} x2={todayX} y1={22} y2={height} stroke="var(--viz-today)" strokeWidth={1.5} strokeDasharray="4 3" />
                  <rect x={todayX - 15} y={20} width={30} height={13} rx={3} fill="var(--viz-today)" />
                  <text x={todayX} y={30} textAnchor="middle" fontSize={9.5} fontWeight={600} fill="var(--viz-surface)">
                    Hoy
                  </text>
                </g>
              )}
            </svg>
          </div>
        </div>
        {tip && <GanttTooltip tip={tip} codeOf={codeOf} bounds={outer.current?.clientWidth ?? 800} />}
      </div>
    </div>
  );
}

const LEFT_WIDTH = 430;
const GRID = "70px 1fr 38px 58px 58px 50px";

function spanDays(tasks: Task[], today: string) {
  const all = tasks.flatMap((t) => [t.start, t.end, t.baselineStart, t.baselineEnd]).filter((x): x is string => !!x);
  if (!all.length) return 0;
  all.push(today);
  return diffDays(all.reduce((a, b) => (b < a ? b : a)), all.reduce((a, b) => (b > a ? b : a)));
}

function GanttTooltip({ tip, codeOf, bounds }: { tip: { task: Task; x: number; y: number }; codeOf: (id: string) => string; bounds: number }) {
  const t = tip.task;
  const slip = t.end && t.baselineEnd ? diffDays(t.baselineEnd, t.end) : null;
  const W = 280;
  const left = Math.min(Math.max(8, tip.x + 14), bounds - W - 8);
  return (
    <div role="tooltip" className="pointer-events-none absolute z-20 rounded-md border bg-popover p-2.5 text-xs text-popover-foreground shadow-lg" style={{ left, top: tip.y + 16, width: W }}>
      <p className="font-semibold">
        <span className="font-mono">{t.code}</span> {t.description}
      </p>
      <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        <dt className="text-muted-foreground">Programado</dt>
        <dd>
          {short(t.start)} → {short(t.end)} · {t.durationDays} d háb.
        </dd>
        <dt className="text-muted-foreground">Línea base</dt>
        <dd>
          {t.baselineStart ? `${short(t.baselineStart)} → ${short(t.baselineEnd)}` : "—"}
          {slip != null && slip !== 0 && <span className={cn("ml-1 font-medium", slip > 0 ? "text-destructive" : "text-emerald-700 dark:text-emerald-300")}>({slip > 0 ? `+${slip}` : slip} d)</span>}
        </dd>
        <dt className="text-muted-foreground">Metrado</dt>
        <dd className="tabular-nums">
          {t.executedQty.toLocaleString("es-PE", { maximumFractionDigits: 2 })} / {t.qty.toLocaleString("es-PE", { maximumFractionDigits: 2 })} {t.unit} ({pct(t.progress)})
        </dd>
        <dt className="text-muted-foreground">Rendimiento</dt>
        <dd>{t.dailyOutput ? `${t.dailyOutput.toLocaleString("es-PE", { maximumFractionDigits: 2 })} ${t.unit}/día × ${t.crews} cuadrilla(s)` : "Sin APU (duración fija)"}</dd>
        <dt className="text-muted-foreground">Predecesoras</dt>
        <dd>{t.predecessors.length ? t.predecessors.map((p) => `${codeOf(p.id)} ${p.type}${p.lagDays ? (p.lagDays > 0 ? `+${p.lagDays}` : p.lagDays) : ""}`).join(", ") : "—"}</dd>
        <dt className="text-muted-foreground">Holgura</dt>
        <dd>{t.totalFloat == null ? "—" : t.critical ? <span className="font-medium text-destructive">0 d · ruta crítica</span> : `${t.totalFloat} d háb.`}</dd>
      </dl>
    </div>
  );
}

function Legend() {
  const item = (swatch: React.ReactNode, label: string) => (
    <li className="flex items-center gap-1.5">
      {swatch}
      <span>{label}</span>
    </li>
  );
  const box = (fill: string, h = 10) => <svg width={18} height={12} aria-hidden><rect x={0} y={(12 - h) / 2} width={18} height={h} rx={h > 5 ? 3 : 2} fill={fill} /></svg>;
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Leyenda">
      {item(
        <svg width={18} height={12} aria-hidden>
          <rect x={0} y={1} width={18} height={10} rx={3} fill="var(--viz-bar)" />
          <rect x={0} y={1} width={9} height={10} rx={3} fill="var(--viz-bar-done)" />
        </svg>,
        "Programado / avance aprobado",
      )}
      {item(
        <svg width={18} height={12} aria-hidden>
          <rect x={0} y={1} width={18} height={10} rx={3} fill="var(--viz-crit)" />
          <rect x={0} y={1} width={9} height={10} rx={3} fill="var(--viz-crit-done)" />
        </svg>,
        "Ruta crítica",
      )}
      {item(box("var(--viz-base)", 4), "Línea base")}
      {item(box("var(--viz-off)"), "No laborable")}
      {item(box("var(--viz-holiday)"), "Feriado")}
      {item(
        <svg width={18} height={12} aria-hidden>
          <line x1={9} x2={9} y1={0} y2={12} stroke="var(--viz-today)" strokeWidth={1.5} strokeDasharray="3 2" />
        </svg>,
        "Hoy",
      )}
    </ul>
  );
}
