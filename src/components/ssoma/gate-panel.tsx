import Link from "next/link";
import { CheckCircle2, ShieldAlert, XCircle } from "lucide-react";
import type { GateItem } from "@/lib/ssoma/gate";
import { cn } from "@/lib/utils";

const LINK: Record<GateItem["key"], { href: string; label: string }> = {
  CHARLA: { href: "/ssoma/charlas", label: "Registrar charla" },
  HABILITACION: { href: "/rrhh", label: "Fichas de RR. HH." },
  PETAR: { href: "/ssoma/petar", label: "PETAR" },
};

/**
 * Verificación SSOMA del parte diario (charla, SCTR/EMO, PETAR). Sin estado:
 * sirve en el detalle del parte (servidor) y en el formulario (cliente).
 */
export function SafetyGatePanel({ items, title = "Verificación SSOMA para enviar y aprobar", links = true, className }: { items: GateItem[]; title?: string; links?: boolean; className?: string }) {
  const ok = items.every((i) => i.ok);
  return (
    <div
      role={ok ? "status" : "alert"}
      className={cn("rounded-md border p-3", ok ? "border-emerald-500/40 bg-emerald-500/5" : "border-destructive/40 bg-destructive/5", className)}
    >
      <p className={cn("flex items-center gap-1.5 text-sm font-medium", ok ? "text-emerald-800 dark:text-emerald-200" : "text-destructive")}>
        {ok ? <CheckCircle2 className="size-4" aria-hidden /> : <ShieldAlert className="size-4" aria-hidden />}
        {title}: {ok ? "conforme" : "bloqueado"}
      </p>
      <ul className="mt-2 space-y-1.5">
        {items.map((i) => (
          <li key={i.key} className="flex items-start gap-2 text-sm">
            {i.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Conforme" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Falta" />}
            <span className="min-w-0 flex-1">
              <span className="font-medium">{i.label}:</span> <span className="text-muted-foreground">{i.detail}</span>
              {links && !i.ok && (
                <>
                  {" "}
                  <Link href={LINK[i.key].href} className="whitespace-nowrap text-brand-blue underline-offset-2 hover:underline">
                    {LINK[i.key].label} →
                  </Link>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
