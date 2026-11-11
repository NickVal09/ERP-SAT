"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Info, Lock, Power, RotateCcw, Save } from "lucide-react";
import { deleteSupplierAction, saveSupplierAction, setSupplierActiveAction } from "@/app/(erp)/maestros/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PAYMENT_TERMS, PRICE_SOURCE_LABEL } from "@/lib/labels";
import { checkRuc } from "@/lib/masters/ruc";
import { fmt } from "@/lib/utils";
import type { SupplierFormInput } from "@/lib/validation/parties";
import type { SupplierPageData } from "@/server/masters/parties.queries";
import { FlashBanner, Section, SelectField, TextField, type Flash } from "./form-parts";
import { ConfirmDelete, RucField, useClearCreatedFlag, useUnsavedGuard } from "./party-parts";

type Perms = SupplierPageData["perms"];
type Supplier = SupplierPageData["supplier"];
type FormState = {
  ruc: string;
  businessName: string;
  tradeName: string;
  address: string;
  contactName: string;
  email: string;
  phone: string;
  paymentTerms: string;
  rating: string; // "" = sin calificar
};

const RATING_NOTE: Record<string, string> = { "5.0": "excelente", "4.0": "bueno", "3.0": "regular", "2.0": "deficiente", "1.0": "malo" };
const RATING_OPTIONS = Array.from({ length: 9 }, (_, i) => (5 - i * 0.5).toFixed(1)).map((v) => ({
  value: v,
  label: `${v} ★${RATING_NOTE[v] ? ` — ${RATING_NOTE[v]}` : ""}`,
}));

const initialState = (s: Supplier | null): FormState => ({
  ruc: s?.ruc ?? "",
  businessName: s?.businessName ?? "",
  tradeName: s?.tradeName ?? "",
  address: s?.address ?? "",
  contactName: s?.contactName ?? "",
  email: s?.email ?? "",
  phone: s?.phone ?? "",
  paymentTerms: s?.paymentTerms ?? "",
  rating: s?.rating == null ? "" : s.rating.toFixed(1),
});

const same = (a: FormState, b: FormState) => (Object.keys(a) as (keyof FormState)[]).every((k) => a[k].trim() === b[k].trim());

/** Ficha de un proveedor: datos, contacto y condiciones, y dónde se usa. */
export function SupplierEditor({ data, perms, initialMessage }: { data: SupplierPageData | null; perms: Perms; initialMessage?: string | null }) {
  const [flash, setFlash] = React.useState<Flash>(initialMessage ? { kind: "ok", text: initialMessage } : null);
  useClearCreatedFlag(!!initialMessage);
  return <SupplierForm key={data?.supplier.updatedAt ?? "nuevo"} data={data} perms={perms} flash={flash} setFlash={setFlash} />;
}

