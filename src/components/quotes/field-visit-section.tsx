"use client";

import * as React from "react";
import { AlertTriangle, Camera, ImagePlus, Loader2, Pencil, Plus, Save, Trash2, UserPlus, X } from "lucide-react";
import { deleteFieldVisitAction, saveFieldVisitAction } from "@/app/(erp)/cotizaciones/[quoteId]/tdr/actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { textareaClass } from "@/components/masters/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Hint } from "@/components/ui/tooltip";
import { compressImage, MAX_SIDE } from "@/lib/images/compress-image";
import { VISIT_REQUIREMENTS, type VisitRequirementKey } from "@/lib/quotes/field-antecedents";
import { cn, fmt, uid } from "@/lib/utils";
import { MAX_VISIT_PHOTOS, MIN_CAPTION, type FieldVisitInput } from "@/lib/validation/tdr";
import type { TdrPageData } from "@/server/quotes/antecedents.queries";

type Visit = TdrPageData["visits"][number];

export function FieldVisitSection({ data }: { data: TdrPageData }) {
  // null = sin formulario abierto · "new" = nueva visita · id = edición
  const [editing, setEditing] = React.useState<string | null>(null);
  const del = useAction();

  const remove = (v: Visit) => {
    if (!window.confirm(`¿Eliminar la visita del ${fmt.date(v.visitDate)} y sus ${v.photos.length} foto(s)? No se puede deshacer.`)) return;
    del.run(() => deleteFieldVisitAction({ quoteId: data.quote.id, visitId: v.id }));
  };

  return (
    <div className="space-y-4">
      {data.canEdit && editing !== "new" && (
        <div className="flex justify-end">
          <Button variant="brand" onClick={() => setEditing("new")} disabled={editing != null}>
            <Plus /> Registrar visita técnica
          </Button>
        </div>
      )}
      {editing === "new" && <VisitForm data={data} visit={null} onClose={() => setEditing(null)} />}
      <ActionMessage message={del.message} onClose={del.clear} />

      {data.visits.length === 0 && editing !== "new" ? (
        <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          Sin visitas técnicas registradas para {data.quote.code}.
          {data.canEdit && " Registre la inspección en planta: accesos, interferencias, permisos y fotos sirven para estimar rendimientos y cuadrillas."}
        </p>
      ) : (
        data.visits.map((v) =>
          editing === v.id ? (
            <VisitForm key={v.id} data={data} visit={v} onClose={() => setEditing(null)} />
          ) : (
            <VisitCard key={v.id} visit={v} canEdit={data.canEdit && editing == null} onEdit={() => setEditing(v.id)} onDelete={() => remove(v)} deleting={del.pending} />
          ),
        )
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
//  Ficha de la visita
// -----------------------------------------------------------------------------

function Field({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="space-y-0.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-wrap text-sm">{value}</dd>
    </div>
  );
}

function VisitCard({ visit: v, canEdit, onEdit, onDelete, deleting }: { visit: Visit; canEdit: boolean; onEdit: () => void; onDelete: () => void; deleting: boolean }) {
  const contact = [v.clientContact, v.clientContactRole].filter(Boolean).join(" — ");
  return (
    <article className="overflow-hidden rounded-lg border bg-card">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/30 px-3 py-2">
        <h3 className="font-medium">Visita del {fmt.date(v.visitDate)}</h3>
        {!v.thisRevision && <Badge variant="secondary">Registrada en la Rev {v.revision}</Badge>}
        <div className="flex flex-wrap gap-1">
          {VISIT_REQUIREMENTS.map(([key, label, help]) =>
            v[key] ? (
              <Hint key={key} content={help}>
                <Badge variant="warning">{label}</Badge>
              </Hint>
            ) : null,
          )}
          {!VISIT_REQUIREMENTS.some(([key]) => v[key]) && <Badge variant="outline">Sin andamios, manlift, LOTO ni PETAR</Badge>}
        </div>
        <span className="ml-auto text-xs text-muted-foreground">
          {v.createdBy} · {fmt.dateTime(v.createdAt)}
        </span>
        {canEdit && (
          <div className="flex gap-1">
            <Button size="icon" variant="ghost" onClick={onEdit} aria-label={`Editar la visita del ${fmt.date(v.visitDate)}`} title="Editar">
              <Pencil />
            </Button>
            <Button size="icon" variant="ghost" onClick={onDelete} disabled={deleting} aria-label={`Eliminar la visita del ${fmt.date(v.visitDate)}`} title="Eliminar">
              {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
            </Button>
          </div>
        )}
      </header>
      <div className="space-y-3 p-3">
        <dl className="grid gap-3 md:grid-cols-2">
          <Field label="Personal de SAT que asistió" value={v.attendees.join(", ")} />
          <Field label="Contacto del cliente en planta" value={contact || null} />
          <Field label="Accesibilidad" value={v.accessibility} />
          <Field label="Interferencias" value={v.interferences} />
          <Field label="Otros permisos o requerimientos" value={v.otherRequirements} />
          <Field label="Observaciones" value={v.notes} />
        </dl>
        {v.photos.length > 0 && (
          <ul className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {v.photos.map((p, i) => (
              <li key={p.id} className="space-y-1">
                <a href={p.url} target="_blank" rel="noopener" title="Ver la foto completa">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={p.caption || `Foto ${i + 1}`} loading="lazy" className="aspect-[4/3] w-full rounded border object-cover" />
                </a>
                <p className="line-clamp-3 text-xs text-muted-foreground">{p.caption}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

// -----------------------------------------------------------------------------
//  Formulario
// -----------------------------------------------------------------------------

type PhotoItem = { key: string; id: string | null; url: string; caption: string; blob: Blob | null; size: number | null; width: number | null; height: number | null };

const label = "space-y-1 text-xs font-medium text-muted-foreground";
const extOf = (type: string) => (type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg");

function VisitForm({ data, visit, onClose }: { data: TdrPageData; visit: Visit | null; onClose: () => void }) {
  const { run, pending, message, clear, setMessage } = useAction();
  const [visitDate, setVisitDate] = React.useState(visit?.visitDate ?? data.today);
  const [attendees, setAttendees] = React.useState<string[]>(visit?.attendees ?? []);
  const [attendee, setAttendee] = React.useState("");
  const [clientContact, setClientContact] = React.useState(visit ? (visit.clientContact ?? "") : (data.quote.contactName ?? ""));
  const [clientContactRole, setClientContactRole] = React.useState(visit ? (visit.clientContactRole ?? "") : (data.quote.contactRole ?? ""));
  const [accessibility, setAccessibility] = React.useState(visit?.accessibility ?? "");
  const [interferences, setInterferences] = React.useState(visit?.interferences ?? "");
  const [needs, setNeeds] = React.useState<Record<VisitRequirementKey, boolean>>({
    needsScaffold: visit?.needsScaffold ?? false,
    needsManlift: visit?.needsManlift ?? false,
    needsLoto: visit?.needsLoto ?? false,
    needsPetar: visit?.needsPetar ?? false,
  });
  const [otherRequirements, setOtherRequirements] = React.useState(visit?.otherRequirements ?? "");
  const [notes, setNotes] = React.useState(visit?.notes ?? "");
  const [photos, setPhotos] = React.useState<PhotoItem[]>(() =>
    (visit?.photos ?? []).map((p) => ({ key: p.id, id: p.id, url: p.url, caption: p.caption, blob: null, size: p.sizeBytes, width: p.width, height: p.height })),
  );
  const [compressing, setCompressing] = React.useState(0);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const listId = React.useId();

  // Libera las vistas previas locales al cerrar
  const photosRef = React.useRef(photos);
  photosRef.current = photos;
  React.useEffect(() => () => photosRef.current.forEach((p) => p.blob && URL.revokeObjectURL(p.url)), []);

  const addAttendee = (raw = attendee) => {
    const name = raw.replace(/\s+/g, " ").trim();
    if (name.length < 2) return;
    setAttendees((list) => (list.some((x) => x.toLowerCase() === name.toLowerCase()) ? list : [...list, name]));
    setAttendee("");
  };

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = MAX_VISIT_PHOTOS - photos.length;
    const list = [...files].filter((f) => f.type.startsWith("image/")).slice(0, Math.max(0, room));
    if (files.length > room) setMessage({ kind: "error", text: `Máximo ${MAX_VISIT_PHOTOS} fotos por visita: se agregaron ${list.length}.` });
    setCompressing((c) => c + list.length);
    for (const f of list) {
      try {
        const c = await compressImage(f);
        setPhotos((p) => [...p, { key: uid("ft"), id: null, url: URL.createObjectURL(c.blob), caption: "", blob: c.blob, size: c.blob.size, width: c.width, height: c.height }]);
      } catch (e) {
        setMessage({ kind: "error", text: e instanceof Error ? e.message : "No se pudo procesar la imagen." });
      } finally {
        setCompressing((x) => x - 1);
      }
    }
    if (fileInput.current) fileInput.current.value = "";
  };

  const removePhoto = (key: string) =>
    setPhotos((p) => {
      const x = p.find((y) => y.key === key);
      if (x?.blob) URL.revokeObjectURL(x.url);
      return p.filter((y) => y.key !== key);
    });

  const pendingAttendee = attendee.trim().length >= 2 ? attendee.trim() : null;
  const problems: string[] = [];
  if (!visitDate) problems.push("Indique la fecha de la inspección.");
  else if (visitDate > data.today) problems.push("La fecha de la inspección no puede ser posterior a hoy.");
  if (attendees.length === 0 && !pendingAttendee) problems.push("Indique al menos una persona de SAT que asistió.");
  if (photos.some((p) => p.caption.trim().length < MIN_CAPTION)) problems.push(`Cada foto necesita su descripción (mín. ${MIN_CAPTION} caracteres).`);
  if (compressing > 0) problems.push("Espere a que terminen de procesarse las fotos.");

  const save = () => {
    if (problems.length) return;
    const finalAttendees = pendingAttendee && !attendees.some((x) => x.toLowerCase() === pendingAttendee.toLowerCase()) ? [...attendees, pendingAttendee] : attendees;
    const fd = new FormData();
    let n = 0;
    const photoPayload = photos.map((p) => {
      if (p.id) return { id: p.id, caption: p.caption.trim() };
      n += 1;
      const key = `foto${n}`;
      fd.append(key, p.blob!, `${key}.${extOf(p.blob!.type)}`);
      return { upload: key, caption: p.caption.trim() };
    });
    const payload: FieldVisitInput = {
      id: visit?.id ?? null,
      quoteId: data.quote.id,
      visitDate,
      attendees: finalAttendees,
      clientContact: clientContact.trim() || null,
      clientContactRole: clientContactRole.trim() || null,
      accessibility: accessibility.trim() || null,
      interferences: interferences.trim() || null,
      ...needs,
      otherRequirements: otherRequirements.trim() || null,
      notes: notes.trim() || null,
      photos: photoPayload,
    };
    fd.set("payload", JSON.stringify(payload));
    run(() => saveFieldVisitAction(fd), { onOk: onClose });
  };

  return (
    <section className="space-y-4 rounded-lg border-2 border-primary/30 bg-card p-4" aria-label={visit ? "Editar visita técnica" : "Registrar visita técnica"}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{visit ? `Editar visita del ${fmt.date(visit.visitDate)}` : "Nueva visita técnica en campo"}</h3>
        <Button type="button" size="icon" variant="ghost" onClick={onClose} aria-label="Cerrar sin guardar" disabled={pending}>
          <X />
        </Button>
      </div>

      <div className="grid gap-3 md:grid-cols-[12rem_1fr]">
        <label className={label}>
          Fecha de la inspección *
          <Input type="date" value={visitDate} max={data.today} onChange={(e) => setVisitDate(e.target.value)} />
        </label>
        <div className={label}>
          <span id={`${listId}-att`}>Personal de SAT que asistió *</span>
          <div className="flex gap-2">
            <Input
              list={`${listId}-people`}
              value={attendee}
              onChange={(e) => setAttendee(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addAttendee();
                }
              }}
              placeholder="Escriba o elija un nombre y pulse Enter"
              aria-labelledby={`${listId}-att`}
              maxLength={120}
            />
            <Button type="button" variant="outline" onClick={() => addAttendee()} disabled={!pendingAttendee}>
              <UserPlus /> Agregar
            </Button>
          </div>
          <datalist id={`${listId}-people`}>
            {data.people.map((p) => (
              <option key={p.name} value={p.name} label={p.role ?? undefined} />
            ))}
          </datalist>
          {attendees.length > 0 && (
            <ul className="flex flex-wrap gap-1.5 pt-1">
              {attendees.map((a) => (
                <li key={a}>
                  <Badge variant="outline" className="gap-1 text-foreground">
                    {a}
                    <button type="button" onClick={() => setAttendees((l) => l.filter((x) => x !== a))} aria-label={`Quitar a ${a}`} className="opacity-60 hover:opacity-100">
                      <X className="size-3" />
                    </button>
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
        <label className={label}>
          Contacto del cliente en planta
          <Input value={clientContact} onChange={(e) => setClientContact(e.target.value)} maxLength={120} placeholder="Ing. Juan Pérez" />
        </label>
        <label className={label}>
          Cargo del contacto
          <Input value={clientContactRole} onChange={(e) => setClientContactRole(e.target.value)} maxLength={120} placeholder="Jefe de mantenimiento mecánico" />
        </label>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Condiciones encontradas</legend>
        <div className="grid gap-3 md:grid-cols-2">
          <label className={label}>
            Accesibilidad
            <textarea
              className={textareaClass}
              rows={3}
              maxLength={2000}
              value={accessibility}
              onChange={(e) => setAccessibility(e.target.value)}
              placeholder="Acceso por escalera de gato de 6 m; pasillo de 0,80 m; ingreso de equipos solo por el portón norte."
            />
          </label>
          <label className={label}>
            Interferencias
            <textarea
              className={textareaClass}
              rows={3}
              maxLength={2000}
              value={interferences}
              onChange={(e) => setInterferences(e.target.value)}
              placeholder="Tuberías de vapor sobre el equipo; planta en operación (trabajo solo en parada de 12 h)."
            />
          </label>
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Requerimientos para el trabajo</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {VISIT_REQUIREMENTS.map(([key, text, help]) => (
            <Hint key={key} content={help} asChild>
              <label className="inline-flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4" checked={needs[key]} onChange={(e) => setNeeds((n) => ({ ...n, [key]: e.target.checked }))} />
                {text}
              </label>
            </Hint>
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <label className={label}>
            Otros permisos o requerimientos
            <textarea
              className={textareaClass}
              rows={2}
              maxLength={2000}
              value={otherRequirements}
              onChange={(e) => setOtherRequirements(e.target.value)}
              placeholder="Espacio confinado, trabajo en caliente, grúa de 25 t, vigía, inducción de 1 día…"
            />
          </label>
          <label className={label}>
            Observaciones
            <textarea className={textareaClass} rows={2} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
        </div>
      </fieldset>

      <section className="space-y-2" aria-labelledby={`${listId}-fotos-t`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 id={`${listId}-fotos-t`} className="inline-flex items-center gap-1.5 text-sm font-semibold">
            <Camera className="size-4" aria-hidden /> Fotos ({photos.length}/{MAX_VISIT_PHOTOS})
          </h4>
          <input ref={fileInput} type="file" accept="image/*" multiple className="sr-only" id={`${listId}-fotos`} onChange={(e) => void addFiles(e.target.files)} />
          <Button type="button" size="sm" variant="outline" disabled={photos.length >= MAX_VISIT_PHOTOS || compressing > 0} onClick={() => fileInput.current?.click()}>
            {compressing > 0 ? <Loader2 className="animate-spin" /> : <ImagePlus />} Agregar fotos
          </Button>
        </div>
        {photos.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
            Sin fotos. Agregue hasta {MAX_VISIT_PHOTOS} (se comprimen a {MAX_SIDE} px antes de enviarse) y describa cada una.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {photos.map((p, i) => (
              <li key={p.key} className="space-y-2 rounded-md border p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={p.caption || `Foto ${i + 1}`} className="aspect-[4/3] w-full rounded object-cover" />
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>
                    Foto {i + 1}
                    {p.size != null && ` · ${(p.size / 1024).toFixed(0)} KB`}
                    {p.width != null && ` · ${p.width}×${p.height}`}
                    {p.id && " · guardada"}
                  </span>
                  <Button type="button" size="icon" variant="ghost" aria-label={`Quitar foto ${i + 1}`} onClick={() => removePhoto(p.key)}>
                    <Trash2 />
                  </Button>
                </div>
                <label className={label}>
                  Descripción de la foto *
                  <textarea
                    className={cn(textareaClass, p.caption.trim().length < MIN_CAPTION && "border-amber-500")}
                    rows={2}
                    maxLength={500}
                    placeholder="Vista del motor M-201: acceso por plataforma a 4 m, sin barandas"
                    value={p.caption}
                    onChange={(e) => setPhotos((list) => list.map((x) => (x.key === p.key ? { ...x, caption: e.target.value } : x)))}
                  />
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="space-y-2 border-t pt-3">
        {problems.length > 0 && (
          <ul className="space-y-0.5 text-sm text-amber-700 dark:text-amber-300">
            {problems.map((p) => (
              <li key={p} className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {p}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button type="button" onClick={save} disabled={pending || problems.length > 0}>
            {pending ? <Loader2 className="animate-spin" /> : <Save />} {visit ? "Guardar cambios" : "Registrar visita"}
          </Button>
        </div>
        <ActionMessage message={message} onClose={clear} />
      </div>
    </section>
  );
}
