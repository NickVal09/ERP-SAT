"use client";

import * as React from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { normalizeRuc, rucStatus } from "@/lib/masters/ruc";
import { TextField } from "./form-parts";

/** Piezas compartidas por las fichas de clientes y proveedores. */

export function RucField({
  value,
  saved,
  onChange,
  disabled,
  locked,
}: {
  value: string;
  /** RUC guardado (null si es nuevo). */
  saved: string | null;
  onChange: (v: string) => void;
  disabled?: boolean;
  /** Mensaje si el RUC ya no se puede cambiar. */
  locked?: string | null;
}) {
  const status = rucStatus(value, saved);
  return (
    <TextField
      label="RUC"
      value={value}
      onChange={(v) => onChange(normalizeRuc(v).slice(0, 11))}
      disabled={disabled || !!locked}
      inputMode="numeric"
      maxLength={11}
      mono
      placeholder="20123456789"
      error={locked ? null : status.error}
      hint={locked ?? status.hint}
    />
  );
}

/** Botón de eliminar con confirmación en línea. */
export function ConfirmDelete({
  label,
  question,
  onConfirm,
  disabled,
  disabledReason,
  size = "sm",
}: {
  label: string;
  question: string;
  onConfirm: () => void;
  disabled?: boolean;
  disabledReason?: string;
  size?: "sm" | "icon";
}) {
  const [asking, setAsking] = React.useState(false);
  if (asking) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5 text-sm" role="group" aria-label={question}>
        <span className="text-destructive">{question}</span>
        <Button
          type="button"
          size="sm"
          variant="destructive"
          disabled={disabled}
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
        >
          Sí, eliminar
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>
          No
        </Button>
      </span>
    );
  }
  return (
    <Button
      type="button"
      size={size}
      variant="ghost"
      className="text-muted-foreground hover:text-destructive"
      disabled={disabled || !!disabledReason}
      title={disabledReason ?? label}
      aria-label={size === "icon" ? label : undefined}
      onClick={() => setAsking(true)}
    >
      <Trash2 aria-hidden />
      {size !== "icon" && label}
    </Button>
  );
}

/** Pide confirmación al salir de la página con cambios sin guardar. */
export function useUnsavedGuard(active: boolean) {
  React.useEffect(() => {
    if (!active) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [active]);
}

/** Quita "?creado=1" de la URL para que recargar no repita el aviso. */
export function useClearCreatedFlag(active: boolean) {
  React.useEffect(() => {
    if (active) window.history.replaceState(null, "", window.location.pathname);
  }, [active]);
}
