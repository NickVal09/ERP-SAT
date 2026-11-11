import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { PO_STATUS_LABEL, REQUISITION_STATUS_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";

/** Estados de SolPed y OC con color (sin estado: sirven en servidor y cliente). */

type Variant = "default" | "secondary" | "outline" | "warning" | "success" | "destructive";

const REQUISITION_VARIANT: Record<string, Variant> = {
  BORRADOR: "outline",
  PENDIENTE_APROBACION: "warning",
  APROBADA: "default",
  EN_COTIZACION: "default",
  ATENDIDA_PARCIAL: "secondary",
  ATENDIDA: "success",
  ANULADA: "destructive",
};

const PO_VARIANT: Record<string, Variant> = {
  BORRADOR: "outline",
  EMITIDA: "default",
  RECEPCION_PARCIAL: "warning",
  RECIBIDA: "success",
  CERRADA: "secondary",
  ANULADA: "destructive",
};

export function RequisitionStatusBadge({ status }: { status: string }) {
  return <Badge variant={REQUISITION_VARIANT[status] ?? "outline"}>{REQUISITION_STATUS_LABEL[status] ?? status}</Badge>;
}

export function PoStatusBadge({ status }: { status: string }) {
  return <Badge variant={PO_VARIANT[status] ?? "outline"}>{PO_STATUS_LABEL[status] ?? status}</Badge>;
}

/** Filtros por estado como enlaces (?estado=). */
export function FilterChips({ basePath, filters, active }: { basePath: string; filters: readonly { key: string; label: string }[]; active: string }) {
  return (
    <nav aria-label="Filtrar por estado" className="flex flex-wrap gap-1.5">
      {filters.map((f, i) => {
        const on = f.key === active;
        return (
          <Link
            key={f.key}
            href={i === 0 ? basePath : `${basePath}?estado=${f.key}`}
            aria-current={on ? "true" : undefined}
            className={cn(
              "rounded-full border px-3 py-1 text-xs",
              on ? "border-brand-blue bg-brand-blue text-white" : "text-muted-foreground hover:border-brand-blue/50 hover:text-foreground",
            )}
          >
            {f.label}
          </Link>
        );
      })}
    </nav>
  );
}
