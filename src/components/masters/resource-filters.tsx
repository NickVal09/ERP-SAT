"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";

const STATUS_OPTIONS = [
  { value: "activos", label: "Activos" },
  { value: "inactivos", label: "Inactivos" },
  { value: "todos", label: "Todos" },
];

/** Búsqueda y estado en la URL (la lista se filtra en el servidor). */
export function ResourceFilters({
  q,
  status,
  placeholder = "Buscar por código, nombre, marca o N° de parte",
  label = "Buscar recursos",
}: {
  q: string;
  status: string;
  placeholder?: string;
  label?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [text, setText] = React.useState(q);
  const [, startTransition] = React.useTransition();

  const push = React.useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
    },
    [params, pathname, router],
  );

  React.useEffect(() => {
    if (text.trim() === q) return;
    const t = setTimeout(() => push({ q: text.trim() || null }), 300);
    return () => clearTimeout(t);
  }, [text, q, push]);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-full max-w-sm">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          aria-label={label}
          className="pl-8"
        />
      </div>
      <select
        aria-label="Estado"
        value={status}
        onChange={(e) => push({ estado: e.target.value === "activos" ? null : e.target.value })}
        className="h-9 rounded-md border border-input bg-background px-2 text-sm"
      >
        {STATUS_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
