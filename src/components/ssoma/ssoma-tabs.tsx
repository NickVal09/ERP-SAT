"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/ssoma", label: "Panel", exact: true },
  { href: "/ssoma/petar", label: "PETAR" },
  { href: "/ssoma/ats", label: "ATS" },
  { href: "/ssoma/charlas", label: "Charlas de 5 min" },
  { href: "/ssoma/inspecciones", label: "Inspecciones pre-uso" },
  { href: "/ssoma/epp", label: "Entrega de EPP" },
  { href: "/ssoma/inducciones", label: "Inducciones" },
];

export function SsomaTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Seguridad (SSOMA)" className="flex gap-1 overflow-x-auto border-b">
      {TABS.map((t) => {
        const active = t.exact ? pathname === t.href || pathname.startsWith("/ssoma/legajo") : pathname === t.href || pathname.startsWith(`${t.href}/`);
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
