"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Camera, ImageUp, Save, Trash2 } from "lucide-react";
import { selectClass } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/action-result";
import { compressImage, MAX_SIDE } from "@/lib/images/compress-image";
import {
  EQUIPMENT_PHOTO_KINDS,
  EQUIPMENT_PHOTO_LABEL,
  EQUIPMENT_STATUS_LABEL,
  EQUIPMENT_STATUSES,
  type EquipmentPhotoKind,
  type EquipmentStatusCode,
} from "@/lib/inventory/equipment";
import { cn, parseLocaleNumber } from "@/lib/utils";
import { PhotoViewer } from "./equipment-photo";

export interface EquipmentFormValue {
  resourceId: string;
  code: string;
  name: string;
  status: EquipmentStatusCode;
  serialNumber: string | null;
  brand: string | null;
  model: string | null;
  hourMeter: number | null;
  imageUrl: string | null;
  plateImageUrl: string | null;
}

type PhotoState = { kind: "current"; url: string | null } | { kind: "new"; blob: Blob; preview: string; width: number; height: number } | { kind: "removed" };

interface Props {
  value: EquipmentFormValue;
  readOnly: boolean;
  saveAction: (form: FormData) => Promise<ActionResult<{ code: string }>>;
}

/** Ficha de almacén del equipo: estado, serie, horómetro y fotos (principal y placa). */
export function EquipmentForm({ value, readOnly, saveAction }: Props) {
  const router = useRouter();
  const [status, setStatus] = React.useState(value.status);
  const [serial, setSerial] = React.useState(value.serialNumber ?? "");
  const [brand, setBrand] = React.useState(value.brand ?? "");
  const [model, setModel] = React.useState(value.model ?? "");
  const [hourMeter, setHourMeter] = React.useState(value.hourMeter == null ? "" : String(value.hourMeter));
  const [photos, setPhotos] = React.useState<Record<EquipmentPhotoKind, PhotoState>>({
    principal: { kind: "current", url: value.imageUrl },
    placa: { kind: "current", url: value.plateImageUrl },
  });
  const [busy, setBusy] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [viewer, setViewer] = React.useState<{ src: string; caption: string } | null>(null);

  // Las vistas previas locales se liberan al desmontar o reemplazar
  const previews = React.useRef(new Set<string>());
  React.useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const pick = async (kind: EquipmentPhotoKind, file: File | undefined) => {
    if (!file) return;
    setMessage(null);
    setBusy(`Comprimiendo ${EQUIPMENT_PHOTO_LABEL[kind].toLowerCase()}…`);
    try {
      const c = await compressImage(file);
      const preview = URL.createObjectURL(c.blob);
      previews.current.add(preview);
      setPhotos((p) => ({ ...p, [kind]: { kind: "new", blob: c.blob, preview, width: c.width, height: c.height } }));
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : "No se pudo leer la imagen." });
    } finally {
      setBusy(null);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const meter = hourMeter.trim() === "" ? null : parseLocaleNumber(hourMeter);
    if (hourMeter.trim() !== "" && (meter == null || meter < 0)) {
      setMessage({ ok: false, text: "Horómetro: escriba un número de horas (por ejemplo 1250.5)." });
      return;
    }
    const form = new FormData();
    form.set(
      "payload",
      JSON.stringify({
        resourceId: value.resourceId,
        status,
        serialNumber: serial,
        brand,
        model,
        hourMeter: meter,
        removePhotos: EQUIPMENT_PHOTO_KINDS.filter((k) => photos[k].kind === "removed"),
      }),
    );
    for (const kind of EQUIPMENT_PHOTO_KINDS) {
      const p = photos[kind];
      if (p.kind === "new") form.set(`foto_${kind}`, new File([p.blob], `${value.code}-${kind}.jpg`, { type: "image/jpeg" }));
    }
    setBusy("Guardando…");
    setMessage(null);
    try {
      const res = await saveAction(form);
      if (res.ok) {
        setMessage({ ok: true, text: res.message ?? "Ficha guardada." });
        router.refresh();
      } else setMessage({ ok: false, text: res.error });
    } catch {
      setMessage({ ok: false, text: "No se pudo guardar. Revise la conexión e intente otra vez." });
    } finally {
      setBusy(null);
    }
  };

  // Al refrescar, la página trae las URLs nuevas: se reinician las fotos
  React.useEffect(() => {
    setPhotos({ principal: { kind: "current", url: value.imageUrl }, placa: { kind: "current", url: value.plateImageUrl } });
  }, [value.imageUrl, value.plateImageUrl]);

  const field = "space-y-1 text-xs font-medium text-muted-foreground";
  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2">
        {EQUIPMENT_PHOTO_KINDS.map((kind) => {
          const p = photos[kind];
          const src = p.kind === "new" ? p.preview : p.kind === "current" ? p.url : null;
          const caption = `${value.code} · ${EQUIPMENT_PHOTO_LABEL[kind]}`;
          return (
            <figure key={kind} className="space-y-2 rounded-lg border bg-card p-3">
              <figcaption className="flex items-center justify-between gap-2 text-sm font-medium">
                {EQUIPMENT_PHOTO_LABEL[kind]}
                {p.kind === "new" && <span className="text-xs font-normal text-amber-700 dark:text-amber-300">Nueva · sin guardar</span>}
                {p.kind === "removed" && <span className="text-xs font-normal text-destructive">Se quitará al guardar</span>}
              </figcaption>
              {src ? (
                <button type="button" className="block w-full overflow-hidden rounded-md border bg-muted/40" onClick={() => setViewer({ src, caption })} title="Ver ampliada">
                  {/* eslint-disable-next-line @next/next/no-img-element -- foto privada o vista previa local */}
                  <img src={src} alt={caption} className="aspect-[4/3] w-full object-contain" />
                </button>
              ) : (
                <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 rounded-md border border-dashed bg-muted/30 text-sm text-muted-foreground">
                  <Camera className="size-6" aria-hidden />
                  Sin foto
                </div>
              )}
              {!readOnly && (
                <div className="flex flex-wrap gap-2">
                  <label className={cn("inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border bg-background px-3 text-sm hover:bg-accent", busy && "pointer-events-none opacity-50")}>
                    <ImageUp className="size-4" aria-hidden /> {src ? "Reemplazar" : "Subir foto"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/heic,image/*"
                      capture="environment"
                      className="sr-only"
                      onChange={(e) => {
                        void pick(kind, e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {src && (
                    <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setPhotos((ps) => ({ ...ps, [kind]: { kind: "removed" } }))}>
                      <Trash2 /> Quitar
                    </Button>
                  )}
                  {p.kind !== "current" && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setPhotos((ps) => ({ ...ps, [kind]: { kind: "current", url: kind === "principal" ? value.imageUrl : value.plateImageUrl } }))
                      }
                    >
                      Deshacer
                    </Button>
                  )}
                </div>
              )}
            </figure>
          );
        })}
      </div>
      {!readOnly && <p className="text-xs text-muted-foreground">Las fotos se comprimen en el navegador (JPEG, máx. {MAX_SIDE} px) y se guardan en storage/equipos/{value.code}/.</p>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className={field}>
          Estado operativo
          <select className={selectClass} value={status} disabled={readOnly} onChange={(e) => setStatus(e.target.value as EquipmentStatusCode)}>
            {/* «En obra» solo por el despacho a OT (exige la inspección pre-uso APTA del mes) */}
            {EQUIPMENT_STATUSES.filter((s) => s !== "EN_OBRA" || value.status === "EN_OBRA").map((s) => (
              <option key={s} value={s}>
                {EQUIPMENT_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          N° de serie
          <Input value={serial} maxLength={60} disabled={readOnly} onChange={(e) => setSerial(e.target.value)} placeholder={readOnly ? "—" : "SN-…"} />
        </label>
        <label className={field}>
          Marca
          <Input value={brand} maxLength={60} disabled={readOnly} onChange={(e) => setBrand(e.target.value)} placeholder={readOnly ? "—" : undefined} />
        </label>
        <label className={field}>
          Modelo
          <Input value={model} maxLength={60} disabled={readOnly} onChange={(e) => setModel(e.target.value)} placeholder={readOnly ? "—" : undefined} />
        </label>
        <label className={field}>
          Horómetro actual (h)
          <Input value={hourMeter} inputMode="decimal" disabled={readOnly} onChange={(e) => setHourMeter(e.target.value)} placeholder={readOnly ? "—" : "0.0"} className="text-right font-mono" />
        </label>
      </div>

      {(message || busy) && (
        <p
          role={message && !message.ok ? "alert" : "status"}
          className={cn(
            "rounded-md border px-3 py-2 text-sm",
            busy ? "text-muted-foreground" : message?.ok ? "border-emerald-500/40 bg-emerald-500/10" : "border-destructive/50 bg-destructive/10 text-destructive",
          )}
        >
          {busy ?? message?.text}
        </p>
      )}
      {!readOnly && (
        <Button type="submit" variant="brand" disabled={!!busy}>
          <Save /> Guardar ficha
        </Button>
      )}
      {viewer && <PhotoViewer src={viewer.src} alt={viewer.caption} caption={viewer.caption} onClose={() => setViewer(null)} />}
    </form>
  );
}
