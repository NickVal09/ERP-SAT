import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyRow, NUM, PageHeader, StatCard, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { selectClass } from "@/components/masters/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MOVEMENT_TYPE_LABEL } from "@/lib/labels";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { loadKardex } from "@/server/inventory/inventory.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Kardex" };

type Search = { almacen?: string; ot?: string; valuacion?: string };

export default async function KardexPage({ params, searchParams }: { params: Promise<{ resourceId: string }>; searchParams: Promise<Search> }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "inventory", "VIEW")) notFound();
  const { resourceId } = await params;
  const sp = await searchParams;
  const valuation = sp.valuacion === "cotizacion" ? "cotizacion" : "promedio";
  const k = await loadKardex(resourceId, { warehouseId: sp.almacen || undefined, workOrderId: sp.ot || undefined, valuation });
  if (!k) notFound();

  const { resource, rows, ot } = k;
  const byOt = Boolean(k.workOrder);
  const quoteCols = k.valuation === "cotizacion";
  const showWo = hasPermission(user, "work_order", "VIEW");
  const warehouse = k.warehouses.find((w) => w.id === sp.almacen);
  const colCount = 14 + (quoteCols ? 1 : 0);
  // Acumulado de lo entregado a la OT valorizado a P.U. de cotización
  const quoteCum: number[] = [];
  rows.reduce((acc, r, i) => (quoteCum[i] = acc + (r.quoteValue ?? 0)), 0);

  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-10">
      <PageHeader
        back={{ href: "/almacen", label: "Almacén" }}
        title={
          <span>
            Kardex · <span className="font-mono">{resource.code}</span> {resource.name}
          </span>
        }
        subtitle={`Unidad: ${resource.unit} · Valorización a costo promedio ponderado${byOt ? ` · Movimientos de la ${k.workOrder!.number}` : warehouse ? ` · ${warehouse.code} ${warehouse.name}` : " · Todos los almacenes"}`}
      />

      <form method="get" className="flex flex-wrap items-end gap-2 rounded-lg border bg-card p-3">
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          Almacén
          <select name="almacen" defaultValue={sp.almacen ?? ""} className={`${selectClass} min-w-44`}>
            <option value="">Todos</option>
            {k.warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} · {w.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          Orden de trabajo
          <select name="ot" defaultValue={k.workOrder?.id ?? ""} className={`${selectClass} min-w-56`}>
            <option value="">Todas (kardex del almacén)</option>
            {k.workOrders.map((w) => (
              <option key={w.id} value={w.id}>
                {w.number} · {w.title.slice(0, 40)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          Valorización
          <select name="valuacion" defaultValue={valuation} className={`${selectClass} min-w-44`}>
            <option value="promedio">Costo promedio</option>
            <option value="cotizacion">P.U. de cotización</option>
          </select>
        </label>
        <Button type="submit" variant="brand" size="sm" className="h-9">
          Ver
        </Button>
      </form>

      {k.needsWorkOrder && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
          La valorización a P.U. de cotización compara lo entregado a una obra con lo presupuestado: elija la orden de trabajo.
          {k.workOrders.length === 0 && " Ninguna OT usa este material en su cotización."}
        </p>
      )}

      {ot ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Entregado neto a la OT" value={`${fmt.qty(ot.delivered)} ${resource.unit}`} hint={ot.inRequirement ? `Requerido: ${fmt.qty(ot.required)} ${resource.unit}` : "No figura en el requerimiento de la cotización"} />
          <StatCard label="Costo real (promedio)" value={fmt.currency(ot.realCost)} hint={ot.delivered > 0 ? `${fmt.money(ot.realCost / ot.delivered)} por ${resource.unit}` : undefined} />
          <StatCard label="Presupuestado (P.U. cotización)" value={fmt.currency(ot.budgetDelivered)} hint={`P.U. ${fmt.money(ot.quotePrice)} · Total presupuestado ${fmt.currency(ot.budgetTotal)}`} />
          <StatCard
            label="Variación de costo"
            value={`${ot.variance > 0 ? "+" : ""}${fmt.currency(ot.variance)}`}
            tone={ot.variance > 0.005 ? "bad" : ot.variance < -0.005 ? "good" : "default"}
            hint={ot.variance > 0.005 ? "Sobrecosto frente a la cotización" : ot.variance < -0.005 ? "Ahorro frente a la cotización" : "Sin desviación"}
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Saldo físico" value={`${fmt.qty(k.stock.physical)} ${resource.unit}`} hint={warehouse ? warehouse.code : "Todos los almacenes"} />
          <StatCard label="Costo promedio" value={fmt.money(k.stock.avgCost)} hint={`Costo de lista ${fmt.money(resource.baseCost)}`} />
          <StatCard label="Valor del saldo" value={fmt.currency(k.stock.value)} />
          <StatCard label="Stock mínimo" value={resource.minStock > 0 ? fmt.qty(resource.minStock) : "—"} tone={resource.minStock > 0 && k.stock.physical < resource.minStock ? "warn" : "default"} hint={`${rows.length} movimiento(s)`} />
        </div>
      )}

      {!resource.isMaterial && <p className="text-sm text-muted-foreground">Este recurso no es un material: no lleva stock ni kardex.</p>}

      <div className="overflow-auto rounded-md border">
        <table className="w-full min-w-[1280px] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th rowSpan={2} className={TH}>
                Fecha
              </th>
              <th rowSpan={2} className={TH}>
                Documento
              </th>
              <th rowSpan={2} className={TH}>
                Tipo
              </th>
              <th rowSpan={2} className={TH}>
                Almacén
              </th>
              <th rowSpan={2} className={TH}>
                OT / Partida
              </th>
              <th colSpan={3} className={`${TH} border-l border-white/20 text-center`}>
                Entrada
              </th>
              <th colSpan={3} className={`${TH} border-l border-white/20 text-center`}>
                Salida
              </th>
              <th colSpan={quoteCols ? 4 : 3} className={`${TH} border-l border-white/20 text-center`}>
                {byOt ? "Entregado a la OT (acumulado)" : "Saldo"}
              </th>
            </tr>
            <tr>
              <th className={`${TH} border-l border-white/20 text-right`}>Cant.</th>
              <th className={`${TH} text-right`}>C.U.</th>
              <th className={`${TH} text-right`}>Total</th>
              <th className={`${TH} border-l border-white/20 text-right`}>Cant.</th>
              <th className={`${TH} text-right`}>C.U.</th>
              <th className={`${TH} text-right`}>Total</th>
              <th className={`${TH} border-l border-white/20 text-right`}>Cant.</th>
              <th className={`${TH} text-right`}>C. prom.</th>
              <th className={`${TH} text-right`}>Valor</th>
              {quoteCols && <th className={`${TH} text-right`}>A P.U. cot.</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
                  <tr key={r.id} className="border-t hover:bg-accent/50">
                    <td className={`${TD} whitespace-nowrap`}>{fmt.dateTime(r.movedAt)}</td>
                    <td className={`${TD} font-mono text-xs`} title={r.notes ?? undefined}>
                      {r.documentRef ?? "—"}
                    </td>
                    <td className={TD}>
                      <Badge variant={r.inQty > 0 ? "success" : "outline"}>{MOVEMENT_TYPE_LABEL[r.type] ?? r.type}</Badge>
                    </td>
                    <td className={`${TD} font-mono text-xs`}>{r.warehouse}</td>
                    <td className={`${TD} whitespace-nowrap font-mono text-xs`}>
                      {r.workOrder ? (
                        showWo ? (
                          <Link href={`/operaciones/${r.workOrder.id}`} className="hover:underline">
                            {r.workOrder.number}
                          </Link>
                        ) : (
                          r.workOrder.number
                        )
                      ) : (
                        "—"
                      )}
                      {r.wbsCode && <span className="ml-1 text-muted-foreground">· {r.wbsCode}</span>}
                    </td>
                    <td className={cn(NUM, "border-l")}>{r.inQty ? fmt.qty(r.inQty) : ""}</td>
                    <td className={NUM}>{r.inQty ? fmt.money(r.inCost) : ""}</td>
                    <td className={NUM}>{r.inQty ? fmt.money(r.inTotal) : ""}</td>
                    <td className={cn(NUM, "border-l")}>{r.outQty ? fmt.qty(r.outQty) : ""}</td>
                    <td className={NUM}>{r.outQty ? fmt.money(r.outCost) : ""}</td>
                    <td className={NUM}>{r.outQty ? fmt.money(r.outTotal) : ""}</td>
                    <td className={cn(NUM, "border-l font-semibold")}>{fmt.qty(r.balanceQty)}</td>
                    <td className={NUM}>{fmt.money(r.balanceAvg)}</td>
                    <td className={NUM}>{fmt.money(r.balanceValue)}</td>
                    {quoteCols && <td className={cn(NUM, "text-brand-blue")}>{fmt.money(quoteCum[i] ?? 0)}</td>}
                  </tr>
            ))}
            {rows.length === 0 && <EmptyRow colSpan={colCount}>{byOt ? "La OT aún no recibe este material." : "Sin movimientos para este material."}</EmptyRow>}
          </tbody>
        </table>
      </div>
      {quoteCols && ot && (
        <p className="text-xs text-muted-foreground">
          «A P.U. cot.» valoriza lo entregado neto al precio unitario del APU de la cotización ({fmt.money(ot.quotePrice)} por {resource.unit}); «Valor» es el costo real cargado a la OT a costo promedio.
        </p>
      )}
    </div>
  );
}
