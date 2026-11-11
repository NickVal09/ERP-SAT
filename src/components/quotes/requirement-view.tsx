import Link from "next/link";
import { AlertTriangle, Download, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { QuoteTabs } from "@/components/quotes/quote-tabs";
import { StockBadge } from "@/components/inventory/stock-badge";
import { Hint } from "@/components/ui/tooltip";
import { STATUS_LABEL } from "@/lib/labels";
import { QUOTE_STATUS_HELP } from "@/lib/ui/help-texts";
import { cn } from "@/lib/utils";
import type { QuoteRequirementData } from "@/server/quotes/requirement.queries";

/**
 * Requerimiento consolidado de recursos: réplica de la hoja «Requerimiento» de
 * APU.xlsx. Las cantidades salen del mismo motor que el presupuesto (partidas ×
 * APU + personal y logística de Gastos Generales) y el stock, del almacén.
 */

const f2 = new Intl.NumberFormat("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const f1 = new Intl.NumberFormat("es-PE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n2 = (n: number) => f2.format(n);
const n1 = (n: number) => f1.format(n);

const th = "px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide";
const td = "px-2 py-1 align-top";
const num = "px-2 py-1 text-right font-mono tabular-nums align-top";

function Section({ n, title, tone = "teal", note, children }: { n: number; title: string; tone?: "teal" | "brown"; note?: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-md border" aria-labelledby={`req-${n}`}>
      <h2 id={`req-${n}`} className={cn("px-3 py-1.5 text-sm font-semibold text-white", tone === "teal" ? "bg-sat-teal" : "bg-sat-brown")}>
        {n}. {title}
        {note && <span className="ml-2 text-xs font-normal opacity-90">{note}</span>}
      </h2>
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}

function Head({ cols }: { cols: [string, string?][] }) {
  return (
    <thead className="bg-sat-light text-sat-ink dark:bg-sat-teal/20 dark:text-foreground">
      <tr>
        {cols.map(([label, cls], i) => (
          <th key={i} className={cn(th, cls)}>
            {label}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function Empty({ cols, text }: { cols: number; text: string }) {
  return (
    <tr>
      <td colSpan={cols} className="px-3 py-3 text-sm text-muted-foreground">
        {text}
      </td>
    </tr>
  );
}

function Codes({ codes }: { codes: string[] }) {
  if (!codes.length) return null;
  return <span className="block text-[11px] text-muted-foreground">Partidas {codes.join(", ")}</span>;
}

export function RequirementView({ data }: { data: QuoteRequirementData }) {
  const { quote, personnel, materials, equipment, subcontracts, overhead, totals } = data;
  const today = new Date().toLocaleDateString("es-PE", { timeZone: "America/Lima" });
  const required = quote.startDate ? new Date(`${quote.startDate}T12:00:00`).toLocaleDateString("es-PE") : "—";
  const header: [string, React.ReactNode][] = [
    ["Cliente", quote.clientName || "—"],
    ["Proyecto / Obra", quote.title],
    ["Lugar de entrega", quote.location || "(indicar)"],
    ["Plazo de obra", `${data.executionDays} días`],
    ["Jornada", `${data.dailyHours} h/día`],
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-4 pb-6">
      <header className="space-y-3 border-b pb-4">
        <QuoteTabs quoteId={quote.id} active="requerimiento" />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold text-sat-teal">Requerimiento de recursos</h1>
              <Hint help={QUOTE_STATUS_HELP[quote.status]} side="bottom">
                <Badge variant="outline">{STATUS_LABEL[quote.status as keyof typeof STATUS_LABEL] ?? quote.status}</Badge>
              </Hint>
            </div>
            <p className="text-sm text-muted-foreground">
              <span className="font-mono">
                {quote.code} Rev {quote.revision}
              </span>{" "}
              · Para: Almacén / Logística
            </p>
          </div>
          <Link
            href={`/api/export/xlsx/${quote.id}`}
            prefetch={false}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-sm hover:bg-accent"
            title="Libro Excel con las 10 hojas (incluye este requerimiento con fórmulas)"
          >
            <Download className="size-4" aria-hidden /> Excel
          </Link>
        </div>
      </header>

      <div className="grid gap-4 md:grid-cols-[1fr_auto]">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {header.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        <dl className="grid grid-cols-[auto_auto] overflow-hidden rounded-md border text-sm">
          {[
            ["N° requerimiento", data.number],
            ["Fecha", today],
            ["Fecha requerida", required],
            ["Cotización", `${quote.code} Rev ${quote.revision}`],
          ].map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="bg-sat-teal px-3 py-1 text-[11px] font-semibold uppercase text-white">{k}</dt>
              <dd className="bg-sat-light px-3 py-1 font-mono font-semibold text-sat-ink dark:bg-sat-teal/20 dark:text-foreground">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        Cantidades automáticas: partidas de la cotización × APU, más la supervisión y la logística de Gastos Generales (cantidad × plazo).
        {quote.calcMethod === "S10" && " Esta revisión usa el cálculo S10."}
      </p>

      <Section n={1} title="Personal">
        <table className="w-full min-w-[720px] text-sm">
          <Head
            cols={[
              ["N°", "w-10"],
              ["Código", "w-24"],
              ["Cargo"],
              ["Und.", "w-14"],
              ["Horas-hombre", "w-32 text-right"],
              ["Días-hombre", "w-28 text-right"],
              ["Personas (aprox.)", "w-32 text-right"],
            ]}
          />
          <tbody className="divide-y">
            {personnel.length === 0 ? (
              <Empty cols={7} text="Sin mano de obra en los APU ni personal enlazado en Gastos Generales." />
            ) : (
              personnel.map((p, i) => (
                <tr key={p.resourceId}>
                  <td className={td}>{i + 1}</td>
                  <td className={cn(td, "font-mono")}>{p.code}</td>
                  <td className={td}>
                    {p.name}
                    {p.overheadHours > 0 && (
                      <span className="block text-[11px] text-muted-foreground">
                        APU {n2(p.apuHours)} hh + Gastos Generales {n2(p.overheadHours)} hh
                      </span>
                    )}
                  </td>
                  <td className={td}>{p.unit}</td>
                  <td className={num}>{n2(p.hours)}</td>
                  <td className={num}>{n1(p.manDays)}</td>
                  <td className={num}>{p.headcount}</td>
                </tr>
              ))
            )}
          </tbody>
          {personnel.length > 0 && (
            <tfoot className="border-t bg-muted/40 font-semibold">
              <tr>
                <td colSpan={4} className="px-2 py-1 text-right text-xs uppercase">
                  Total
                </td>
                <td className={num}>{n2(totals.hours)}</td>
                <td className={num}>{n1(totals.manDays)}</td>
                <td className={num}>{totals.headcount}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </Section>

      <Section n={2} title="Materiales">
        <table className="w-full min-w-[960px] text-sm">
          <Head
            cols={[
              ["N°", "w-10"],
              ["Código", "w-24"],
              ["Descripción"],
              ["Und.", "w-14"],
              ["Cant. requerida", "w-28 text-right"],
              ["Stock físico", "w-24 text-right"],
              ["Disponible", "w-24 text-right"],
              ["Estado", "w-36"],
              ["Por atender / comprar", "w-32 text-right"],
            ]}
          />
          <tbody className="divide-y">
            {materials.length === 0 ? (
              <Empty cols={9} text="Sin materiales en los APU." />
            ) : (
              materials.map((m, i) => (
                <tr key={m.resourceId}>
                  <td className={td}>{i + 1}</td>
                  <td className={cn(td, "font-mono")}>{m.code}</td>
                  <td className={td}>
                    {m.name}
                    <Codes codes={m.wbsCodes} />
                  </td>
                  <td className={td}>{m.unit}</td>
                  <td className={num}>{n2(m.required)}</td>
                  <td className={cn(num, m.physical === 0 && "text-muted-foreground")}>{n2(m.physical)}</td>
                  <td className={cn(num, m.stock === 0 && "text-muted-foreground")}>{n2(m.stock)}</td>
                  <td className={td}>
                    <StockBadge required={m.required} stock={{ physical: m.physical, available: m.stock }} unit={m.unit} />
                  </td>
                  <td className={cn(num, "font-semibold", m.toBuy > 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300")}>
                    {m.toBuy > 0 ? n2(m.toBuy) : "Atendido"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        {totals.toBuyLines > 0 && (
          <p className="flex items-center gap-2 border-t px-3 py-1.5 text-xs text-muted-foreground">
            <AlertTriangle className="size-3.5 text-amber-600" aria-hidden />
            {totals.toBuyLines === 1 ? "1 material por comprar" : `${totals.toBuyLines} materiales por comprar`}: genere la SolPed desde la pestaña Insumos.
          </p>
        )}
      </Section>

      <Section n={3} title="Equipos">
        <table className="w-full min-w-[720px] text-sm">
          <Head
            cols={[
              ["N°", "w-10"],
              ["Código", "w-24"],
              ["Descripción"],
              ["Und.", "w-14"],
              ["Horas-máquina", "w-32 text-right"],
              ["Días-equipo", "w-28 text-right"],
              ["Tipo", "w-32"],
            ]}
          />
          <tbody className="divide-y">
            {equipment.length === 0 ? (
              <Empty cols={7} text="Sin equipos en los APU (las herramientas % m.o. no se listan)." />
            ) : (
              equipment.map((e, i) => (
                <tr key={e.resourceId}>
                  <td className={td}>{i + 1}</td>
                  <td className={cn(td, "font-mono")}>{e.code}</td>
                  <td className={td}>
                    {e.name}
                    <Codes codes={e.wbsCodes} />
                  </td>
                  <td className={td}>{e.unit}</td>
                  <td className={num}>{n2(e.hours)}</td>
                  <td className={num}>{n1(e.days)}</td>
                  <td className={td}>{e.type}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Section>

      <Section n={4} title="Herramientas manuales" tone="brown" note="(las generales se cargan como % de mano de obra)">
        <p className="px-3 py-2 text-sm text-muted-foreground">
          Las herramientas que almacén debe entregar (con devolución) se listan a mano en la hoja Requerimiento del Excel exportado.
        </p>
      </Section>

      <Section n={5} title="Subcontratos / servicios de terceros">
        <table className="w-full min-w-[720px] text-sm">
          <Head
            cols={[
              ["N°", "w-10"],
              ["Código", "w-24"],
              ["Descripción"],
              ["Und.", "w-14"],
              ["Cantidad", "w-32 text-right"],
              ["Proveedor", "w-48"],
            ]}
          />
          <tbody className="divide-y">
            {subcontracts.length === 0 ? (
              <Empty cols={6} text="Sin subcontratos en los APU." />
            ) : (
              subcontracts.map((s, i) => (
                <tr key={s.resourceId}>
                  <td className={td}>{i + 1}</td>
                  <td className={cn(td, "font-mono")}>{s.code}</td>
                  <td className={td}>
                    {s.name}
                    <Codes codes={s.wbsCodes} />
                  </td>
                  <td className={td}>{s.unit}</td>
                  <td className={num}>{n2(s.quantity)}</td>
                  <td className={td}>{s.supplier ?? <span className="text-muted-foreground">—</span>}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Section>

      <Section n={6} title="Logística y recursos de Gastos Generales" tone="brown" note="(viáticos, mobiliario, SSOMA, transporte, etc.)">
        <table className="w-full min-w-[720px] text-sm">
          <Head
            cols={[
              ["N°", "w-10"],
              ["Descripción"],
              ["Und.", "w-14"],
              ["Cantidad total", "w-32 text-right"],
              ["Detalle (cant. × tiempo)", "w-44"],
              ["Responsable", "w-40"],
            ]}
          />
          <tbody className="divide-y">
            {overhead.length === 0 ? (
              <Empty cols={6} text="Sin gastos generales variables con cantidad (el personal enlazado va en la sección 1)." />
            ) : (
              overhead.map((o, i) => (
                <tr key={o.overheadId}>
                  <td className={td}>{i + 1}</td>
                  <td className={td}>{o.description}</td>
                  <td className={td}>{o.unit}</td>
                  <td className={num}>{n2(o.quantity)}</td>
                  <td className={td}>{o.detail}</td>
                  <td className={td}>{o.responsible}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Section>

      <div className="grid gap-4 pt-6 text-center text-xs text-muted-foreground sm:grid-cols-3">
        {[
          ["Solicitado por", "Responsable de obra"],
          ["Aprobado por", "Residente / Gerencia"],
          ["Recibido / Atendido", "Almacén"],
        ].map(([a, b]) => (
          <div key={a} className="space-y-1 border-t pt-2">
            <div className="font-semibold text-foreground">{a}</div>
            <div>{b}</div>
            <div>Fecha: ____/____/______</div>
          </div>
        ))}
      </div>
    </div>
  );
}
