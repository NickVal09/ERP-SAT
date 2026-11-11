"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Info, Lock, Mail, Pencil, Phone, Plus, Power, RotateCcw, Save, X } from "lucide-react";
import { deleteClientAction, deleteContactAction, saveClientAction, saveContactAction, setClientActiveAction } from "@/app/(erp)/maestros/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CLIENT_SECTORS, STATUS_LABEL } from "@/lib/labels";
import { checkRuc } from "@/lib/masters/ruc";
import { fmt } from "@/lib/utils";
import type { ClientFormInput, ContactFormInput } from "@/lib/validation/parties";
import type { ClientPageData } from "@/server/masters/parties.queries";
import { FlashBanner, Section, TextField, type Flash } from "./form-parts";
import { ConfirmDelete, RucField, useClearCreatedFlag, useUnsavedGuard } from "./party-parts";

type Perms = ClientPageData["perms"];
type FormState = { ruc: string; businessName: string; tradeName: string; address: string; sector: string };

const initialState = (c: ClientPageData["client"] | null): FormState => ({
  ruc: c?.ruc ?? "",
  businessName: c?.businessName ?? "",
  tradeName: c?.tradeName ?? "",
  address: c?.address ?? "",
  sector: c?.sector ?? "",
});

const same = (a: FormState, b: FormState) => (Object.keys(a) as (keyof FormState)[]).every((k) => a[k].trim() === b[k].trim());

/**
 * Ficha de un cliente: datos que imprime el FCC, contactos y cotizaciones.
 * El formulario se vuelve a montar cuando el servidor devuelve una versión nueva.
 */
export function ClientEditor({ data, perms, initialMessage }: { data: ClientPageData | null; perms: Perms; initialMessage?: string | null }) {
  const [flash, setFlash] = React.useState<Flash>(initialMessage ? { kind: "ok", text: initialMessage } : null);
  useClearCreatedFlag(!!initialMessage);
  return <ClientForm key={data?.client.updatedAt ?? "nuevo"} data={data} perms={perms} flash={flash} setFlash={setFlash} />;
}

