"use client";

/**
 * FCC de una revisión: vista previa en vivo, emisión del documento oficial
 * (numerado y con huella), documentos emitidos con su verificación, textos
 * comerciales y datos de la empresa que encabezan el PDF.
 */
import * as React from "react";
import {
  Building2,
  Download,
  ExternalLink,
  FileCheck2,
  FileLock2,
  FileText,
  ImageIcon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Stamp,
  Trash2,
  Upload,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QuoteTabs } from "@/components/quotes/quote-tabs";
import { STATUS_LABEL } from "@/lib/labels";
import { cn, fmt } from "@/lib/utils";
import { LOGO_ACCEPT, MAX_LOGO_BYTES } from "@/lib/fcc/logo-limits";
import type { CommercialTerms, CompanyProfile } from "@/lib/validation/documents";
import type { FccPageData } from "@/server/documents/fcc.queries";
import { endDateFor } from "@/lib/quotes/new-quote";

type ActionResult = { ok: true; message: string; documentId?: string } | { ok: false; error: string };

interface Props {
  data: FccPageData;
  saveTermsAction: (input: { quoteId: string; terms: CommercialTerms }) => Promise<ActionResult>;
  generateAction: (input: { quoteId: string; breakdown: boolean }) => Promise<ActionResult>;
  saveCompanyAction: (input: { quoteId: string; profile: CompanyProfile }) => Promise<ActionResult>;
  saveLogoAction: (form: FormData) => Promise<ActionResult>;
  removeLogoAction: (input: { quoteId: string }) => Promise<ActionResult>;
}

const textareaClass =
  "flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60";

const DOC_STATE = {
  OK: { label: "Íntegro", variant: "success" as const, Icon: ShieldCheck },
  ALTERADO: { label: "Alterado", variant: "destructive" as const, Icon: ShieldAlert },
  SIN_ARCHIVO: { label: "Sin archivo", variant: "warning" as const, Icon: ShieldAlert },
};

