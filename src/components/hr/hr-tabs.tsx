"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type HrTab = { href: string; label: string; match: string[] };

/** Pestañas de RR. HH.: Personal · Tareo semanal · Cargos. */
export function HrTabs({ tabs }: { tabs: HrTab[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Recursos humanos" className="flex gap-1 overflow-x-auto border-b">
      {tabs.map((t) => {
        const active = pathname === t.href || t.match.some((m) => pathname === m || pathname.startsWith(`${m}/`));
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-3 py-1.5 text-sm",
              active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
