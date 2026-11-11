"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fmt } from "@/lib/utils";
import type { ResourceCategory } from "@/lib/engine/apu-engine";
import type { ResourceOption } from "./editor-state";

export const CATEGORY_LABEL: Record<ResourceCategory, string> = {
  MANO_DE_OBRA: "Mano de obra",
  MATERIAL: "Materiales",
  EQUIPO_HERRAMIENTA: "Equipos y herramientas",
  SUBCONTRATO: "Subcontratos",
};

export const CATEGORY_DOT: Record<ResourceCategory, string> = {
  MANO_DE_OBRA: "bg-labor",
  MATERIAL: "bg-material",
  EQUIPO_HERRAMIENTA: "bg-equipment",
  SUBCONTRATO: "bg-subcontract",
};

/** Minúsculas y sin diacríticos (á→a, ñ→n) para búsquedas en español. */
export function foldText(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

interface ResourcePickerProps {
  resources: ResourceOption[];
  onSelect: (resource: ResourceOption) => void;
  /** Recursos ya presentes en el APU (se marcan para evitar duplicados) */
  usedIds?: Set<string>;
  disabled?: boolean;
  /** Solo los recursos de esta categoría (botones «+ Agregar material», «+ Agregar mano de obra»…) */
  category?: ResourceCategory;
  /** Texto del botón */
  label?: string;
  /** Stock de materiales: se muestra el disponible junto a cada material */
  stock?: Record<string, { physical: number; available: number }>;
}

/**
 * Autocompletado de insumos (código, descripción o unidad). Con catálogos grandes
 * (> 5 000 ítems) reemplazar `resources` por una búsqueda en servidor con debounce.
 */
export function ResourcePicker({ resources, onSelect, usedIds, disabled, category, label = "Agregar recurso", stock }: ResourcePickerProps) {
  const [open, setOpen] = React.useState(false);

  const grouped = React.useMemo(() => {
    const g = new Map<ResourceCategory, ResourceOption[]>();
    for (const r of resources) {
      if (category && r.category !== category) continue;
      if (!g.has(r.category)) g.set(r.category, []);
      g.get(r.category)!.push(r);
    }
    return g;
  }, [resources, category]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" disabled={disabled} className={category ? "h-6 px-2 text-xs" : undefined}>
          <Plus /> {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(640px,calc(100vw-2rem))]">
        <Command
          filter={(value, search) => {
            // value = "código descripción unidad"; todas las palabras deben aparecer,
            // sin distinguir tildes ni mayúsculas ("mego" encuentra "Megómetro")
            const hay = foldText(value);
            return foldText(search)
              .split(/\s+/)
              .filter(Boolean)
              .every((w) => hay.includes(w))
              ? 1
              : 0;
          }}
        >
          <CommandInput
            placeholder={category === "MATERIAL" ? "Buscar material por código (M-…), descripción o unidad…" : "Buscar por código, descripción o unidad…"}
            autoFocus
          />
          <CommandList>
            <CommandEmpty>Sin coincidencias en el catálogo.</CommandEmpty>
            {[...grouped.entries()].map(([category, items]) => (
              <CommandGroup key={category} heading={CATEGORY_LABEL[category]}>
                {items.map((r) => (
                  <CommandItem
                    key={r.id}
                    value={`${r.code} ${r.name} ${r.unit}`}
                    onSelect={() => {
                      onSelect(r);
                      setOpen(false);
                    }}
                  >
                    <span className={`size-2 shrink-0 rounded-full ${CATEGORY_DOT[r.category]}`} />
                    <span className="w-20 shrink-0 font-mono text-xs text-muted-foreground">{r.code}</span>
                    <span className="line-clamp-2 min-w-0 flex-1" title={r.name}>
                      {r.name}
                    </span>
                    {usedIds?.has(r.id) && <span className="text-xs text-amber-600">en uso</span>}
                    {stock && r.category === "MATERIAL" && (
                      <span
                        className={`w-16 shrink-0 text-right font-mono text-[10px] tabular-nums ${(stock[r.id]?.available ?? 0) > 0 ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground"}`}
                        title="Disponible en almacén para este proyecto"
                      >
                        disp. {fmt.money(stock[r.id]?.available ?? 0)}
                      </span>
                    )}
                    <span className="w-10 shrink-0 text-xs text-muted-foreground">{r.unit}</span>
                    <span className="w-20 shrink-0 text-right font-mono text-xs tabular-nums">{fmt.money(r.unitPrice)}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