export function FccWorkspace({ data, saveTermsAction, generateAction, saveCompanyAction, saveLogoAction, removeLogoAction }: Props) {
  const { quote } = data;
  const [breakdown, setBreakdown] = React.useState(false);
  const [version, setVersion] = React.useState(0);
  const [message, setMessage] = React.useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [isPending, startTransition] = React.useTransition();

  const previewUrl = `/api/export/fcc/${quote.id}?desagregado=${breakdown ? 1 : 0}&v=${version}`;

  const run = (fn: () => Promise<ActionResult>, after?: () => void) =>
    startTransition(async () => {
      setMessage(null);
      const res = await fn();
      setMessage(res.ok ? { kind: "ok", text: res.message } : { kind: "error", text: res.error });
      if (res.ok) after?.();
    });

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-10">
      <header className="space-y-3 border-b pb-4">
        <QuoteTabs quoteId={quote.id} active="fcc" />
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-lg font-semibold">
                {quote.code} <span className="text-muted-foreground">Rev {quote.revision}</span>
              </h1>
              <Badge variant={quote.isLocked ? "secondary" : "outline"}>
                {quote.isLocked && <FileLock2 className="size-3" />} {STATUS_LABEL[quote.status]}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              Formato de Cantidades y Costos · {quote.title} · {quote.clientName}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Total con IGV</p>
            <p className="font-mono text-2xl font-semibold tabular-nums">{fmt.currency(quote.total, quote.currency)}</p>
          </div>
        </div>
      </header>

      {message && (
        <div
          role={message.kind === "error" ? "alert" : "status"}
          className={cn(
            "rounded-md border px-3 py-2 text-sm",
            message.kind === "error" ? "border-destructive/50 bg-destructive/10 text-destructive" : "border-emerald-500/40 bg-emerald-500/10",
          )}
        >
          {message.text}
        </div>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          {/* Emisión */}
          <section aria-labelledby="issue-title" className="space-y-3 rounded-lg border p-4">
            <h2 id="issue-title" className="flex items-center gap-2 text-sm font-semibold">
              <Stamp className="size-4 text-muted-foreground" /> Emitir FCC
            </h2>
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={breakdown} onChange={(e) => setBreakdown(e.target.checked)} />
              <span>
                Incluir costo desagregado
                <span className="block text-xs text-muted-foreground">
                  Suministro y servicio por partida, detalle de gastos generales y análisis de precios unitarios.
                </span>
              </span>
            </label>
            {data.generateBlockedReason ? (
              <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">{data.generateBlockedReason}</p>
            ) : (
              <p className="flex items-start gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs">
                <ShieldCheck className="mt-px size-3.5 shrink-0 text-emerald-600" />
                <span>
                  El presupuesto coincide con el aprobado y las tres firmas verifican
                  {data.contentHash && (
                    <>
                      {" "}
                      (huella <span className="font-mono">{data.contentHash.slice(0, 12)}…</span>)
                    </>
                  )}
                  .
                </span>
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={!data.canGenerate || isPending}
                onClick={() =>
                  run(
                    () => generateAction({ quoteId: quote.id, breakdown }),
                    () => setVersion((v) => v + 1),
                  )
                }
              >
                <FileCheck2 /> {isPending ? "Emitiendo…" : "Emitir FCC oficial"}
              </Button>
              <Button variant="outline" onClick={() => setVersion((v) => v + 1)}>
                <RefreshCw /> Actualizar vista previa
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              El documento oficial se numera (FCC-AA-NNNN), se guarda y registra su huella SHA-256; la vista previa lleva marca de agua y no se registra.
            </p>
          </section>

          {/* Cotización en Word */}
          <section aria-labelledby="word-title" className="space-y-2 rounded-lg border p-4">
            <h2 id="word-title" className="flex items-center gap-2 text-sm font-semibold">
              <FileText className="size-4 text-muted-foreground" /> Cotización en Word
            </h2>
            <p className="text-xs text-muted-foreground">
              Documento editable (.docx) con el logo y los datos de la empresa, presupuesto y condiciones en los colores corporativos. Usa los textos
              guardados; {quote.isLocked ? "refleja la revisión aprobada." : "mientras la revisión no esté aprobada lleva la leyenda del estado (BORRADOR)."}
            </p>
            <Button asChild variant="brand" size="sm">
              <a href={`/api/export/docx/${quote.id}`} download>
                <Download /> Descargar Word
              </a>
            </Button>
          </section>

          {/* Documentos emitidos */}
          <section aria-labelledby="docs-title" className="space-y-2">
            <h2 id="docs-title" className="text-sm font-semibold">
              Documentos emitidos <span className="font-normal text-muted-foreground">({data.documents.length})</span>
            </h2>
            {data.documents.length === 0 ? (
              <p className="rounded-md border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">Aún no se emitió ningún FCC de esta revisión.</p>
            ) : (
              <ul className="divide-y rounded-md border text-sm">
                {data.documents.map((d) => {
                  const st = DOC_STATE[d.state];
                  return (
                    <li key={d.id} className="space-y-1 px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-2 font-mono font-medium">
                          <FileText className="size-4 text-muted-foreground" /> {d.number}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {d.breakdown && <Badge variant="outline">Desagregado</Badge>}
                          <Badge variant={st.variant}>
                            <st.Icon className="size-3" /> {st.label}
                          </Badge>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {fmt.dateTime(d.createdAt)} · {d.generatedBy}
                      </p>
                      <p className="truncate font-mono text-[11px] text-muted-foreground" title={d.sha256}>
                        SHA-256 {d.sha256}
                      </p>
                      {d.state === "OK" ? (
                        <div className="flex gap-3 pt-0.5 text-xs">
                          <a className="inline-flex items-center gap-1 font-medium text-primary hover:underline" href={`/api/documents/${d.id}`}>
                            <Download className="size-3.5" /> Descargar
                          </a>
                          <a
                            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            href={`/api/documents/${d.id}?ver=1`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <ExternalLink className="size-3.5" /> Ver
                          </a>
                        </div>
                      ) : (
                        <p className="text-xs text-destructive">
                          {d.state === "ALTERADO"
                            ? "El archivo guardado no coincide con la huella registrada al emitirlo: no se entrega."
                            : "El archivo no está en el almacenamiento."}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* key: al guardar (datos nuevos del servidor) el formulario se reinicia; otras acciones no pisan lo que se está escribiendo */}
          <TermsForm
            key={JSON.stringify(data.terms)}
            data={data}
            pending={isPending}
            onSave={(terms) => run(() => saveTermsAction({ quoteId: quote.id, terms }), () => setVersion((v) => v + 1))}
          />

          <CompanyForm
            key={JSON.stringify(data.company)}
            data={data}
            pending={isPending}
            onSave={(profile) => run(() => saveCompanyAction({ quoteId: quote.id, profile }), () => setVersion((v) => v + 1))}
            onUploadLogo={(form) => run(() => saveLogoAction(form), () => setVersion((v) => v + 1))}
            onRemoveLogo={() => run(() => removeLogoAction({ quoteId: quote.id }), () => setVersion((v) => v + 1))}
          />
        </div>

        {/* Vista previa */}
        <section aria-labelledby="preview-title" className="min-w-0 space-y-2 lg:sticky lg:top-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="preview-title" className="text-sm font-semibold">
              Vista previa {breakdown && <span className="font-normal text-muted-foreground">· desagregado</span>}
            </h2>
            <div className="flex gap-3 text-xs">
              <a className="inline-flex items-center gap-1 font-medium text-primary hover:underline" href={previewUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="size-3.5" /> Abrir en pestaña
              </a>
              <a className="inline-flex items-center gap-1 font-medium text-primary hover:underline" href={`${previewUrl}&descargar=1`}>
                <Download className="size-3.5" /> Descargar
              </a>
            </div>
          </div>
          <iframe
            key={previewUrl}
            title={`Vista previa del FCC ${quote.code} Rev ${quote.revision}`}
            src={`${previewUrl}#view=FitH`}
            className="h-[70vh] w-full rounded-md border bg-muted lg:h-[calc(100vh-8rem)]"
          />
        </section>
      </div>
    </div>
  );
}

// --- Textos comerciales -------------------------------------------------------------

const TERM_FIELDS: { key: keyof CommercialTerms; label: string; rows?: number; placeholder: string }[] = [
  { key: "scope", label: "Alcance", rows: 5, placeholder: "Qué incluye el servicio. Una línea por punto; empiece con «-» para viñetas." },
  { key: "paymentTerms", label: "Forma de pago", rows: 2, placeholder: "Ej.: 30 % de adelanto; saldo contra valorización, factura a 30 días." },
  { key: "deliveryTerms", label: "Plazo de entrega", rows: 2, placeholder: "Ej.: Suministro en 6 semanas; instalación según cronograma." },
  { key: "warrantyTerms", label: "Garantía", rows: 1, placeholder: "Ej.: Doce (12) meses luego de la instalación." },
  { key: "exclusions", label: "Exclusiones", rows: 3, placeholder: "Lo que no incluye la propuesta." },
  { key: "notes", label: "Observaciones", rows: 2, placeholder: "Otras condiciones." },
];

function TermsForm({ data, pending, onSave }: { data: FccPageData; pending: boolean; onSave: (t: CommercialTerms) => void }) {
  const [terms, setTerms] = React.useState(data.terms);
  const dirty = JSON.stringify(terms) !== JSON.stringify(data.terms);
  const disabled = !data.canEditTerms;
  const set = <K extends keyof CommercialTerms>(k: K, v: CommercialTerms[K]) => setTerms((t) => ({ ...t, [k]: v }));

  return (
    <section aria-labelledby="terms-title" className="space-y-3 rounded-lg border p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="terms-title" className="text-sm font-semibold">
          Textos comerciales
        </h2>
        {dirty && <Badge variant="warning">Sin guardar</Badge>}
      </div>
      {data.termsNote && <p className="text-xs text-muted-foreground">{data.termsNote}</p>}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(terms);
        }}
      >
        <label className="block space-y-1 text-xs font-medium">
          Lugar de ejecución
          <Input value={terms.location} onChange={(e) => set("location", e.target.value)} disabled={disabled} maxLength={200} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-xs font-medium">
            Inicio previsto
            <Input
              type="date"
              value={terms.startDate ?? ""}
              onChange={(e) => set("startDate", e.target.value || null)}
              disabled={disabled}
              className="tabular-nums"
            />
            <span className="block font-normal text-muted-foreground">
              {terms.startDate && terms.executionDays
                ? `Término: ${fmt.date(endDateFor(terms.startDate, terms.executionDays))}`
                : "Con inicio y plazo se calcula la fecha de término"}
            </span>
          </label>
          <label className="space-y-1 text-xs font-medium" title="Vacío: se usa el plazo del cronograma (días hábiles)">
            Plazo de ejecución (días cal.)
            <Input
              type="number"
              min={1}
              max={3650}
              value={terms.executionDays ?? ""}
              placeholder="Según cronograma"
              onChange={(e) => set("executionDays", e.target.value === "" ? null : Math.trunc(Number(e.target.value)))}
              disabled={disabled}
              className="tabular-nums"
            />
          </label>
          <label className="space-y-1 text-xs font-medium">
            Validez (días)
            <Input
              type="number"
              min={1}
              max={365}
              value={terms.validityDays}
              onChange={(e) => set("validityDays", Number(e.target.value))}
              disabled={disabled}
              className="tabular-nums"
            />
            <span className="block font-normal text-muted-foreground">
              {terms.validityDays >= 1
                ? `Válida hasta el ${fmt.date(endDateFor(data.quote.quoteDate, terms.validityDays + 1))} (emitida el ${fmt.date(data.quote.quoteDate)})`
                : "Indique los días de validez"}
            </span>
          </label>
        </div>
        {TERM_FIELDS.map((f) => (
          <label key={f.key} className="block space-y-1 text-xs font-medium">
            {f.label}
            {f.rows === 1 ? (
              <Input value={terms[f.key] as string} onChange={(e) => set(f.key, e.target.value)} disabled={disabled} placeholder={f.placeholder} />
            ) : (
              <textarea
                className={textareaClass}
                rows={f.rows}
                value={terms[f.key] as string}
                onChange={(e) => set(f.key, e.target.value)}
                disabled={disabled}
                placeholder={f.placeholder}
              />
            )}
          </label>
        ))}
        {!disabled && (
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" disabled={!dirty || pending} onClick={() => setTerms(data.terms)}>
              Descartar
            </Button>
            <Button type="submit" size="sm" disabled={!dirty || pending}>
              Guardar textos
            </Button>
          </div>
        )}
      </form>
    </section>
  );
}

// --- Datos de la empresa ---------------------------------------------------------------

const COMPANY_FIELDS: { key: keyof CompanyProfile; label: string; wide?: boolean; placeholder?: string }[] = [
  { key: "legalName", label: "Razón social", wide: true },
  { key: "ruc", label: "RUC", placeholder: "11 dígitos" },
  { key: "phone", label: "Teléfono" },
  { key: "address", label: "Dirección", wide: true },
  { key: "email", label: "Correo" },
  { key: "website", label: "Web" },
  { key: "area", label: "Área emisora", placeholder: "Área de Ingeniería" },
  { key: "signatoryName", label: "Firma: nombre", placeholder: "Vacío = ejecutivo de la cotización" },
  { key: "signatoryTitle", label: "Firma: cargo", wide: true },
];

function CompanyForm({
  data,
  pending,
  onSave,
  onUploadLogo,
  onRemoveLogo,
}: {
  data: FccPageData;
  pending: boolean;
  onSave: (p: CompanyProfile) => void;
  onUploadLogo: (form: FormData) => void;
  onRemoveLogo: () => void;
}) {
  const [profile, setProfile] = React.useState(data.company);
  const dirty = JSON.stringify(profile) !== JSON.stringify(data.company);
  const disabled = !data.canEditCompany;

  return (
    <details className="group rounded-lg border p-4" open={data.missingCompany.length > 0 && data.canEditCompany}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold">
        <span className="flex items-center gap-2">
          <Building2 className="size-4 text-muted-foreground" /> Datos de la empresa
        </span>
        {data.missingCompany.length > 0 ? <Badge variant="warning">Falta {data.missingCompany.join(", ")}</Badge> : <Badge variant="outline">Completo</Badge>}
      </summary>
      <p className="mt-2 text-xs text-muted-foreground">
        Encabezan todas las hojas del FCC y la firma.{disabled && " Solo un administrador puede cambiarlos."}
      </p>
      <form
        className="mt-3 grid grid-cols-2 gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(profile);
        }}
      >
        <LogoField logo={data.logo} quoteId={data.quote.id} disabled={disabled} pending={pending} onUpload={onUploadLogo} onRemove={onRemoveLogo} />
        {COMPANY_FIELDS.map((f) => (
          <label key={f.key} className={cn("space-y-1 text-xs font-medium", f.wide && "col-span-2")}>
            {f.label}
            <Input
              value={profile[f.key]}
              onChange={(e) => setProfile((p) => ({ ...p, [f.key]: e.target.value }))}
              disabled={disabled}
              placeholder={f.placeholder}
              inputMode={f.key === "ruc" ? "numeric" : undefined}
            />
          </label>
        ))}
        {!disabled && (
          <div className="col-span-2 flex justify-end">
            <Button type="submit" size="sm" disabled={!dirty || pending}>
              Guardar datos
            </Button>
          </div>
        )}
      </form>
    </details>
  );
}

const ACCEPTED_TYPES = LOGO_ACCEPT.split(",");

function LogoField({
  logo,
  quoteId,
  disabled,
  pending,
  onUpload,
  onRemove,
}: {
  logo: FccPageData["logo"];
  quoteId: string;
  disabled: boolean;
  pending: boolean;
  onUpload: (form: FormData) => void;
  onRemove: () => void;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [error, setError] = React.useState<string | null>(null);

  const pick = (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (file.type && !ACCEPTED_TYPES.includes(file.type)) return setError("Use una imagen PNG o JPG.");
    if (file.size > MAX_LOGO_BYTES) return setError(`La imagen pesa ${(file.size / 1024 / 1024).toFixed(1)} MB; el máximo es 1 MB.`);
    const form = new FormData();
    form.set("quoteId", quoteId);
    form.set("logo", file);
    onUpload(form);
  };

  return (
    <div className="col-span-2 space-y-1.5 pb-1">
      <span className="text-xs font-medium">Logo</span>
      <div className="flex items-center gap-3">
        <div className="flex h-16 w-36 shrink-0 items-center justify-center rounded-md border bg-white p-1.5">
          {logo?.state === "OK" ? (
            // eslint-disable-next-line @next/next/no-img-element -- imagen privada servida por la API, sin optimización
            <img src={logo.url} alt="Logo de la empresa" className="max-h-full max-w-full object-contain" />
          ) : (
            <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
          )}
        </div>
        <div className="min-w-0 space-y-1 text-xs">
          {logo ? (
            <>
              <p className="truncate font-medium" title={logo.fileName}>
                {logo.fileName || "Logo"}
              </p>
              <p className="text-muted-foreground">
                {logo.format.toUpperCase()} · {logo.width} × {logo.height} px · {Math.max(1, Math.round(logo.bytes / 1024))} KB
              </p>
              {logo.state !== "OK" && (
                <p className="text-destructive">
                  {logo.state === "ALTERADO" ? "El archivo cambió desde que se cargó" : "El archivo no está en el almacenamiento"}: el FCC sale sin
                  logo. Vuelva a cargarlo.
                </p>
              )}
            </>
          ) : (
            <p className="text-muted-foreground">Sin logo: la cabecera muestra solo la razón social.</p>
          )}
          {!disabled && (
            <div className="flex gap-1.5 pt-0.5">
              <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => inputRef.current?.click()}>
                <Upload /> {logo ? "Cambiar" : "Cargar logo"}
              </Button>
              {logo && (
                <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={onRemove}>
                  <Trash2 /> Quitar
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={LOGO_ACCEPT}
        aria-label="Archivo del logo"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {!disabled && (
        <p className="text-[11px] text-muted-foreground">PNG o JPG de hasta 1 MB, idealmente con fondo transparente y 400 px de ancho o más.</p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}