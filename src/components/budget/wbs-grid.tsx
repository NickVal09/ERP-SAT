"use client";

import * as React from "react";
import {
  flexRender,
  getCoreRowModel,
  getExpandedRowModel,
  useReactTable,
  type ColumnDef,
  type ExpandedState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, FilePlus2, FolderPlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, fmt } from "@/lib/utils";
import type { WbsNodeResult } from "@/lib/engine/apu-engine";
import type { EditorAction, EditorWbsNode } from "./editor-state";
import { NumericCell, TextCell } from "./numeric-cell";

export interface GridRow {
  node: EditorWbsNode;
  result: WbsNodeResult;
  subRows: GridRow[];
}

/** Arma el árbol para TanStack a partir del estado + resultados del motor. */
export function buildGridRows(nodes: EditorWbsNode[], results: WbsNodeResult[]): GridRow[] {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const resultById = new Map(results.map((r) => [r.id, r]));
  const make = (r: WbsNodeResult): GridRow => ({
    node: nodeById.get(r.id)!,
    result: r,
    subRows: r.childIds.map((id) => make(resultById.get(id)!)),
  });
  return results.filter((r) => r.level === 0).map(make);
}

interface WbsGridProps {
  data: GridRow[];
  directCost: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  dispatch: React.Dispatch<EditorAction>;
  readOnly: boolean;
  /** Mostrar CU y parcial con la supervisión prorrateada */
  withSupervision: boolean;
  /** Método SAT_APU: columna de costo (S/) + precio de oferta en la moneda de la cotización */
  offerCurrency?: string | null;
}

