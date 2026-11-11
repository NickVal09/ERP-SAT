"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpenText, ClipboardList, Factory, Gauge, HardHat, LifeBuoy, PackageSearch, ShieldCheck, UserCog, Warehouse, Wrench, type LucideIcon } from "lucide-react";
import { NAV_ITEMS, type NavKey } from "@/lib/nav";
import { cn } from "@/lib/utils";

const ICON: Record<NavKey, LucideIcon> = {
  dashboard: Gauge,
  cotizaciones: ClipboardList,
  ssoma: ShieldCheck,
  operaciones: Wrench,
  logistica: PackageSearch,
  almacen: Warehouse,
  rrhh: HardHat,
  biblioteca: BookOpenText,
  maestros: Factory,
  administracion: UserCog,
  ayuda: LifeBuoy,
};

function useActive() {
  const pathname = usePathname();
  return (match: string) => pathname === match || pathname.startsWith(`${match}/`);
}

/** Módulos en la barra lateral (escritorio). `keys`: módulos que el usuario puede abrir. */
export function SidebarNav({ keys }: { keys: NavKey[] }) {
  const isActive = useActive();
  return (
    <ul className="space-y-0.5">
      {NAV_ITEMS.filter((n) => keys.includes(n.key)).map(({ key, href, match, label }) => {
        const active = isActive(match);
        const Icon = ICON[key];
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-md border-l-2 px-2 py-1.5 text-sm transition-colors",
                active ? "border-brand-cyan bg-brand-blue/25 font-medium text-white" : "border-transparent text-white/75 hover:bg-white/10 hover:text-white",
              )}
            >
              <Icon className={cn("size-4", active && "text-brand-cyan")} aria-hidden /> {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Módulos en la cabecera (móvil): fila desplazable. */
export function TopNav({ keys }: { keys: NavKey[] }) {
  const isActive = useActive();
  return (
    <nav aria-label="Módulos" className="-mx-1 flex gap-1 overflow-x-auto">
      {NAV_ITEMS.filter((n) => keys.includes(n.key)).map(({ key, href, match, label }) => {
        const active = isActive(match);
        const Icon = ICON[key];
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn("flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-sm", active ? "bg-brand-blue font-medium text-white" : "text-white/80 hover:bg-white/10 hover:text-white")}
          >
            <Icon className="size-4" aria-hidden /> {label}
          </Link>
        );
      })}
    </nav>
  );
}
