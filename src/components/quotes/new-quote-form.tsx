"use client";

/**
 * Formulario «Nueva cotización» (cotización rápida a precio unitario directo).
 *
 *   Datos generales → Ítems / partidas (autonumerados) → Totales y condiciones
 *
 * Los totales se calculan en vivo con el mismo motor que usa el servidor
 * (`calculateQuote`); al crear, el servidor valida, renumera y recalcula todo.
 * Luego la cotización se sigue editando en el editor de presupuesto (donde cada
 * partida puede pasar de precio directo a APU).
 */
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, FilePlus2, FolderPlus, ListTree, Loader2, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumericCell } from "@/components/budget/numeric-cell";
import { FlashBanner, Labeled, Section, selectClass, textareaClass, TextField, type Flash } from "@/components/masters/form-parts";
import { RucField, useUnsavedGuard } from "@/components/masters/party-parts";
import { calculateQuote } from "@/lib/engine/apu-engine";
import { CURRENCY_LABEL, DISCIPLINE_LABEL, PAYMENT_TERMS } from "@/lib/labels";
import { DEFAULT_IGV_RATE, draftToWbs, endDateFor, numberDraftRows, quickMarkup, type DraftKind, type DraftRow } from "@/lib/quotes/new-quote";
import { cn, fmt, uid } from "@/lib/utils";
import type { NewQuoteInput } from "@/lib/validation/new-quote";
import type { CreateQuoteResult } from "@/server/quotes/quote-create.service";
import type { NewQuoteFormData } from "@/server/quotes/quote-create.queries";

type Currency = "PEN" | "USD";
type Discipline = NewQuoteInput["discipline"];

const NEW_CLIENT = "__nuevo__";
const VALIDITY_PRESETS = [15, 30] as const;
const DISCIPLINES = Object.keys(DISCIPLINE_LABEL) as Discipline[];

const newRow = (kind: DraftKind): DraftRow => ({
  id: uid("it"),
  kind,
  description: "",
  unit: kind === "PARTIDA" ? "und" : null,
  quantity: kind === "PARTIDA" ? 1 : 0,
  unitPrice: 0,
});

