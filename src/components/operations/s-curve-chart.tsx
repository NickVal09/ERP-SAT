"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SchedulePageData } from "@/server/operations/schedule.queries";

/**
 * Curva S de la OT: PV (planificado según la línea base), EV (valor ganado con
 * partes aprobados) y AC (costo real). Cruz de lectura con los tres valores en
 * la fecha, etiquetas directas al final de cada curva y tabla de datos.
 */

type Evm = NonNullable<SchedulePageData["evm"]>;
type Mode = "monto" | "pct";

const SERIES = [
  { key: "pv", label: "PV · Planificado", short: "PV", color: "var(--viz-pv)" },
  { key: "ev", label: "EV · Valor ganado", short: "EV", color: "var(--viz-ev)" },
  { key: "ac", label: "AC · Costo real", short: "AC", color: "var(--viz-ac)" },
] as const;

const DAY = 86_400_000;
const toTime = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const DATE = new Intl.DateTimeFormat("es-PE", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("es-PE", { month: "short", year: "2-digit", timeZone: "UTC" });
const DM = new Intl.DateTimeFormat("es-PE", { day: "2-digit", month: "short", timeZone: "UTC" });
const money = (v: number) => `S/ ${v.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const compact = (v: number) =>
  Math.abs(v) >= 1_000_000 ? `${(v / 1_000_000).toLocaleString("es-PE", { maximumFractionDigits: 1 })} M` : Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString("es-PE", { maximumFractionDigits: 1 })} k` : v.toLocaleString("es-PE", { maximumFractionDigits: 0 });
const pctText = (v: number) => `${(v * 100).toLocaleString("es-PE", { maximumFractionDigits: 1 })} %`;

function niceTicks(max: number, count = 5) {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(v);
  if (ticks.at(-1)! < max) ticks.push(ticks.at(-1)! + step);
  return ticks;
}

export function SCurveChart({ evm, cutoff }: { evm: Evm; cutoff: string }) {
  const [mode, setMode] = React.useState<Mode>("monto");
  const [hover, setHover] = React.useState<number | null>(null);
  const [width, setWidth] = React.useState(760);
  const box = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(320, Math.round(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pts = evm.points;
  const bac = evm.indicators.bac;
  const value = (p: Evm["points"][number], key: "pv" | "ev" | "ac"): number | null =>
    mode === "monto" ? p[key] : key === "pv" ? p.pvPct : key === "ev" ? p.evPct : p.ac == null || bac <= 0 ? null : p.ac / bac;
  const shown = mode === "monto" ? SERIES : SERIES.filter((s) => s.key !== "ac");

  const H = 300;
  const M = { top: 14, right: 64, bottom: 30, left: 62 };
  const iw = width - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const t0 = toTime(pts[0]!.date);
  const t1 = toTime(pts.at(-1)!.date);
  const span = Math.max(DAY, t1 - t0);
  const sx = (iso: string) => M.left + ((toTime(iso) - t0) / span) * iw;
  const maxY = Math.max(...pts.flatMap((p) => shown.map((s) => value(p, s.key) ?? 0)), mode === "pct" ? 1 : bac);
  const yTicks = niceTicks(maxY);
  const yMax = yTicks.at(-1)!;
  const sy = (v: number) => M.top + ih - (v / yMax) * ih;

  const path = (key: "pv" | "ev" | "ac") => {
    let d = "";
    let pen = false;
    for (const p of pts) {
      const v = value(p, key);
      if (v == null) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${sx(p.date).toFixed(1)} ${sy(v).toFixed(1)}`;
      pen = true;
    }
    return d;
  };
  const lastOf = (key: "pv" | "ev" | "ac") => {
    for (let i = pts.length - 1; i >= 0; i--) {
      const v = value(pts[i]!, key);
      if (v != null) return { x: sx(pts[i]!.date), y: sy(v), v };
    }
    return null;
  };

  // Etiquetas directas al final de cada curva, separadas para que no se pisen
  const ends = shown
    .map((s) => ({ s, end: lastOf(s.key) }))
    .filter((e): e is { s: (typeof SERIES)[number]; end: { x: number; y: number; v: number } } => !!e.end)
    .sort((a, b) => a.end.y - b.end.y);
  for (let i = 1; i < ends.length; i++) if (ends[i]!.end.y - ends[i - 1]!.end.y < 13) ends[i]!.end = { ...ends[i]!.end, y: ends[i - 1]!.end.y + 13 };

  // Marcas del eje X: meses (o semanas si el proyecto es corto)
  const xTicks: { x: number; label: string }[] = [];
  const months = span / DAY > 75;
  for (const p of pts) {
    const dt = new Date(toTime(p.date));
    if (months ? dt.getUTCDate() <= (evm.step === "week" ? 7 : 1) && (xTicks.length === 0 || xTicks.at(-1)!.label !== MONTH.format(dt)) : dt.getUTCDay() === 1) {
      xTicks.push({ x: sx(p.date), label: months ? MONTH.format(dt) : DM.format(dt) });
    }
  }
  const minGap = 54;
  const xShown = xTicks.reduce<typeof xTicks>((acc, t) => (acc.length && t.x - acc.at(-1)!.x < minGap ? acc : [...acc, t]), []);

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = t0 + ((e.clientX - r.left) / r.width) * span;
    let best = 0;
    let dist = Infinity;
    pts.forEach((p, i) => {
      const dd = Math.abs(toTime(p.date) - t);
      if (dd < dist) {
        dist = dd;
        best = i;
      }
    });
    setHover(best);
  };
  const hp = hover != null ? pts[hover] : null;
  const cutX = cutoff >= pts[0]!.date && cutoff <= pts.at(-1)!.date ? sx(cutoff) : null;
  const fmtY = (v: number) => (mode === "monto" ? compact(v) : `${Math.round(v * 100)} %`);

  return (
    <div className="viz space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Leyenda">
          {shown.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <svg width={18} height={10} aria-hidden>
                <line x1={0} x2={18} y1={5} y2={5} stroke={s.color} strokeWidth={2.5} strokeDasharray={s.key === "pv" ? "5 3" : undefined} />
              </svg>
              {s.label}
            </li>
          ))}
          <li className="flex items-center gap-1.5">
            <svg width={18} height={10} aria-hidden>
              <line x1={9} x2={9} y1={0} y2={10} stroke="var(--viz-today)" strokeWidth={1.5} strokeDasharray="3 2" />
            </svg>
            Fecha de corte
          </li>
        </ul>
        <div className="flex items-center gap-1" role="group" aria-label="Unidad del eje">
          <Button size="sm" variant={mode === "monto" ? "default" : "outline"} aria-pressed={mode === "monto"} onClick={() => setMode("monto")}>
            Montos (S/)
          </Button>
          <Button size="sm" variant={mode === "pct" ? "default" : "outline"} aria-pressed={mode === "pct"} onClick={() => setMode("pct")}>
            % de avance
          </Button>
        </div>
      </div>

      <div ref={box} className="relative rounded-md border bg-card">
        <svg width={width} height={H} role="img" aria-label={`Curva S: PV, EV${mode === "monto" ? " y AC" : ""} del ${DATE.format(new Date(t0))} al ${DATE.format(new Date(t1))}`} className="block">
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={M.left} x2={M.left + iw} y1={sy(v)} y2={sy(v)} stroke="var(--viz-grid)" strokeWidth={1} />
              <text x={M.left - 8} y={sy(v) + 3.5} textAnchor="end" fontSize={10.5} fill="var(--viz-axis)" className="tabular-nums">
                {fmtY(v)}
              </text>
            </g>
          ))}
          {mode === "monto" && bac > 0 && (
            <g>
              <line x1={M.left} x2={M.left + iw} y1={sy(bac)} y2={sy(bac)} stroke="var(--viz-axis)" strokeWidth={1} strokeDasharray="2 3" />
              <text x={M.left + 4} y={sy(bac) - 4} fontSize={10} fill="var(--viz-axis)">
                BAC {compact(bac)}
              </text>
            </g>
          )}
          {xShown.map((t) => (
            <g key={t.x}>
              <line x1={t.x} x2={t.x} y1={M.top + ih} y2={M.top + ih + 4} stroke="var(--viz-axis)" />
              <text x={t.x} y={H - 10} textAnchor="middle" fontSize={10.5} fill="var(--viz-axis)">
                {t.label}
              </text>
            </g>
          ))}
          <line x1={M.left} x2={M.left + iw} y1={M.top + ih} y2={M.top + ih} stroke="var(--viz-axis)" strokeWidth={1} />
          {cutX != null && (
            <g>
              <line x1={cutX} x2={cutX} y1={M.top} y2={M.top + ih} stroke="var(--viz-today)" strokeWidth={1.2} strokeDasharray="4 3" />
              <text x={cutX + 4} y={M.top + 9} fontSize={10} fill="var(--viz-axis)">
                Corte {DM.format(new Date(toTime(cutoff)))}
              </text>
            </g>
          )}
          {shown.map((s) => (
            <path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.key === "pv" ? "6 4" : undefined} />
          ))}
          {ends.map(({ s, end }) => (
            <g key={s.key}>
              <circle cx={lastOf(s.key)!.x} cy={lastOf(s.key)!.y} r={3.5} fill={s.color} stroke="var(--viz-surface)" strokeWidth={2} />
              <text x={Math.min(lastOf(s.key)!.x + 7, width - M.right + 6)} y={end.y + 3.5} fontSize={10.5} fontWeight={600} fill="currentColor" className="text-foreground">
                {s.short} {fmtY(end.v)}
              </text>
            </g>
          ))}
          {hp && (
            <g pointerEvents="none">
              <line x1={sx(hp.date)} x2={sx(hp.date)} y1={M.top} y2={M.top + ih} stroke="var(--viz-axis)" strokeWidth={1} />
              {shown.map((s) => {
                const v = value(hp, s.key);
                return v == null ? null : <circle key={s.key} cx={sx(hp.date)} cy={sy(v)} r={4.5} fill={s.color} stroke="var(--viz-surface)" strokeWidth={2} />;
              })}
            </g>
          )}
          <rect x={M.left} y={M.top} width={iw} height={ih} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
        </svg>
        {hp && <Readout point={hp} x={sx(hp.date)} width={width} mode={mode} bac={bac} />}
      </div>

      <details className="rounded-md border bg-card text-sm">
        <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-muted-foreground">Ver datos de la curva ({evm.step === "week" ? "semanal" : "diaria"})</summary>
        <div className="max-h-72 overflow-auto border-t">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-muted text-left">
              <tr>
                <th className="px-3 py-1.5">Fecha</th>
                <th className="px-3 py-1.5 text-right">PV</th>
                <th className="px-3 py-1.5 text-right">EV</th>
                <th className="px-3 py-1.5 text-right">AC</th>
                <th className="px-3 py-1.5 text-right">% plan.</th>
                <th className="px-3 py-1.5 text-right">% real</th>
              </tr>
            </thead>
            <tbody>
              {pts.map((p) => (
                <tr key={p.date} className={cn("border-t", p.date === cutoff && "bg-accent")}>
                  <td className="px-3 py-1">{DATE.format(new Date(toTime(p.date)))}</td>
                  <td className="px-3 py-1 text-right font-mono tabular-nums">{money(p.pv)}</td>
                  <td className="px-3 py-1 text-right font-mono tabular-nums">{p.ev == null ? "—" : money(p.ev)}</td>
                  <td className="px-3 py-1 text-right font-mono tabular-nums">{p.ac == null ? "—" : money(p.ac)}</td>
                  <td className="px-3 py-1 text-right font-mono tabular-nums">{pctText(p.pvPct)}</td>
                  <td className="px-3 py-1 text-right font-mono tabular-nums">{p.evPct == null ? "—" : pctText(p.evPct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function Readout({ point, x, width, mode, bac }: { point: Evm["points"][number]; x: number; width: number; mode: Mode; bac: number }) {
  const W = 220;
  const left = x + 14 + W > width ? x - 14 - W : x + 14;
  const rows: [string, string, string][] = [["PV · Planificado", money(point.pv), pctText(point.pvPct)]];
  if (point.ev != null) rows.push(["EV · Valor ganado", money(point.ev), point.evPct == null ? "" : pctText(point.evPct)]);
  if (point.ac != null && mode === "monto") rows.push(["AC · Costo real", money(point.ac), bac > 0 ? pctText(point.ac / bac) : ""]);
  const sv = point.ev != null ? point.ev - point.pv : null;
  const cv = point.ev != null && point.ac != null ? point.ev - point.ac : null;
  return (
    <div role="status" className="pointer-events-none absolute top-3 z-10 rounded-md border bg-popover p-2.5 text-xs text-popover-foreground shadow-lg" style={{ left, width: W }}>
      <p className="mb-1 font-semibold">{DATE.format(new Date(toTime(point.date)))}</p>
      <table className="w-full">
        <tbody>
          {rows.map(([k, v, p], i) => (
            <tr key={k}>
              <td className="py-0.5 pr-2">
                <span className="mr-1.5 inline-block size-2 rounded-full align-middle" style={{ background: SERIES[i]!.color }} />
                {k}
              </td>
              <td className="py-0.5 text-right font-mono tabular-nums">{v}</td>
              <td className="py-0.5 pl-1 text-right text-muted-foreground tabular-nums">{p}</td>
            </tr>
          ))}
          {sv != null && (
            <tr className="border-t">
              <td className="pt-1">SV = EV − PV</td>
              <td colSpan={2} className={cn("pt-1 text-right font-mono tabular-nums", sv < 0 ? "text-destructive" : "text-emerald-700 dark:text-emerald-300")}>
                {money(sv)}
              </td>
            </tr>
          )}
          {cv != null && (
            <tr>
              <td>CV = EV − AC</td>
              <td colSpan={2} className={cn("text-right font-mono tabular-nums", cv < 0 ? "text-destructive" : "text-emerald-700 dark:text-emerald-300")}>
                {money(cv)}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