function ClientForm({ data, perms, flash, setFlash }: { data: ClientPageData | null; perms: Perms; flash: Flash; setFlash: (f: Flash) => void }) {
  const router = useRouter();
  const client = data?.client ?? null;
  const isNew = client == null;
  const readOnly = isNew ? !perms.create : !perms.edit;
  const initial = React.useMemo(() => initialState(client), [client]);
  const [state, setState] = React.useState<FormState>(initial);
  const [pending, startTransition] = React.useTransition();
  const patch = (p: Partial<FormState>) => setState((s) => ({ ...s, ...p }));

  const dirty = isNew ? state.ruc !== "" || state.businessName.trim() !== "" : !same(state, initial);
  useUnsavedGuard(dirty && !readOnly);

  const rucLocked = data?.rucLocked ? "Fijo: el cliente ya tiene cotizaciones emitidas. Si es otra empresa, regístrela como cliente nuevo." : null;

  function save() {
    setFlash(null);
    if (state.ruc !== client?.ruc) {
      const check = checkRuc(state.ruc);
      if (!check.ok) return setFlash({ kind: "error", text: check.error });
    }
    if (state.businessName.trim().length < 2) return setFlash({ kind: "error", text: "Ingrese la razón social." });
    const payload: ClientFormInput = {
      id: client?.id ?? null,
      ruc: state.ruc,
      businessName: state.businessName,
      tradeName: state.tradeName,
      address: state.address,
      sector: state.sector,
      expectedUpdatedAt: client?.updatedAt ?? null,
    };
    startTransition(async () => {
      const res = await saveClientAction(payload);
      if (!res.ok) return setFlash({ kind: "error", text: res.error });
      if (isNew && res.id) return router.replace(`/maestros/clientes/${res.id}?creado=1`);
      setFlash({ kind: "ok", text: res.message });
      router.refresh();
    });
  }

  function toggleActive() {
    if (!client) return;
    setFlash(null);
    startTransition(async () => {
      const res = await setClientActiveAction({ id: client.id, active: !client.isActive });
      setFlash(res.ok ? { kind: "ok", text: res.message } : { kind: "error", text: res.error });
      if (res.ok) router.refresh();
    });
  }

  function remove() {
    if (!client) return;
    setFlash(null);
    startTransition(async () => {
      const res = await deleteClientAction(client.id);
      if (!res.ok) return setFlash({ kind: "error", text: res.error });
      router.replace("/maestros/clientes");
    });
  }

  const hasQuotes = (data?.quotes.length ?? 0) > 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Link href="/maestros/clientes" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" aria-hidden /> Clientes
          </Link>
          <h1 className="text-lg font-semibold">{isNew ? "Nuevo cliente" : initial.businessName}</h1>
          {!isNew && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline" className="font-mono">
                RUC {client.ruc}
              </Badge>
              {client.isActive ? <Badge variant="success">Activo</Badge> : <Badge variant="secondary">Inactivo</Badge>}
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
                {client.isActive ? "Desactivar" : "Activar"}
              </Button>
            )}
            {perms.remove && (
              <ConfirmDelete
                label="Eliminar"
                question="¿Eliminar el cliente y sus contactos?"
                onConfirm={remove}
                disabled={pending}
                disabledReason={hasQuotes ? "Tiene cotizaciones: desactívelo en su lugar." : undefined}
              />
            )}
          </div>
        )}
      </div>

      <FlashBanner flash={flash} onClose={() => setFlash(null)} />

      {!isNew && !client.isActive && (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden /> Inactivo: no se ofrece al crear cotizaciones. Las existentes no cambian.
        </p>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!readOnly) save();
            }}
          >
            <Section title="Datos del cliente" description="La razón social, el RUC y la dirección se imprimen en el FCC.">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <RucField value={state.ruc} saved={client?.ruc ?? null} onChange={(ruc) => patch({ ruc })} disabled={readOnly} locked={rucLocked} />
                <TextField
                  label="Razón social"
                  value={state.businessName}
                  onChange={(businessName) => patch({ businessName })}
                  maxLength={200}
                  disabled={readOnly}
                  className="sm:col-span-1 lg:col-span-2"
                  placeholder="Agroindustrial del Norte S.A.C."
                  autoFocus={isNew}
                />
                <TextField label="Nombre comercial" value={state.tradeName} onChange={(tradeName) => patch({ tradeName })} maxLength={120} disabled={readOnly} />
                <TextField
                  label="Sector"
                  value={state.sector}
                  onChange={(sector) => patch({ sector })}
                  maxLength={60}
                  disabled={readOnly}
                  list="client-sectors"
                  hint="Elija de la lista o escriba otro."
                />
                <datalist id="client-sectors">
                  {CLIENT_SECTORS.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
                <TextField
                  label="Dirección fiscal"
                  value={state.address}
                  onChange={(address) => patch({ address })}
                  maxLength={300}
                  disabled={readOnly}
                  className="sm:col-span-2 lg:col-span-3"
                  placeholder="Av., número, distrito, provincia, departamento"
                />
              </div>
              {!readOnly && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button type="submit" disabled={pending || !dirty}>
                    <Save aria-hidden />
                    {pending ? "Guardando…" : isNew ? "Crear cliente" : "Guardar cambios"}
                  </Button>
                  {!isNew && dirty && (
                    <Button type="button" variant="outline" disabled={pending} onClick={() => setState(initial)}>
                      <RotateCcw aria-hidden /> Descartar
                    </Button>
                  )}
                </div>
              )}
            </Section>
          </form>

          {data ? (
            <ContactsCard clientId={data.client.id} contacts={data.contacts} canEdit={perms.edit} setFlash={setFlash} />
          ) : (
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden /> Después de crear el cliente podrá agregar sus contactos.
            </p>
          )}
        </div>

        {data && (
          <aside className="space-y-4">
            <SummaryCard stats={data.stats} />
            <QuotesCard quotes={data.quotes} />
          </aside>
        )}
      </div>
    </div>
  );
}

// --- Contactos -----------------------------------------------------------------------------

type Contact = ClientPageData["contacts"][number];
type ContactDraft = { id: string | null; name: string; position: string; email: string; phone: string };
const emptyDraft: ContactDraft = { id: null, name: "", position: "", email: "", phone: "" };

