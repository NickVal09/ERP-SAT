import Link from "next/link";
import { BookOpenText, Download, FileText, Search } from "lucide-react";
import { PageHeader, Section, StatCard, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { LibraryDocToggle, LibraryUpload } from "@/components/library/library-upload";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LIBRARY_DOC_TYPE_LABEL } from "@/lib/labels";
import { ACTIVITY_GUIDES, PROCEDURES, SPECIALTIES, type Procedure } from "@/lib/library/procedures";
import { cn, fmt } from "@/lib/utils";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { ackCounts } from "@/server/ssoma/ssoma.queries";
import { loadLibraryUploads } from "@/server/library/library.service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Biblioteca técnica y PETS" };

const TYPE_VARIANT = { PETS: "default", INSTRUCTIVO: "secondary", PROTOCOLO: "success", OTRO: "outline" } as const;

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default async function BibliotecaPage({ searchParams }: { searchParams: Promise<{ q?: string; esp?: string }> }) {
  const sp = await searchParams;
  const user = (await getCurrentUser())!;
  const canUpload = hasPermission(user, "library", "CREATE");
  const canManage = hasPermission(user, "library", "UPDATE");
  const q = (sp.q ?? "").trim();
  const esp = sp.esp ?? "";
  const [uploads, acks] = await Promise.all([loadLibraryUploads({ includeInactive: canManage }), ackCounts()]);

  const match = (text: string) => !q || norm(text).includes(norm(q));
  const procedures = PROCEDURES.filter((p) => (!esp || p.specialty === esp) && match(`${p.code} ${p.title} ${p.summary} ${p.specialty}`));
  const files = uploads.filter((u) => (!esp || u.specialty === esp) && match(`${u.code} ${u.title} ${u.description ?? ""} ${u.specialty}`));
  const guides = ACTIVITY_GUIDES.filter((g) => match(`${g.activity} ${g.documents.join(" ")} ${g.keyPoints.join(" ")}`) || procedures.some((p) => g.documents.includes(p.code) && q));
  const specialties = [...new Set([...SPECIALTIES, ...uploads.map((u) => u.specialty)])];
  const bySpecialty = specialties.map((s) => [s, procedures.filter((p) => p.specialty === s)] as const).filter(([, list]) => list.length > 0);
  const link = (patch: { esp?: string }) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    const e = patch.esp ?? esp;
    if (e) params.set("esp", e);
    const s = params.toString();
    return `/biblioteca${s ? `?${s}` : ""}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Biblioteca técnica y PETS"
        subtitle="PETS, instructivos y protocolos de prueba de SAT INDUSTRIALES S.A.C. Difúndalos en la charla de 5 minutos y adjunte sus registros al parte diario."
        actions={
          <Button asChild size="sm" variant="brand">
            <a href="/api/biblioteca/todos">
              <Download /> Biblioteca completa (Word)
            </a>
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="PETS" value={PROCEDURES.filter((p) => p.docType === "PETS").length} />
        <StatCard label="Instructivos" value={PROCEDURES.filter((p) => p.docType === "INSTRUCTIVO").length} />
        <StatCard label="Protocolos" value={PROCEDURES.filter((p) => p.docType === "PROTOCOLO").length} />
        <StatCard label="Documentos cargados" value={uploads.filter((u) => u.isActive).length} hint="del cliente o firmados" />
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <nav className="flex flex-wrap gap-1" aria-label="Especialidad">
          <Button asChild size="sm" variant={esp ? "outline" : "secondary"}>
            <Link href={link({ esp: "" })}>Todas</Link>
          </Button>
          {specialties.map((s) => (
            <Button key={s} asChild size="sm" variant={esp === s ? "secondary" : "outline"}>
              <Link href={link({ esp: s })}>{s}</Link>
            </Button>
          ))}
        </nav>
        <form action="/biblioteca" className="flex items-end gap-2">
          {esp && <input type="hidden" name="esp" value={esp} />}
          <label className="relative">
            <span className="sr-only">Buscar</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input name="q" defaultValue={q} placeholder="Buscar: bandeja, megado, LOTO…" className="h-9 w-72 pl-8" />
          </label>
          <Button size="sm" variant="outline" type="submit">
            Buscar
          </Button>
        </form>
      </div>

      {bySpecialty.length === 0 && files.length === 0 && <p className="rounded-md border p-6 text-center text-sm text-muted-foreground">Sin documentos para «{q}». Pruebe con otra palabra o quite el filtro de especialidad.</p>}

      {bySpecialty.map(([specialty, list]) => (
        <Section key={specialty} title={`${specialty} · ${list.length}`}>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {list.map((p) => (
              <ProcedureCard key={p.code} p={p} acks={acks[p.code] ?? 0} />
            ))}
          </div>
        </Section>
      ))}

      {guides.length > 0 && (
        <Section title="Instrucciones estándar por actividad del APU">
          <p className="text-sm text-muted-foreground">Qué documento aplica a cada tipo de partida cotizada, qué controla el supervisor y qué deja registrado en el parte diario.</p>
          <div className="overflow-auto rounded-md border">
            <table className="w-full min-w-[960px] text-sm">
              <thead className={TABLE_HEAD}>
                <tr>
                  <th className={TH}>Actividad del APU</th>
                  <th className={TH}>Documentos</th>
                  <th className={TH}>Puntos de control</th>
                  <th className={TH}>Registro en el parte diario</th>
                </tr>
              </thead>
              <tbody>
                {guides.map((g) => (
                  <tr key={g.activity} className="border-t align-top">
                    <td className={cn(TD, "font-medium")}>{g.activity}</td>
                    <td className={TD}>
                      <div className="flex flex-wrap gap-1">
                        {g.documents.map((c) => (
                          <Link key={c} href={`/biblioteca/${c}`} className="rounded border px-1.5 py-0.5 font-mono text-xs hover:bg-accent">
                            {c}
                          </Link>
                        ))}
                      </div>
                    </td>
                    <td className={cn(TD, "text-xs")}>
                      <ul className="list-disc space-y-0.5 pl-4">
                        {g.keyPoints.map((k) => (
                          <li key={k}>{k}</li>
                        ))}
                      </ul>
                    </td>
                    <td className={cn(TD, "text-xs text-muted-foreground")}>{g.records}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      <Section title="Documentos cargados">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[900px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Código</th>
                <th className={TH}>Título</th>
                <th className={TH}>Especialidad</th>
                <th className={TH}>Tipo</th>
                <th className={TH}>Versión</th>
                <th className={TH}>Archivo</th>
                <th className={TH}>Cargado</th>
                {canManage && (
                  <th className={TH}>
                    <span className="sr-only">Acciones</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {files.map((u) => (
                <tr key={u.id} className={cn("border-t align-top", !u.isActive && "opacity-60")}>
                  <td className={cn(TD, "font-mono text-xs")}>{u.code}</td>
                  <td className={TD}>
                    {u.title}
                    {!u.isActive && (
                      <Badge variant="warning" className="ml-2">
                        Obsoleto
                      </Badge>
                    )}
                    {u.description && <p className="text-xs text-muted-foreground">{u.description}</p>}
                  </td>
                  <td className={TD}>{u.specialty}</td>
                  <td className={TD}>
                    <Badge variant={TYPE_VARIANT[u.docType]}>{LIBRARY_DOC_TYPE_LABEL[u.docType]}</Badge>
                  </td>
                  <td className={cn(TD, "font-mono text-xs")}>v{u.version}</td>
                  <td className={TD}>
                    <a className="inline-flex items-center gap-1 text-brand-blue hover:underline" href={`/api/biblioteca/archivos/${u.id}`} target="_blank" rel="noreferrer">
                      <FileText className="size-3.5" aria-hidden /> {u.fileName}
                    </a>
                    <p className="text-xs text-muted-foreground">{kb(u.sizeBytes)}</p>
                  </td>
                  <td className={cn(TD, "text-xs text-muted-foreground")}>
                    {u.uploadedBy}
                    <br />
                    {fmt.dateTime(u.createdAt)}
                  </td>
                  {canManage && (
                    <td className="px-3 py-1.5 text-right">
                      <LibraryDocToggle id={u.id} isActive={u.isActive} />
                    </td>
                  )}
                </tr>
              ))}
              {files.length === 0 && (
                <tr>
                  <td colSpan={canManage ? 8 : 7} className="p-6 text-center text-muted-foreground">
                    {uploads.length ? "Ningún documento cargado coincide con el filtro." : "Aún no hay documentos cargados (PETS del cliente, procedimientos firmados, hojas técnicas)."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {canUpload && <LibraryUpload specialties={specialties} />}
      </Section>
    </div>
  );
}

function ProcedureCard({ p, acks }: { p: Procedure; acks: number }) {
  return (
    <article className="flex flex-col rounded-lg border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs font-semibold text-brand-navy dark:text-brand-cyan">{p.code}</span>
        <Badge variant={TYPE_VARIANT[p.docType]}>{LIBRARY_DOC_TYPE_LABEL[p.docType]}</Badge>
      </div>
      <h3 className="mt-2 font-semibold leading-snug">
        <Link href={`/biblioteca/${p.code}`} className="hover:underline">
          {p.title}
        </Link>
      </h3>
      <p className="mt-1 flex-1 text-sm text-muted-foreground">{p.summary}</p>
      <div className="mt-3 flex items-center justify-between gap-2 border-t pt-3">
        <span className="text-xs text-muted-foreground">
          Versión {p.version} · {p.steps.reduce((s, x) => s + x.items.length, 0)} pasos ·{" "}
          <Link href={`/biblioteca/${p.code}#difusion`} className="hover:underline" title="Trabajadores que firmaron la difusión de la versión vigente">
            {acks} firma(s)
          </Link>
        </span>
        <div className="flex gap-1">
          <Button asChild size="sm" variant="outline">
            <Link href={`/biblioteca/${p.code}`}>
              <BookOpenText /> Leer
            </Link>
          </Button>
          <Button asChild size="sm" variant="ghost">
            <a href={`/api/biblioteca/${p.code}`} aria-label={`Descargar ${p.code} en Word`}>
              <Download /> Word
            </a>
          </Button>
        </div>
      </div>
    </article>
  );
}