function SupplierForm({ data, perms, flash, setFlash }: { data: SupplierPageData | null; perms: Perms; flash: Flash; setFlash: (f: Flash) => void }) {
  const router = useRouter();
  const supplier = data?.supplier ?? null;
  const isNew = supplier == null;
  const readOnly = isNew ? !perms.create : !perms.edit;
  const initial = React.useMemo(() => initialState(supplier), [supplier]);
  const [state, setState] = React.useState<FormState>(initial);
  const [pending, startTransition] = React.useTransition();
  const patch = (p: Partial<FormState>) => setState((s) => ({ ...s, ...p }));

  const dirty = isNew ? state.ruc !== "" || state.businessName.trim() !== "" : !same(state, initial);
  useUnsavedGuard(dirty && !readOnly);

  const rucLocked = data?.rucLocked ? "Fijo: el proveedor ya tiene cotizaciones u órdenes de compra." : null;

  function save() {
    setFlash(null);
    if (state.ruc !== supplier?.ruc) {
      const check = checkRuc(state.ruc);
      if (!check.ok) return setFlash({ kind: "error", text: check.error });
    }
    if (state.businessName.trim().length < 2) return setFlash({ kind: "error", text: "Ingrese la razón social." });
    const payload: SupplierFormInput = {
      id: supplier?.id ?? null,
      ruc: state.ruc,
      businessName: state.businessName,
      tradeName: state.tradeName,
      address: state.address,
      contactName: state.contactName,
      email: state.email,
      phone: state.phone,
      paymentTerms: state.paymentTerms,
      rating: state.rating === "" ? null : Number(state.rating),
      expectedUpdatedAt: supplier?.updatedAt ?? null,
    };
    startTransition(async () => {
      const res = await saveSupplierAction(payload);
      if (!res.ok) return setFlash({ kind: "error", text: res.error });
      if (isNew && res.id) return router.replace(`/maestros/proveedores/${res.id}?creado=1`);
      setFlash({ kind: "ok", text: res.message });
      router.refresh();
    });
  }

  function toggleActive() {
    if (!supplier) return;
    setFlash(null);
    startTransition(async () => {
      const res = await setSupplierActiveAction({ id: supplier.id, active: !supplier.isActive });
      setFlash(res.ok ? { kind: "ok", text: res.message } : { kind: "error", text: res.error });
      if (res.ok) router.refresh();
    });
  }

  function remove() {
    if (!supplier) return;
    setFlash(null);
    startTransition(async () => {
      const res = await deleteSupplierAction(supplier.id);
      if (!res.ok) return setFlash({ kind: "error", text: res.error });
      router.replace("/maestros/proveedores");
    });
  }

  const grid = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Link href="/maestros/proveedores" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" aria-hidden /> Proveedores
          </Link>
          <h1 className="text-lg font-semibold">{isNew ? "Nuevo proveedor" : initial.businessName}</h1>
          {!isNew && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline" className="font-mono">
                RUC {supplier.ruc}
              </Badge>
              {supplier.isActive ? <Badge variant="success">Activo</Badge> : <Badge variant="secondary">Inactivo</Badge>}
              {readOnly && (
                <Badge variant="secondary">
                  <Lock className="size-3" aria-hidden /> Solo lectura
                </Badge>
              )}
            </div>
          )}
        </div>
        {!isNew && (
          <div className="flex flex-wrap items-center gap-2">
            {perms.edit && (
              <Button type="button" variant="outline" size="sm" onClick={toggleActive} disabled={pending || dirty} title={dirty ? "Guarde o descarte los cambios primero." : undefined}>
                <Power aria-hidden />
                {supplier.isActive ? "Desactivar" : "Activar"}
              </Button>
            )}
            {perms.remove && (
              <ConfirmDelete
                label="Eliminar"
                question="¿Eliminar el proveedor?"
                onConfirm={remove}
                disabled={pending}
                disabledReason={data?.usage.inUse ? "Ya se usa en recursos, precios o compras: desactívelo en su lugar." : undefined}
              />
            )}
          </div>
        )}
      </div>

      <FlashBanner flash={flash} onClose={() => setFlash(null)} />

      {!isNew && !supplier.isActive && (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden /> Inactivo: no se ofrece en recursos ni compras. Lo ya registrado no cambia.
        </p>
      )}

      <form
        className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]"
        onSubmit={(e) => {
          e.preventDefault();
          if (!readOnly) save();
        }}
      >
        <div className="space-y-4">
          <Section title="Datos del proveedor">
            <div className={grid}>
              <RucField value={state.ruc} saved={supplier?.ruc ?? null} onChange={(ruc) => patch({ ruc })} disabled={readOnly} locked={rucLocked} />
              <TextField
                label="Razón social"
                value={state.businessName}
                onChange={(businessName) => patch({ businessName })}
                maxLength={200}
                disabled={readOnly}
                className="sm:col-span-1 lg:col-span-2"
                autoFocus={isNew}
              />
              <TextField label="Nombre comercial" value={state.tradeName} onChange={(tradeName) => patch({ tradeName })} maxLength={120} disabled={readOnly} />
              <TextField
                label="Dirección"
                value={state.address}
                onChange={(address) => patch({ address })}
                maxLength={300}
                disabled={readOnly}
                className="sm:col-span-1 lg:col-span-2"
              />
            </div>
          </Section>

          <Section title="Contacto y condiciones" description="Se proponen al pedir cotizaciones y emitir órdenes de compra.">
            <div className={grid}>
              <TextField label="Contacto" value={state.contactName} onChange={(contactName) => patch({ contactName })} maxLength={120} disabled={readOnly} />
              <TextField label="Correo" type="email" value={state.email} onChange={(email) => patch({ email })} maxLength={120} disabled={readOnly} />
              <TextField label="Teléfono" type="tel" value={state.phone} onChange={(phone) => patch({ phone })} maxLength={40} disabled={readOnly} />
              <TextField
                label="Condición de pago"
                value={state.paymentTerms}
                onChange={(paymentTerms) => patch({ paymentTerms })}
                maxLength={80}
                disabled={readOnly}
                list="payment-terms"
                hint="Elija de la lista o escriba otra."
                className="lg:col-span-2"
              />
              <datalist id="payment-terms">
                {PAYMENT_TERMS.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
              <SelectField
                label="Calificación"
                value={state.rating || null}
                onChange={(v) => patch({ rating: v ?? "" })}
                options={RATING_OPTIONS}
                empty="Sin calificar"
                disabled={readOnly}
                hint="Evaluación interna: calidad, plazo y servicio."
              />
            </div>
          </Section>

          {!readOnly && (
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={pending || !dirty}>
                <Save aria-hidden />
                {pending ? "Guardando…" : isNew ? "Crear proveedor" : "Guardar cambios"}
              </Button>
              {!isNew && dirty && (
                <Button type="button" variant="outline" disabled={pending} onClick={() => setState(initial)}>
                  <RotateCcw aria-hidden /> Descartar
                </Button>
              )}
            </div>
          )}
        </div>

        {data && (
          <aside className="space-y-4">
            <UsageCard usage={data.usage} />
            <PricesCard usage={data.usage} />
          </aside>
        )}
      </form>
    </div>
  );
}

