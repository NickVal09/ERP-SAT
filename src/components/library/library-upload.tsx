"use client";

import * as React from "react";
import { Archive, ArchiveRestore, Loader2, Upload } from "lucide-react";
import { setLibraryDocumentActiveAction, uploadLibraryDocumentAction } from "@/app/(erp)/biblioteca/actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { selectClass, textareaClass } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const ACCEPT = ".pdf,.docx,.doc,.xlsx,.xls,.jpg,.jpeg,.png";
const MAX_MB = 10;

/** Carga de documentos propios o del cliente (PDF firmado, Word, Excel, imagen). Reusar un código carga una nueva versión. */
export function LibraryUpload({ specialties }: { specialties: string[] }) {
  const { run, pending, message, clear, setMessage } = useAction();
  const formRef = React.useRef<HTMLFormElement>(null);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const file = form.get("file");
    if (file instanceof File && file.size > MAX_MB * 1024 * 1024) {
      setMessage({ kind: "error", text: `El archivo pesa ${(file.size / 1024 / 1024).toFixed(1)} MB; el máximo es ${MAX_MB} MB.` });
      return;
    }
    run(() => uploadLibraryDocumentAction(form), { onOk: () => formRef.current?.reset() });
  };

  return (
    <form ref={formRef} onSubmit={submit} className="space-y-3 rounded-lg border bg-card p-4">
      <div className="grid gap-3 md:grid-cols-4">
        <label className="space-y-1 text-xs font-medium">
          Código
          <Input name="code" required minLength={3} maxLength={40} placeholder="PETS-CLI-014" className="font-mono uppercase" />
        </label>
        <label className="space-y-1 text-xs font-medium md:col-span-3">
          Título
          <Input name="title" required minLength={5} maxLength={200} placeholder="Procedimiento de trabajos en caliente del cliente" />
        </label>
        <label className="space-y-1 text-xs font-medium">
          Especialidad
          <Input name="specialty" required list="library-specialties" placeholder="Electricidad" />
          <datalist id="library-specialties">
            {specialties.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </label>
        <label className="space-y-1 text-xs font-medium">
          Tipo
          <select name="docType" defaultValue="PETS" className={cn(selectClass, "h-9")}>
            <option value="PETS">PETS</option>
            <option value="INSTRUCTIVO">Instructivo</option>
            <option value="PROTOCOLO">Protocolo de pruebas</option>
            <option value="OTRO">Otro (hoja técnica, norma, plano tipo)</option>
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium">
          Versión
          <Input name="version" defaultValue="1" maxLength={10} />
        </label>
        <label className="space-y-1 text-xs font-medium">
          Archivo (máx. {MAX_MB} MB)
          <Input name="file" type="file" required accept={ACCEPT} className="h-9 py-1.5 text-xs" />
        </label>
        <label className="space-y-1 text-xs font-medium md:col-span-4">
          Descripción (opcional)
          <textarea name="description" rows={2} maxLength={1000} className={textareaClass} placeholder="Para qué tareas aplica, cliente o planta, quién lo aprobó." />
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">PDF, Word, Excel o imagen. Si el código ya existe se carga como nueva versión y la anterior queda en la auditoría.</p>
        <Button type="submit" size="sm" variant="brand" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Upload />} Cargar documento
        </Button>
      </div>
      <ActionMessage message={message} onClose={clear} />
    </form>
  );
}

export function LibraryDocToggle({ id, isActive }: { id: string; isActive: boolean }) {
  const { run, pending, message, clear } = useAction();
  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => setLibraryDocumentActiveAction({ id, isActive: !isActive }))}>
        {pending ? <Loader2 className="animate-spin" /> : isActive ? <Archive /> : <ArchiveRestore />}
        {isActive ? "Obsoleto" : "Reactivar"}
      </Button>
      <ActionMessage message={message} onClose={clear} className="max-w-xs text-xs" />
    </div>
  );
}
