"use client";

import * as React from "react";
import { Plus, X } from "lucide-react";
import { createWarehouseAction } from "@/app/(erp)/almacen/actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { Labeled, selectClass, TextField } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";

const EMPTY = { code: "", name: "", type: "CENTRAL" as "CENTRAL" | "OBRA", address: "" };

/** Alta de almacén (central o de obra). */
export function NewWarehouseForm() {
  const [open, setOpen] = React.useState(false);
  const [form, setForm] = React.useState(EMPTY);
  const { run, pending, message, clear } = useAction();
  const set = <K extends keyof typeof EMPTY>(k: K, v: (typeof EMPTY)[K]) => setForm((f) => ({ ...f, [k]: v }));

  if (!open) {
    return (
      <div className="space-y-2">
        <ActionMessage message={message} onClose={clear} />
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          <Plus /> Nuevo almacén
        </Button>
      </div>
    );
  }

  return (
    <form
      className="space-y-3 rounded-lg border bg-card p-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => createWarehouseAction({ ...form, address: form.address || null }), {
          onOk: () => {
            setForm(EMPTY);
            setOpen(false);
          },
        });
      }}
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Nuevo almacén</h3>
        <Button type="button" variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Cerrar">
          <X />
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <TextField label="Código" value={form.code} onChange={(v) => set("code", v.toUpperCase())} maxLength={20} mono placeholder="ALM-02" />
        <TextField label="Nombre" value={form.name} onChange={(v) => set("name", v)} maxLength={120} className="sm:col-span-2" placeholder="Almacén de obra Planta Chiclayo" />
        <Labeled id="wh-type" label="Tipo">
          <select id="wh-type" className={selectClass} value={form.type} onChange={(e) => set("type", e.target.value as "CENTRAL" | "OBRA")}>
            <option value="CENTRAL">Central</option>
            <option value="OBRA">Obra</option>
          </select>
        </Labeled>
        <TextField label="Dirección (opcional)" value={form.address} onChange={(v) => set("address", v)} maxLength={200} className="sm:col-span-4" />
      </div>
      <ActionMessage message={message} onClose={clear} />
      <div className="flex justify-end">
        <Button type="submit" variant="brand" disabled={pending || form.code.trim().length < 2 || form.name.trim().length < 2}>
          {pending ? "Guardando…" : "Crear almacén"}
        </Button>
      </div>
    </form>
  );
}