export function NewQuoteForm({ data, action }: { data: NewQuoteFormData; action: (input: NewQuoteInput) => Promise<CreateQuoteResult> }) {
  const router = useRouter();
  const [isPending, startTransition] = React.useTransition();
  const [flash, setFlash] = React.useState<Flash>(null);
  const [issues, setIssues] = React.useState<string[]>([]);
  const [tried, setTried] = React.useState(false);
  const [done, setDone] = React.useState(false);

  // Datos generales
  const [code, setCode] = React.useState(data.suggestedCode);
  const [quoteDate, setQuoteDate] = React.useState(data.today);
  const [validityDays, setValidityDays] = React.useState<number>(15);
  const [clientId, setClientId] = React.useState<string>("");
  const [newRuc, setNewRuc] = React.useState("");
  const [newName, setNewName] = React.useState("");
  const [contactId, setContactId] = React.useState<string>("");
  const [title, setTitle] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [discipline, setDiscipline] = React.useState<Discipline>("GENERAL");
  const [currency, setCurrency] = React.useState<Currency>("USD");
  const [exchangeRate, setExchangeRate] = React.useState<number | null>(null);
  const [executionDays, setExecutionDays] = React.useState<number | null>(null);
  const [startDate, setStartDate] = React.useState("");
  const [ownerId, setOwnerId] = React.useState(data.currentUserId);

  // Ítems, impuestos y condiciones
  const [items, setItems] = React.useState<DraftRow[]>(() => [newRow("PARTIDA")]);
  const [applyIgv, setApplyIgv] = React.useState(true);
  const [igvRate, setIgvRate] = React.useState(DEFAULT_IGV_RATE);
  const [scope, setScope] = React.useState("");
  const [paymentTerms, setPaymentTerms] = React.useState("");
  const [exclusions, setExclusions] = React.useState("");
  const [notes, setNotes] = React.useState("");

  const isNewClient = clientId === NEW_CLIENT;
  const client = data.clients.find((c) => c.id === clientId) ?? null;
  const touched = title !== "" || clientId !== "" || items.some((r) => r.description !== "" || r.unitPrice > 0);
  useUnsavedGuard(touched && !done);

  // Numeración y totales en vivo (mismo motor que el servidor)
  const numbered = React.useMemo(() => numberDraftRows(items), [items]);
  const calc = React.useMemo(
    () =>
      calculateQuote({
        method: "SAT_APU",
        currency,
        exchangeRate: currency === "USD" ? exchangeRate : null,
        dailyHours: 8,
        startDate: null,
        endDate: null,
        wbs: draftToWbs(numbered.rows, currency === "USD" ? (exchangeRate ?? 1) : 1),
        overheadItems: [],
        markup: quickMarkup(applyIgv, igvRate),
        supervisionAllocation: "GASTOS_GENERALES",
      }),
    [numbered.rows, applyIgv, igvRate, currency, exchangeRate],
  );
  // Precio de oferta (moneda de la cotización): el costo en S/ convertido con el TC
  const totals = new Map(calc.rows.map((r) => [r.id, r.totalWithSupervision] as const));
  const s = calc.summary;
  const money = (n: number) => fmt.currency(n, currency);
  const partidas = numbered.rows.filter((r) => r.itemType === "PARTIDA").length;
  const hasTitle = items.some((r) => r.kind === "TITULO");
  const endDate = startDate && executionDays ? endDateFor(startDate, executionDays) : null;

  const updateRow = (id: string, patch: Partial<DraftRow>) => setItems((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const moveRow = (index: number, dir: -1 | 1) =>
    setItems((rows) => {
      const j = index + dir;
      if (j < 0 || j >= rows.length) return rows;
      const next = [...rows];
      [next[index], next[j]] = [next[j]!, next[index]!];
      return next;
    });
  const removeRow = (id: string) => setItems((rows) => rows.filter((r) => r.id !== id));
  const addRow = (kind: DraftKind) => {
    const row = newRow(kind);
    setItems((rows) => [...rows, row]);
    // Foco en la descripción de la fila nueva
    requestAnimationFrame(() => document.getElementById(`desc-${row.id}`)?.focus());
  };

  // Validación rápida en el navegador (el servidor vuelve a validar todo)
  const problems = [
    !code.trim() && "Ingrese el código.",
    !clientId && "Seleccione el cliente.",
    isNewClient && newRuc.length !== 11 && "El RUC del cliente nuevo tiene 11 dígitos.",
    isNewClient && newName.trim().length < 2 && "Ingrese la razón social del cliente nuevo.",
    title.trim().length < 3 && "Ingrese el nombre del proyecto.",
    partidas === 0 && "Agregue al menos una partida.",
    items.some((r) => !r.description.trim()) && "Hay ítems sin descripción.",
    numbered.error,
  ].filter((x): x is string => typeof x === "string");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    setFlash(null);
    setIssues([]);
    if (problems.length) {
      setFlash({ kind: "error", text: problems[0]! });
      setIssues(problems.slice(1));
      return;
    }
    const input: NewQuoteInput = {
      code,
      title,
      client: isNewClient ? { mode: "new", ruc: newRuc, businessName: newName } : { mode: "existing", id: clientId },
      contactId: !isNewClient && contactId ? contactId : null,
      location,
      discipline,
      quoteDate,
      validityDays,
      currency,
      exchangeRate: currency === "USD" ? exchangeRate : null,
      executionDays,
      startDate: startDate || null,
      ownerId,
      applyIgv,
      igvRate,
      items: items.map((r) => ({ ...r, unit: r.kind === "PARTIDA" ? r.unit : null })),
      scope,
      paymentTerms,
      exclusions,
      notes,
    };
    startTransition(async () => {
      const res = await action(input);
      if (res.ok) {
        setDone(true);
        router.push(`/cotizaciones/${res.id}?creada=1`);
      } else {
        setFlash({ kind: "error", text: res.error });
        setIssues((res.issues ?? []).filter((i) => i !== res.error));
      }
    });
  };

  const descError = (r: DraftRow) => tried && !r.description.trim();

  return (
    <form onSubmit={submit} className="mx-auto max-w-6xl space-y-4 pb-24" noValidate>
      <header className="flex flex-wrap items-end justify-between gap-3 border-b pb-3">
        <div>
          <p className="text-xs text-muted-foreground">
            <Link href="/cotizaciones" className="hover:underline">
              Cotizaciones
            </Link>{" "}
            / Nueva
          </p>
          <h1 className="text-xl font-semibold">Nueva cotización</h1>
          <p className="text-sm text-muted-foreground">Cotización a precio unitario directo. Luego puede sustentar cada partida con su APU en el editor de presupuesto.</p>
        </div>
        <Badge variant="outline" className="font-mono">
          {code || "—"} · Rev A · Borrador
        </Badge>
      </header>

      {/* 1. Datos generales */}
      <Section title="Datos generales">
        <div className="grid gap-3 md:grid-cols-6">
          <TextField
            className="md:col-span-2"
            label="Código"
            value={code}
            onChange={(v) => setCode(v.toUpperCase().replace(/\s/g, ""))}
            mono
            maxLength={30}
            hint="Correlativo sugerido; puede editarlo."
            error={tried && !code.trim() ? "Ingrese el código." : null}
          />
          <Labeled id="nq-date" label="Fecha de emisión" className="md:col-span-2">
            <Input id="nq-date" type="date" value={quoteDate} onChange={(e) => setQuoteDate(e.target.value || data.today)} />
          </Labeled>
          <Labeled id="nq-validity" label="Validez de la oferta" className="md:col-span-2" hint={`Hasta el ${fmt.date(endDateFor(quoteDate, validityDays + 1))}`}>
            <div className="flex gap-1.5">
              {VALIDITY_PRESETS.map((d) => (
                <Segment key={d} active={validityDays === d} onClick={() => setValidityDays(d)}>
                  {d} días
                </Segment>
              ))}
              <Input
                id="nq-validity"
                type="number"
                min={1}
                max={365}
                aria-label="Otra validez en días"
                value={validityDays}
                onChange={(e) => setValidityDays(Math.max(1, Math.min(365, Math.trunc(Number(e.target.value) || 1))))}
                className="w-20 tabular-nums"
              />
            </div>
          </Labeled>

          <Labeled
            id="nq-client"
            label="Cliente"
            className="md:col-span-3"
            error={tried && !clientId ? "Seleccione el cliente." : null}
            hint={client ? `RUC ${client.ruc}` : data.clients.length === 0 ? "Aún no hay clientes: registre uno nuevo." : null}
          >
            <select
              id="nq-client"
              className={selectClass}
              value={clientId}
              onChange={(e) => {
                setClientId(e.target.value);
                setContactId("");
              }}
            >
              <option value="">Seleccione…</option>
              {data.clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.businessName}
                  {c.tradeName ? ` (${c.tradeName})` : ""}
                </option>
              ))}
              {data.canCreateClient && <option value={NEW_CLIENT}>＋ Registrar cliente nuevo…</option>}
            </select>
          </Labeled>
          <Labeled id="nq-contact" label="Contacto (opcional)" className="md:col-span-3">
            <select
              id="nq-contact"
              className={selectClass}
              value={contactId}
              disabled={!client || client.contacts.length === 0}
              onChange={(e) => setContactId(e.target.value)}
            >
              <option value="">{client && client.contacts.length === 0 ? "El cliente no tiene contactos" : "Sin contacto"}</option>
              {client?.contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.position ? ` — ${c.position}` : ""}
                </option>
              ))}
            </select>
          </Labeled>

          {isNewClient && (
            <div className="grid gap-3 rounded-md border border-dashed border-brand-blue/40 bg-accent/40 p-3 md:col-span-6 md:grid-cols-[14rem_1fr]">
              <RucField value={newRuc} saved={null} onChange={setNewRuc} />
              <TextField
                label="Razón social"
                value={newName}
                onChange={setNewName}
                maxLength={200}
                placeholder="GAT FERTILIZANTES S.A.C."
                hint="Se registra en Maestros › Clientes al crear la cotización; allí puede completar su ficha y contactos."
              />
            </div>
          )}

          <TextField
            className="md:col-span-4"
            label="Proyecto / servicio"
            value={title}
            onChange={setTitle}
            maxLength={300}
            placeholder="Ej.: Mantenimiento de tablero general de distribución"
            error={tried && title.trim().length < 3 ? "Ingrese el nombre del proyecto." : null}
          />
          <TextField className="md:col-span-2" label="Lugar de ejecución" value={location} onChange={setLocation} maxLength={200} placeholder="Ej.: Planta Pacasmayo" />

          <Labeled id="nq-currency" label="Moneda" className="md:col-span-2">
            <div className="flex gap-1.5">
              {(["USD", "PEN"] as const).map((c) => (
                <Segment key={c} active={currency === c} onClick={() => setCurrency(c)} title={CURRENCY_LABEL[c]}>
                  {c === "USD" ? "US$ Dólares" : "S/ Soles"}
                </Segment>
              ))}
            </div>
          </Labeled>
          <Labeled id="nq-fx" label="Tipo de cambio" className="md:col-span-1" hint={currency === "USD" ? "S/ por US$ (obligatorio)" : "Solo en dólares"}>
            <span className={cn("block rounded-md border bg-background", currency !== "USD" && "opacity-50")}>
              <NumericCell
                aria-label="Tipo de cambio"
                value={currency === "USD" ? exchangeRate : null}
                decimals={4}
                min={0}
                readOnly={currency !== "USD"}
                className="h-8"
                onCommit={(v) => setExchangeRate(v > 0 ? v : null)}
              />
            </span>
          </Labeled>
          <Labeled id="nq-disc" label="Disciplina" className="md:col-span-1">
            <select id="nq-disc" className={selectClass} value={discipline} onChange={(e) => setDiscipline(e.target.value as Discipline)}>
              {DISCIPLINES.map((d) => (
                <option key={d} value={d}>
                  {DISCIPLINE_LABEL[d]}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled id="nq-owner" label="Responsable" className="md:col-span-2">
            <select id="nq-owner" className={selectClass} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
              {data.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                  {u.jobTitle ? ` — ${u.jobTitle}` : ""}
                  {u.id === data.currentUserId ? " (usted)" : ""}
                </option>
              ))}
            </select>
          </Labeled>

          <Labeled
            id="nq-days"
            label="Plazo de ejecución"
            className="md:col-span-2"
            error={tried && startDate && !executionDays ? "Indique el plazo." : null}
            hint="Días calendario"
          >
            <Input
              id="nq-days"
              type="number"
              min={1}
              max={3650}
              placeholder="Ej.: 30"
              value={executionDays ?? ""}
              onChange={(e) => setExecutionDays(e.target.value === "" ? null : Math.max(1, Math.min(3650, Math.trunc(Number(e.target.value)) || 1)))}
              className="tabular-nums"
            />
          </Labeled>
          <Labeled id="nq-start" label="Inicio previsto (opcional)" className="md:col-span-2" hint={endDate ? `Término: ${fmt.date(endDate)}` : "Con el plazo, calcula la fecha de término"}>
            <Input id="nq-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Labeled>
        </div>
      </Section>

      {/* 2. Ítems / partidas */}
      <Section
        title="Ítems / partidas"
        description="El ítem se numera solo según el orden: títulos y subtítulos agrupan; cada partida lleva unidad, cantidad y precio unitario."
        actions={
          <span className="text-xs text-muted-foreground">
            {partidas} partida{partidas === 1 ? "" : "s"}
          </span>
        }
      >
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full min-w-[820px] border-collapse text-sm" style={{ tableLayout: "fixed" }}>
            <colgroup>
              <col style={{ width: 92 }} />
              <col />
              <col style={{ width: 96 }} />
              <col style={{ width: 112 }} />
              <col style={{ width: 128 }} />
              <col style={{ width: 136 }} />
              <col style={{ width: 96 }} />
            </colgroup>
            <thead className="bg-brand-navy text-left text-xs uppercase tracking-wide text-white">
              <tr>
                <th className="px-2 py-2 font-medium">Ítem</th>
                <th className="px-2 py-2 font-medium">Descripción de actividad</th>
                <th className="px-2 py-2 font-medium">Unidad</th>
                <th className="px-2 py-2 text-right font-medium">Cantidad</th>
                <th className="px-2 py-2 text-right font-medium">P.U. ({currency === "USD" ? "US$" : "S/"})</th>
                <th className="px-2 py-2 text-right font-medium">Subtotal</th>
                <th className="px-2 py-2">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {numbered.rows.map((r, i) => {
                const isGroup = r.itemType === "TITULO";
                return (
                  <tr key={r.id} className={cn("group border-b last:border-0", isGroup ? "bg-muted/60" : "hover:bg-accent/40")}>
                    <td className="px-2 py-1 font-mono text-xs" style={{ paddingLeft: 8 + r.level * 10 }}>
                      {r.code}
                    </td>
                    <td className="px-1 py-1">
                      <input
                        id={`desc-${r.id}`}
                        aria-label={`Descripción del ítem ${r.code}`}
                        aria-invalid={descError(r) || undefined}
                        value={r.description}
                        maxLength={500}
                        placeholder={isGroup ? (r.kind === "TITULO" ? "Título (ej. Obras eléctricas)" : "Subtítulo") : "Descripción de la actividad"}
                        onChange={(e) => updateRow(r.id, { description: e.target.value })}
                        className={cn(
                          "h-8 w-full rounded-sm border border-transparent bg-transparent px-2 outline-none hover:border-input focus:border-ring focus:bg-background focus:ring-1 focus:ring-ring",
                          isGroup && "font-semibold uppercase tracking-wide text-brand-navy",
                          descError(r) && "border-destructive",
                        )}
                        style={{ paddingLeft: 8 + (isGroup ? 0 : r.level * 6) }}
                      />
                    </td>
                    {isGroup ? (
                      <td colSpan={3} className="px-2 text-xs text-muted-foreground">
                        {r.kind === "TITULO" ? "Título" : "Subtítulo"}
                      </td>
                    ) : (
                      <>
                        <td className="px-1">
                          <select
                            aria-label={`Unidad del ítem ${r.code}`}
                            className="h-8 w-full rounded-sm border border-input bg-background px-1 text-sm"
                            value={r.unit ?? ""}
                            onChange={(e) => updateRow(r.id, { unit: e.target.value || null })}
                          >
                            {data.units.map((u) => (
                              <option key={u.code} value={u.code} title={u.name}>
                                {u.code}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-1">
                          <span className="block rounded-sm border border-input bg-background">
                            <NumericCell aria-label={`Cantidad del ítem ${r.code}`} value={r.quantity} min={0} onCommit={(quantity) => updateRow(r.id, { quantity })} />
                          </span>
                        </td>
                        <td className="px-1">
                          <span className="block rounded-sm border border-input bg-background">
                            <NumericCell aria-label={`Precio unitario del ítem ${r.code}`} value={r.unitPrice} min={0} onCommit={(unitPrice) => updateRow(r.id, { unitPrice })} />
                          </span>
                        </td>
                      </>
                    )}
                    <td className={cn("px-2 text-right font-mono tabular-nums", isGroup && "font-semibold")}>{fmt.money(totals.get(r.id) ?? 0)}</td>
                    <td className="px-1">
                      <div className="flex justify-end gap-0.5">
                        <Button type="button" variant="ghost" size="icon" className="h-7 w-7" title="Subir" disabled={i === 0} onClick={() => moveRow(i, -1)}>
                          <ArrowUp />
                        </Button>
                        <Button type="button" variant="ghost" size="icon" className="h-7 w-7" title="Bajar" disabled={i === items.length - 1} onClick={() => moveRow(i, 1)}>
                          <ArrowDown />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive"
                          title="Eliminar ítem"
                          disabled={items.length === 1}
                          onClick={() => removeRow(r.id)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="brand" size="sm" onClick={() => addRow("PARTIDA")}>
            <Plus /> Agregar ítem / partida
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => addRow("TITULO")}>
            <FolderPlus /> Título
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={!hasTitle} title={hasTitle ? undefined : "Agregue primero un título"} onClick={() => addRow("SUBTITULO")}>
            <ListTree /> Subtítulo
          </Button>
          {numbered.error && <span className="text-xs text-destructive">{numbered.error}</span>}
        </div>
      </Section>

      {/* 3. Totales y condiciones */}
      <Section title="Totales y condiciones">
        <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
          <div className="grid gap-3 md:grid-cols-2">
            <Labeled id="nq-scope" label="Alcance (opcional)" className="md:col-span-2">
              <textarea
                id="nq-scope"
                rows={3}
                className={textareaClass}
                value={scope}
                maxLength={8000}
                onChange={(e) => setScope(e.target.value)}
                placeholder="Qué incluye el servicio. Una línea por punto; empiece con «-» para viñetas."
              />
            </Labeled>
            <Labeled id="nq-pay" label="Condiciones de pago" className="md:col-span-2">
              <Input id="nq-pay" list="nq-pay-options" value={paymentTerms} maxLength={1000} onChange={(e) => setPaymentTerms(e.target.value)} placeholder="Ej.: 50 % de adelanto y saldo contra entrega" />
              <datalist id="nq-pay-options">
                {PAYMENT_TERMS.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </Labeled>
            <Labeled id="nq-excl" label="Exclusiones">
              <textarea
                id="nq-excl"
                rows={4}
                className={textareaClass}
                value={exclusions}
                maxLength={4000}
                onChange={(e) => setExclusions(e.target.value)}
                placeholder="Lo que no incluye la propuesta (obras civiles, permisos…)."
              />
            </Labeled>
            <Labeled id="nq-notes" label="Notas / observaciones">
              <textarea id="nq-notes" rows={4} className={textareaClass} value={notes} maxLength={4000} onChange={(e) => setNotes(e.target.value)} placeholder="Otras condiciones." />
            </Labeled>
          </div>

          <aside aria-label="Totales" className="h-fit space-y-2 rounded-lg border bg-card p-4">
            <TotalLine label="Subtotal" value={money(s.subtotal)} />
            <div className="flex items-center justify-between gap-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" className="accent-brand-blue" checked={applyIgv} onChange={(e) => setApplyIgv(e.target.checked)} />
                IGV
              </label>
              <span className={cn("w-20 rounded-md border", !applyIgv && "opacity-50")}>
                <NumericCell aria-label="Tasa de IGV" value={igvRate} percent decimals={2} min={0} readOnly={!applyIgv} className="h-7 text-xs" onCommit={(v) => setIgvRate(Math.min(1, v))} />
              </span>
              <span className="ml-auto font-mono tabular-nums">{money(s.tax)}</span>
            </div>
            <div className="flex items-baseline justify-between rounded-md bg-brand-navy px-3 py-2 text-white">
              <span className="text-sm font-medium">Total</span>
              <span className="font-mono text-lg font-bold tabular-nums">{money(s.total)}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              {applyIgv ? `Incluye IGV ${fmt.pct(igvRate)}.` : "Sin IGV (p. ej. exportación de servicios o cliente exonerado)."} Montos en {CURRENCY_LABEL[currency].toLowerCase()}.
            </p>
          </aside>
        </div>
      </Section>

      {/* Barra de acciones */}
      <div className="sticky bottom-0 z-10 -mx-4 space-y-2 border-t bg-background/95 px-4 py-3 backdrop-blur">
        <FlashBanner flash={flash} onClose={() => setFlash(null)} />
        {issues.length > 0 && (
          <ul className="list-inside list-disc text-xs text-destructive">
            {issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-sm text-muted-foreground">
            Total <b className="font-mono text-foreground">{money(s.total)}</b>
          </span>
          <Button type="button" variant="ghost" asChild>
            <Link href="/cotizaciones">Cancelar</Link>
          </Button>
          <Button type="submit" variant="brand" disabled={isPending}>
            {isPending ? <Loader2 className="animate-spin" /> : <FilePlus2 />} {isPending ? "Creando…" : "Crear cotización"}
          </Button>
        </div>
      </div>
    </form>
  );
}

function Segment({ active, onClick, title, children }: { active: boolean; onClick: () => void; title?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={title}
      onClick={onClick}
      className={cn(
        "h-9 shrink-0 rounded-md border px-3 text-sm transition-colors",
        active ? "border-brand-blue bg-brand-blue text-white" : "border-input bg-background hover:bg-accent",
      )}
    >
      {children}
    </button>
  );
}

function TotalLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span>{label}</span>
      <span className="font-mono tabular-nums">{value}</span>
    </div>
  );
}