function ResourceLinks({ title, items }: { title: string; items: SupplierPageData["usage"]["materials"] }) {
  if (!items.length) return null;
  return (
    <div className="space-y-1">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      <ul className="space-y-0.5 text-sm">
        {items.map((r) => (
          <li key={r.id} className="flex gap-2">
            <Link href={`/maestros/recursos/${r.id}`} className="font-mono underline-offset-2 hover:underline">
              {r.code}
            </Link>
            <span className={r.isActive ? "truncate" : "truncate text-muted-foreground"} title={r.name}>
              {r.name}
              {!r.isActive && " (inactivo)"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function UsageCard({ usage }: { usage: SupplierPageData["usage"] }) {
  const counts = [
    [usage.supplierQuotes, "cotización de compra", "cotizaciones de compra"],
    [usage.purchaseOrders, "orden de compra", "órdenes de compra"],
  ] as const;
  const used = counts.filter(([n]) => n > 0);
  return (
    <section className="space-y-3 rounded-lg border p-4">
      <h2 className="text-sm font-semibold">Uso</h2>
      {!usage.inUse && <p className="text-sm text-muted-foreground">Aún no se usa en recursos, precios ni compras.</p>}
      <ResourceLinks title="Proveedor sugerido de" items={usage.materials} />
      <ResourceLinks title="Subcontratos" items={usage.subcontracts} />
      {used.length > 0 && (
        <ul className="space-y-0.5 text-sm">
          {used.map(([n, one, many]) => (
            <li key={many}>
              <span className="font-mono tabular-nums">{n}</span> {n === 1 ? one : many}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PricesCard({ usage }: { usage: SupplierPageData["usage"] }) {
  if (!usage.prices.length) return null;
  return (
    <section className="space-y-2 rounded-lg border p-4">
      <h2 className="text-sm font-semibold">Precios registrados</h2>
      <ol className="space-y-2 text-sm">
        {usage.prices.map((p) => (
          <li key={p.id} className="border-b pb-2 last:border-0 last:pb-0">
            <div className="flex justify-between gap-2">
              <Link href={`/maestros/recursos/${p.resource.id}`} className="truncate underline-offset-2 hover:underline" title={p.resource.name}>
                <span className="font-mono">{p.resource.code}</span> {p.resource.name}
              </Link>
              <span className="whitespace-nowrap font-mono tabular-nums">{fmt.currency(p.baseCost, p.currency)}</span>
            </div>
            <div className="text-xs text-muted-foreground">
              {fmt.dateTime(p.validFrom)} · {PRICE_SOURCE_LABEL[p.source] ?? p.source}
              {p.reference && ` · ${p.reference}`}
            </div>
          </li>
        ))}
      </ol>
      {usage.priceHistory > usage.prices.length && (
        <p className="text-xs text-muted-foreground">
          Últimos {usage.prices.length} de {usage.priceHistory}.
        </p>
      )}
    </section>
  );
}
