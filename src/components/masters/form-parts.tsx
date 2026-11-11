import * as React from "react";
import { AlertTriangle, CheckCircle2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Piezas de formulario compartidas por las fichas de Maestros. */

export const textareaClass =
  "flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60";
export const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60";

export function Labeled({
  id,
  label,
  hint,
  error,
  className,
  children,
}: {
  id: string;
  label: string;
  hint?: React.ReactNode;
  error?: string | null;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("space-y-1", className)}>
      <label htmlFor={id} className="block text-xs font-medium text-muted-foreground">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-msg`} className="text-xs text-destructive">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-msg`} className="text-xs text-muted-foreground">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export function TextField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  placeholder?: string;
  maxLength?: number;
  hint?: React.ReactNode;
  error?: string | null;
  className?: string;
  mono?: boolean;
  type?: "text" | "email" | "tel";
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  list?: string;
  autoComplete?: string;
  autoFocus?: boolean;
}) {
  const id = React.useId();
  const described = props.error || props.hint ? `${id}-msg` : undefined;
  return (
    <Labeled id={id} label={props.label} hint={props.hint} error={props.error} className={props.className}>
      <Input
        id={id}
        type={props.type ?? "text"}
        value={props.value}
        disabled={props.disabled}
        placeholder={props.placeholder}
        maxLength={props.maxLength}
        inputMode={props.inputMode}
        list={props.list}
        autoComplete={props.autoComplete ?? "off"}
        autoFocus={props.autoFocus}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={described}
        onChange={(e) => props.onChange(e.target.value)}
        className={cn(props.mono && "font-mono", props.error && "border-destructive focus-visible:ring-destructive")}
      />
    </Labeled>
  );
}

export function SelectField<T extends string>(props: {
  label: string;
  value: T | null;
  onChange: (v: T | null) => void;
  options: readonly { value: T; label: string }[];
  disabled?: boolean;
  hint?: React.ReactNode;
  empty?: string;
  className?: string;
}) {
  const id = React.useId();
  return (
    <Labeled id={id} label={props.label} hint={props.hint} className={props.className}>
      <select
        id={id}
        value={props.value ?? ""}
        disabled={props.disabled}
        onChange={(e) => props.onChange((e.target.value || null) as T | null)}
        className={selectClass}
      >
        {props.empty != null && <option value="">{props.empty}</option>}
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Labeled>
  );
}

export function Section({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export type Flash = { kind: "ok" | "error"; text: string } | null;

export function FlashBanner({ flash, onClose }: { flash: Flash; onClose?: () => void }) {
  if (!flash) return null;
  return (
    <div
      role={flash.kind === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 rounded-md border px-3 py-2 text-sm",
        flash.kind === "ok"
          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
          : "border-destructive/40 bg-destructive/10 text-destructive",
      )}
    >
      {flash.kind === "ok" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span className="flex-1">{flash.text}</span>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Cerrar aviso" className="opacity-70 hover:opacity-100">
          <X className="size-4" aria-hidden />
        </button>
      )}
    </div>
  );
}