export function WbsGrid({ data, directCost, selectedId, onSelect, dispatch, readOnly, withSupervision, offerCurrency = null }: WbsGridProps) {
  const [expanded, setExpanded] = React.useState<ExpandedState>(true);

  const columns = React.useMemo<ColumnDef<GridRow>[]>(
    () => [
      {
        id: "code",
        header: "Ítem",
        size: 112,
        cell: ({ row }) => (
          <div className="flex items-center" style={{ paddingLeft: row.depth * 14 }}>
            {row.getCanExpand() ? (
              <button
                type="button"
                className="mr-1 rounded p-0.5 hover:bg-accent"
                onClick={(e) => {
                  e.stopPropagation();
                  row.toggleExpanded();
                }}
                aria-label={row.getIsExpanded() ? "Contraer" : "Expandir"}
              >
                {row.getIsExpanded() ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
              </button>
            ) : (
              <span className="mr-1 inline-block w-[18px]" />
            )}
            <span className="font-mono text-xs">{row.original.node.code}</span>
          </div>
        ),
      },
      {
        id: "description",
        header: "Descripción",
        size: 300,
        cell: ({ row }) => (
          <TextCell
            value={row.original.node.description}
            readOnly={readOnly}
            className={row.original.node.itemType === "TITULO" ? "font-semibold" : undefined}
            onCommit={(description) => dispatch({ type: "UPDATE_NODE", id: row.original.node.id, patch: { description } })}
          />
        ),
      },
      {
        id: "unit",
        header: "Und.",
        size: 52,
        cell: ({ row }) =>
          row.original.node.itemType === "PARTIDA" ? (
            <TextCell
              value={row.original.node.unit ?? ""}
              readOnly={readOnly}
              className="text-center"
              onCommit={(unit) => dispatch({ type: "UPDATE_NODE", id: row.original.node.id, patch: { unit } })}
            />
          ) : null,
      },
      {
        id: "quantity",
        header: "Metrado",
        size: 96,
        cell: ({ row }) =>
          row.original.node.itemType === "PARTIDA" ? (
            <NumericCell
              aria-label={`Metrado ${row.original.node.code}`}
              value={row.original.node.quantity}
              min={0}
              readOnly={readOnly}
              onCommit={(quantity) => dispatch({ type: "UPDATE_NODE", id: row.original.node.id, patch: { quantity } })}
            />
          ) : null,
      },
      ...(offerCurrency
        ? [
            {
              id: "cost",
              header: "Costo unit. S/",
              size: 104,
              cell: ({ row }: { row: { original: GridRow } }) => {
                const { node, result } = row.original;
                if (node.itemType !== "PARTIDA") return null;
                if (node.directUnitPrice != null) {
                  return (
                    <span className="flex items-center" title="Costo unitario directo en S/ (sin APU)">
                      <span className="w-3 shrink-0 text-[9px] font-semibold text-brand-blue">D</span>
                      <NumericCell
                        aria-label={`Costo unitario ${node.code}`}
                        value={node.directUnitPrice}
                        min={0}
                        readOnly={readOnly}
                        onCommit={(directUnitPrice) => dispatch({ type: "UPDATE_NODE", id: node.id, patch: { directUnitPrice } })}
                      />
                    </span>
                  );
                }
                return <span className="block px-2 text-right font-mono tabular-nums text-muted-foreground">{fmt.money(result.unitCost)}</span>;
              },
            } satisfies ColumnDef<GridRow>,
          ]
        : []),
      {
        id: "unitCost",
        header: offerCurrency ? `P.U. oferta ${offerCurrency}` : "Precio unit.",
        size: 100,
        cell: ({ row }) => {
          const { node, result } = row.original;
          if (node.itemType !== "PARTIDA") return null;
          // Precio directo (sin APU): se edita aquí mismo; con supervisión prorrateada se muestra el PU ofertado
          if (node.directUnitPrice != null && !withSupervision) {
            return (
              <span className="flex items-center" title="Precio unitario directo (sin APU)">
                <span className="w-3 shrink-0 text-[9px] font-semibold text-brand-blue">D</span>
                <NumericCell
                  aria-label={`Precio unitario ${node.code}`}
                  value={node.directUnitPrice}
                  min={0}
                  readOnly={readOnly}
                  onCommit={(directUnitPrice) => dispatch({ type: "UPDATE_NODE", id: node.id, patch: { directUnitPrice } })}
                />
              </span>
            );
          }
          return (
            <span className="block px-2 text-right font-mono tabular-nums">
              {fmt.money(withSupervision ? result.unitCostWithSupervision : result.unitCost)}
            </span>
          );
        },
      },
      {
        id: "total",
        header: "Parcial",
        size: 112,
        cell: ({ row }) => {
          const total = withSupervision ? row.original.result.totalWithSupervision : row.original.result.total;
          return (
            <span className={cn("block px-2 text-right font-mono tabular-nums", row.original.node.itemType === "TITULO" && "font-semibold")}>
              {fmt.money(total)}
            </span>
          );
        },
      },
      {
        id: "weight",
        header: "% CD",
        size: 60,
        cell: ({ row }) => (
          <span className="block px-2 text-right text-xs tabular-nums text-muted-foreground">
            {directCost > 0 ? fmt.pct(row.original.result.total / directCost) : "—"}
          </span>
        ),
      },
      {
        id: "actions",
        header: "",
        size: 128,
        cell: ({ row }) => {
          if (readOnly) return null;
          const { node } = row.original;
          const stop = (fn: () => void) => (e: React.MouseEvent) => {
            e.stopPropagation();
            fn();
          };
          return (
            <div className="flex justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
              {node.itemType === "TITULO" && (
                <>
                  <Button variant="ghost" size="icon" className="h-6 w-6" title="Agregar subtítulo" onClick={stop(() => dispatch({ type: "ADD_NODE", parentId: node.id, itemType: "TITULO" }))}>
                    <FolderPlus />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-6 w-6" title="Agregar partida" onClick={stop(() => dispatch({ type: "ADD_NODE", parentId: node.id, itemType: "PARTIDA" }))}>
                    <FilePlus2 />
                  </Button>
                </>
              )}
              <Button variant="ghost" size="icon" className="h-6 w-6" title="Subir" onClick={stop(() => dispatch({ type: "MOVE_NODE", id: node.id, direction: -1 }))}>
                <ArrowUp />
              </Button>
              <Button variant="ghost" size="icon" className="h-6 w-6" title="Bajar" onClick={stop(() => dispatch({ type: "MOVE_NODE", id: node.id, direction: 1 }))}>
                <ArrowDown />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title="Eliminar"
                className="h-6 w-6 text-destructive"
                onClick={stop(() => {
                  const msg = node.itemType === "TITULO" ? `¿Eliminar "${node.description}" y todo su contenido?` : `¿Eliminar la partida ${node.code}?`;
                  if (window.confirm(msg)) dispatch({ type: "DELETE_NODE", id: node.id });
                })}
              >
                <Trash2 />
              </Button>
            </div>
          );
        },
      },
    ],
    [dispatch, readOnly, directCost, withSupervision, offerCurrency],
  );

  const table = useReactTable({
    data,
    columns,
    state: { expanded },
    onExpandedChange: setExpanded,
    getSubRows: (r) => r.subRows,
    getRowId: (r) => r.node.id,
    getCoreRowModel: getCoreRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
  });

  return (
    <div className="h-full overflow-auto rounded-md border">
      <table className="w-full min-w-[760px] border-collapse text-sm" style={{ tableLayout: "fixed" }}>
        <colgroup>
          {/* La descripción toma el ancho restante */}
          {table.getVisibleLeafColumns().map((c) => (
            <col key={c.id} style={{ width: c.id === "description" ? undefined : c.getSize() }} />
          ))}
        </colgroup>
        <thead className="sticky top-0 z-10 bg-muted">
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((h) => (
                <th key={h.id} className="border-b px-2 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {flexRender(h.column.columnDef.header, h.getContext())}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => {
            const isTitle = row.original.node.itemType === "TITULO";
            const selected = row.id === selectedId;
            return (
              <tr
                key={row.id}
                data-row-id={row.id}
                onClick={() => !isTitle && onSelect(row.id)}
                aria-selected={selected}
                className={cn(
                  "group border-b last:border-0",
                  isTitle ? "bg-muted/40" : "cursor-pointer hover:bg-accent/50",
                  selected && "bg-primary/10 hover:bg-primary/15",
                )}
              >
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className="h-8 px-1 py-0.5 align-middle">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            );
          })}
          {data.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="p-8 text-center text-muted-foreground">
                El presupuesto está vacío. Agregue un título para empezar.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