function ContactsCard({ clientId, contacts, canEdit, setFlash }: { clientId: string; contacts: Contact[]; canEdit: boolean; setFlash: (f: Flash) => void }) {
  const router = useRouter();
  const [draft, setDraft] = React.useState<ContactDraft | null>(null);
  const [pending, startTransition] = React.useTransition();
  useUnsavedGuard(draft != null && draft.name.trim() !== "");

  function save() {
    if (!draft) return;
    setFlash(null);
    if (draft.name.trim().length < 2) return setFlash({ kind: "error", text: "Ingrese el nombre del contacto." });
    const payload: ContactFormInput = { ...draft, clientId };
    startTransition(async () => {
      const res = await saveContactAction(payload);
      setFlash(res.ok ? { kind: "ok", text: res.message } : { kind: "error", text: res.error });
      if (res.ok) {
        setDraft(null);
        router.refresh();
      }
    });
  }

  function remove(c: Contact) {
    setFlash(null);
    startTransition(async () => {
      const res = await deleteContactAction({ id: c.id, clientId });
      setFlash(res.ok ? { kind: "ok", text: res.message } : { kind: "error", text: res.error });
      if (res.ok) router.refresh();
    });
  }

  const editor = (d: ContactDraft) => (
    <form
      className="space-y-3 rounded-md border bg-muted/40 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Nombre" value={d.name} onChange={(name) => setDraft({ ...d, name })} maxLength={120} autoFocus />
        <TextField label="Cargo" value={d.position} onChange={(position) => setDraft({ ...d, position })} maxLength={80} placeholder="Jefe de mantenimiento" />
        <TextField label="Correo" type="email" value={d.email} onChange={(email) => setDraft({ ...d, email })} maxLength={120} />
        <TextField label="Teléfono" type="tel" value={d.phone} onChange={(phone) => setDraft({ ...d, phone })} maxLength={40} />
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          <Save aria-hidden /> {pending ? "Guardando…" : d.id ? "Guardar contacto" : "Agregar contacto"}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setDraft(null)}>
          <X aria-hidden /> Cancelar
        </Button>
      </div>
    </form>
  );

  return (
    <Section
      title="Contactos"
      description="A quién se dirige la cotización; el FCC imprime el nombre y el cargo."
      actions={
        canEdit &&
        draft?.id !== null && (
          <Button type="button" size="sm" variant="outline" onClick={() => setDraft(emptyDraft)} disabled={pending}>
            <Plus aria-hidden /> Agregar
          </Button>
        )
      }
    >
      {draft?.id === null && editor(draft)}
      {contacts.length === 0 && draft?.id !== null ? (
        <p className="text-sm text-muted-foreground">Sin contactos registrados.</p>
      ) : (
        <ul className="divide-y">
          {contacts.map((c) =>
            draft?.id === c.id ? (
              <li key={c.id} className="py-2">
                {editor(draft)}
              </li>
            ) : (
              <li key={c.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="font-medium">
                    {c.name}
                    {c.position && <span className="font-normal text-muted-foreground"> · {c.position}</span>}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                    {c.email && (
                      <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 hover:text-foreground hover:underline">
                        <Mail className="size-3" aria-hidden /> {c.email}
                      </a>
                    )}
                    {c.phone && (
                      <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1 hover:text-foreground hover:underline">
                        <Phone className="size-3" aria-hidden /> {c.phone}
                      </a>
                    )}
                    {c.quotes > 0 && <span>{c.quotes === 1 ? "en 1 cotización" : `en ${c.quotes} cotizaciones`}</span>}
                  </div>
                </div>
                {canEdit && (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Editar ${c.name}`}
                      title="Editar"
                      disabled={pending}
                      onClick={() => setDraft({ id: c.id, name: c.name, position: c.position ?? "", email: c.email ?? "", phone: c.phone ?? "" })}
                    >
                      <Pencil aria-hidden />
                    </Button>
                    <ConfirmDelete
                      size="icon"
                      label={`Eliminar ${c.name}`}
                      question="¿Eliminar?"
                      onConfirm={() => remove(c)}
                      disabled={pending}
                      disabledReason={c.quotes > 0 ? "Lo citan cotizaciones: puede actualizar sus datos, pero no eliminarlo." : undefined}
                    />
                  </div>
                )}
              </li>
            ),
          )}
        </ul>
      )}
    </Section>
  );
}

// --- Resumen y cotizaciones ---------------------------------------------------------------

function SummaryCard({ stats }: { stats: ClientPageData["stats"] }) {
  const items: [string, string][] = [
    ["Cotizaciones", String(stats.quotes)],
    ["Adjudicadas", String(stats.won)],
    ["Última cotización", stats.lastQuoteDate ? fmt.date(stats.lastQuoteDate) : "—"],
  ];
  return (
    <section className="rounded-lg border p-4">
      <dl className="grid grid-cols-3 gap-2 text-center">
        {items.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function QuotesCard({ quotes }: { quotes: ClientPageData["quotes"] }) {
  return (
    <section className="space-y-2 rounded-lg border p-4">
      <h2 className="text-sm font-semibold">Cotizaciones</h2>
      {quotes.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aún no tiene cotizaciones.</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {quotes.map((q) => (
            <li key={q.id} className="border-b pb-2 last:border-0 last:pb-0">
              <div className="flex items-center justify-between gap-2">
                <Link href={`/cotizaciones/${q.id}/presupuesto`} className="font-mono underline-offset-2 hover:underline">
                  {q.code} Rev {q.revision}
                </Link>
                <Badge variant="outline">{STATUS_LABEL[q.status]}</Badge>
              </div>
              <div className="truncate text-xs" title={q.title}>
                {q.title}
              </div>
              <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {fmt.date(q.quoteDate)}
                  {q.contact && ` · ${q.contact}`}
                  {q.revisions > 1 && ` · ${q.revisions} revisiones`}
                </span>
                <span className="whitespace-nowrap font-mono tabular-nums">{fmt.currency(q.total, q.currency)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
