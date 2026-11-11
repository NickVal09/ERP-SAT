"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ClipboardCheck, GraduationCap, HardHat, Loader2, MessageSquare, Palette, Plus, Trash2 } from "lucide-react";
import { createInductionAction, createInspectionAction, createPpeAction, saveColorCodeAction, saveTalkAction } from "@/app/(erp)/ssoma/actions";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { selectClass, textareaClass } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { colorFor, MONTH_NAMES, periodOf, PPE_CATALOG, PPE_REASONS, TOOL_CHECKLIST, type ColorOfMonth } from "@/lib/ssoma/catalog";
import { cn, uid } from "@/lib/utils";
import type { EmployeeOption, WorkOrderOption } from "@/server/ssoma/ssoma.queries";
import { SignaturePad } from "./signature-pad";
import { WorkerPicker } from "./worker-picker";

const lbl = "space-y-1 text-xs font-medium text-muted-foreground";

const TALK_TOPICS = [
  "Uso correcto del arnés y línea de vida",
  "Bloqueo y etiquetado (LOTO)",
  "Orden y limpieza en el frente de trabajo",
  "Manipulación manual de cargas",
  "Uso y cuidado del EPP",
  "Prevención de incendios en trabajos en caliente",
  "Herramientas manuales y eléctricas: inspección pre-uso",
  "Izaje de cargas y señalero",
  "Reporte de actos y condiciones subestándar",
  "Respuesta ante emergencias y primeros auxilios",
];

// -----------------------------------------------------------------------------
//  Charla de 5 minutos
// -----------------------------------------------------------------------------

export function TalkForm({
  workOrders,
  employees,
  defaults,
  userName,
}: {
  workOrders: WorkOrderOption[];
  employees: EmployeeOption[];
  defaults: { workOrderId?: string; date: string; shift: "DIA" | "NOCHE" };
  userName: string;
}) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [workOrderId, setWorkOrderId] = React.useState(defaults.workOrderId ?? workOrders[0]?.id ?? "");
  const [talkDate, setTalkDate] = React.useState(defaults.date);
  const [shift, setShift] = React.useState(defaults.shift);
  const [topic, setTopic] = React.useState("");
  const [speaker, setSpeaker] = React.useState(userName);
  const [durationMin, setDuration] = React.useState(5);
  const [attendeeIds, setAttendees] = React.useState<string[]>([]);
  const [notes, setNotes] = React.useState("");
  if (workOrders.length === 0) return <p className="text-sm text-muted-foreground">No hay órdenes de trabajo abiertas a su cargo.</p>;
  return (
    <form
      className="space-y-3 rounded-md border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveTalkAction({ workOrderId, talkDate, shift, topic, speaker, durationMin, attendeeIds, notes: notes || null }), {
          onOk: () => {
            setTopic("");
            setAttendees([]);
            setNotes("");
            router.refresh();
          },
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className={cn(lbl, "sm:col-span-2")}>
          Orden de trabajo *
          <select className={selectClass} value={workOrderId} onChange={(e) => setWorkOrderId(e.target.value)}>
            {workOrders.map((w) => (
              <option key={w.id} value={w.id}>
                {w.number} · {w.title}
              </option>
            ))}
          </select>
        </label>
        <label className={lbl}>
          Fecha *
          <Input type="date" value={talkDate} onChange={(e) => setTalkDate(e.target.value)} required />
        </label>
        <label className={lbl}>
          Turno
          <select className={selectClass} value={shift} onChange={(e) => setShift(e.target.value as "DIA" | "NOCHE")}>
            <option value="DIA">Día</option>
            <option value="NOCHE">Noche</option>
          </select>
        </label>
        <label className={lbl}>
          Expositor *
          <Input value={speaker} maxLength={120} onChange={(e) => setSpeaker(e.target.value)} required />
        </label>
        <label className={lbl}>
          Duración (min)
          <Input type="number" min={1} max={120} value={durationMin} onChange={(e) => setDuration(Number(e.target.value) || 5)} />
        </label>
        <label className={cn(lbl, "sm:col-span-2 lg:col-span-4")}>
          Tema *
          <Input value={topic} maxLength={200} list="talk-topics" placeholder="Elija o escriba el tema" onChange={(e) => setTopic(e.target.value)} required />
          <datalist id="talk-topics">
            {TALK_TOPICS.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </label>
        <label className={cn(lbl, "sm:col-span-2")}>
          Observaciones
          <Input value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
        </label>
      </div>
      <p className="text-xs font-medium text-muted-foreground">Asistentes *</p>
      <WorkerPicker employees={employees} workOrderId={workOrderId} value={attendeeIds} onChange={setAttendees} requireFit={false} />
      <ActionMessage message={message} onClose={clear} />
      <div className="flex justify-end">
        <Button type="submit" variant="brand" disabled={pending || attendeeIds.length === 0 || topic.trim().length < 2}>
          {pending ? <Loader2 className="animate-spin" /> : <MessageSquare />} Registrar charla
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Una charla por OT, fecha y turno: si ya existe, se actualiza. El parte diario del turno toma el tema y los asistentes.</p>
    </form>
  );
}

// -----------------------------------------------------------------------------
//  Inspección pre-uso
// -----------------------------------------------------------------------------

export type InspectableEquipment = { resourceId: string; code: string; name: string; status: string; serial: string | null };

export function InspectionForm({ equipment, today, code, defaultResourceId }: { equipment: InspectableEquipment[]; today: string; code: ColorOfMonth[]; defaultResourceId?: string }) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [resourceId, setResourceId] = React.useState(defaultResourceId ?? "");
  const [inspectedOn, setDate] = React.useState(today);
  const [answers, setAnswers] = React.useState<Record<string, boolean | null>>({});
  const [notes, setNotes] = React.useState("");
  const color = colorFor(periodOf(inspectedOn), code);
  const failed = TOOL_CHECKLIST.filter((i) => answers[i.key] === false);
  const unanswered = TOOL_CHECKLIST.filter((i) => answers[i.key] === undefined);
  return (
    <form
      className="space-y-3 rounded-md border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => createInspectionAction({ resourceId, inspectedOn, checklist: answers, notes: notes || null }), {
          onOk: () => {
            setAnswers({});
            setNotes("");
            setResourceId("");
            router.refresh();
          },
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_10rem_auto]">
        <label className={lbl}>
          Equipo / herramienta *
          <select className={selectClass} value={resourceId} onChange={(e) => setResourceId(e.target.value)} required>
            <option value="">— Elija —</option>
            {equipment.map((e) => (
              <option key={e.resourceId} value={e.resourceId}>
                {e.code} · {e.name}
                {e.serial ? ` · S/N ${e.serial}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className={lbl}>
          Fecha *
          <Input type="date" value={inspectedOn} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <div className="flex items-end gap-2 pb-1 text-sm">
          <span className="size-6 rounded border" style={{ backgroundColor: color.hex }} aria-hidden />
          Cinta: <strong>{color.name}</strong>
        </div>
      </div>
      <ul className="divide-y rounded-md border">
        {TOOL_CHECKLIST.map((it) => (
          <li key={it.key} className={cn("flex flex-wrap items-center gap-2 px-3 py-2 text-sm", answers[it.key] === false && "bg-destructive/5")}>
            <span className="min-w-0 flex-1">{it.label}</span>
            <span className="inline-flex gap-1" role="radiogroup" aria-label={it.label}>
              {([
                [true, "Conforme"],
                [false, "Falla"],
                [null, "N.A."],
              ] as const).map(([v, label]) => (
                <label
                  key={label}
                  className={cn(
                    "cursor-pointer rounded border px-2.5 py-1 text-xs font-medium",
                    answers[it.key] === v ? (v === false ? "border-destructive bg-destructive text-white" : "border-brand-blue bg-brand-blue text-white") : "hover:bg-muted",
                  )}
                >
                  <input type="radio" className="sr-only" name={`chk-${it.key}`} checked={answers[it.key] === v} onChange={() => setAnswers((a) => ({ ...a, [it.key]: v }))} />
                  {label}
                </label>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <label className={cn(lbl, "block")}>
        Observaciones {failed.length > 0 && "* (describa la falla)"}
        <textarea className={textareaClass} rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      {failed.length > 0 && (
        <p role="alert" className="text-sm text-destructive">
          NO APTO: el equipo sale de servicio (queda en mantenimiento) y Almacén no lo despacha.
        </p>
      )}
      <ActionMessage message={message} onClose={clear} />
      <div className="flex justify-end">
        <Button type="submit" variant="brand" disabled={pending || !resourceId || unanswered.length > 0 || (failed.length > 0 && notes.trim().length < 3)}>
          {pending ? <Loader2 className="animate-spin" /> : <ClipboardCheck />} Registrar inspección
        </Button>
      </div>
    </form>
  );
}

export function ColorCodeEditor({ code, canEdit }: { code: ColorOfMonth[]; canEdit: boolean }) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [rows, setRows] = React.useState(code);
  return (
    <div className="space-y-2">
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {rows.map((c, i) => (
          <li key={i} className="flex items-center gap-2 rounded-md border bg-card px-2 py-1.5 text-sm">
            <span className="w-20 text-xs text-muted-foreground">{MONTH_NAMES[i]}</span>
            {canEdit ? (
              <>
                <input
                  type="color"
                  value={c.hex}
                  aria-label={`Color de ${MONTH_NAMES[i]}`}
                  className="h-7 w-9 cursor-pointer rounded border"
                  onChange={(e) => setRows((r) => r.map((x, j) => (j === i ? { ...x, hex: e.target.value } : x)))}
                />
                <Input className="h-7" value={c.name} maxLength={30} aria-label={`Nombre del color de ${MONTH_NAMES[i]}`} onChange={(e) => setRows((r) => r.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              </>
            ) : (
              <>
                <span className="size-5 rounded border" style={{ backgroundColor: c.hex }} aria-hidden />
                {c.name}
              </>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => saveColorCodeAction(rows), { onOk: () => router.refresh() })}>
            {pending ? <Loader2 className="animate-spin" /> : <Palette />} Guardar código de colores
          </Button>
          <ActionMessage message={message} onClose={clear} className="flex-1" />
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
//  Entrega de EPP
// -----------------------------------------------------------------------------

type PpeRow = { key: string; item: string; qty: number; size: string };

export function PpeForm({ employees, today }: { employees: EmployeeOption[]; today: string }) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [employee, setEmployee] = React.useState<string[]>([]);
  const [deliveredOn, setDate] = React.useState(today);
  const [reason, setReason] = React.useState("INGRESO");
  const [items, setItems] = React.useState<PpeRow[]>([{ key: uid("ep"), item: PPE_CATALOG[0]!, qty: 1, size: "" }]);
  const [notes, setNotes] = React.useState("");
  const [signature, setSignature] = React.useState<string | null>(null);
  const [padKey, setPadKey] = React.useState(0);
  const worker = employees.find((e) => e.id === employee[0]);
  const setItem = (key: string, patch: Partial<PpeRow>) => setItems((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  return (
    <form
      className="space-y-4 rounded-md border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!worker) return;
        run(
          () =>
            createPpeAction({
              employeeId: worker.id,
              deliveredOn,
              reason,
              items: items.map((i) => ({ item: i.item, qty: i.qty, size: i.size || null })),
              notes: notes || null,
              signature: { signerName: worker.name, dataUrl: signature },
            }),
          {
            onOk: () => {
              setEmployee([]);
              setNotes("");
              setSignature(null);
              setPadKey((k) => k + 1);
              router.refresh();
            },
          },
        );
      }}
    >
      <p className="text-xs font-medium text-muted-foreground">Trabajador *</p>
      <WorkerPicker employees={employees} value={employee} onChange={setEmployee} requireFit={false} max={1} />
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={lbl}>
          Fecha de entrega *
          <Input type="date" value={deliveredOn} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label className={lbl}>
          Motivo
          <select className={selectClass} value={reason} onChange={(e) => setReason(e.target.value)}>
            {Object.entries(PPE_REASONS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className={lbl}>
          Observaciones
          <Input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
        </label>
      </div>
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">EPP entregado *</p>
        {items.map((it) => (
          <div key={it.key} className="flex flex-wrap items-center gap-2">
            <Input className="min-w-56 flex-1" list="ppe-catalog" value={it.item} maxLength={120} aria-label="EPP" onChange={(e) => setItem(it.key, { item: e.target.value })} />
            <Input type="number" min={1} max={100} className="w-20" aria-label="Cantidad" value={it.qty} onChange={(e) => setItem(it.key, { qty: Math.max(1, Number(e.target.value) || 1) })} />
            <Input className="w-24" placeholder="Talla" aria-label="Talla" maxLength={20} value={it.size} onChange={(e) => setItem(it.key, { size: e.target.value })} />
            <Button type="button" size="icon" variant="ghost" aria-label="Quitar" disabled={items.length === 1} onClick={() => setItems((r) => r.filter((x) => x.key !== it.key))}>
              <Trash2 />
            </Button>
          </div>
        ))}
        <datalist id="ppe-catalog">
          {PPE_CATALOG.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        <Button type="button" size="sm" variant="outline" onClick={() => setItems((r) => [...r, { key: uid("ep"), item: "", qty: 1, size: "" }])}>
          <Plus /> Agregar EPP
        </Button>
      </div>
      <div className="max-w-lg">
        <SignaturePad key={padKey} label={worker ? `Firma de ${worker.name} (recibí conforme)` : "Firma del trabajador"} onChange={setSignature} disabled={!worker} />
      </div>
      <ActionMessage message={message} onClose={clear} />
      <div className="flex justify-end">
        <Button type="submit" variant="brand" disabled={pending || !worker || !signature || items.some((i) => i.item.trim().length < 2)}>
          {pending ? <Loader2 className="animate-spin" /> : <HardHat />} Registrar entrega
        </Button>
      </div>
    </form>
  );
}

// -----------------------------------------------------------------------------
//  Inducción
// -----------------------------------------------------------------------------

export function InductionForm({ employees, today }: { employees: EmployeeOption[]; today: string }) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [employee, setEmployee] = React.useState<string[]>([]);
  const [completedAt, setDate] = React.useState(today);
  const [name, setName] = React.useState("Inducción de seguridad (SSOMA)");
  const [hours, setHours] = React.useState(8);
  const [provider, setProvider] = React.useState("");
  const [expiresAt, setExpires] = React.useState("");
  return (
    <form
      className="space-y-3 rounded-md border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => createInductionAction({ employeeId: employee[0], completedAt, name, hours, provider: provider || null, expiresAt: expiresAt || null }), {
          onOk: () => {
            setEmployee([]);
            router.refresh();
          },
        });
      }}
    >
      <p className="text-xs font-medium text-muted-foreground">Trabajador *</p>
      <WorkerPicker employees={employees} value={employee} onChange={setEmployee} requireFit={false} max={1} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className={cn(lbl, "lg:col-span-2")}>
          Inducción *
          <Input value={name} maxLength={160} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label className={lbl}>
          Fecha *
          <Input type="date" value={completedAt} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label className={lbl}>
          Horas *
          <Input type="number" min={0.5} max={200} step={0.5} value={hours} onChange={(e) => setHours(Number(e.target.value) || 0)} />
        </label>
        <label className={lbl}>
          Vence
          <Input type="date" value={expiresAt} onChange={(e) => setExpires(e.target.value)} />
        </label>
        <label className={cn(lbl, "lg:col-span-2")}>
          Dictada por
          <Input value={provider} maxLength={120} placeholder="Supervisor SSOMA / cliente" onChange={(e) => setProvider(e.target.value)} />
        </label>
      </div>
      <ActionMessage message={message} onClose={clear} />
      <div className="flex justify-end">
        <Button type="submit" variant="brand" disabled={pending || employee.length === 0 || !(hours >= 0.5)}>
          {pending ? <Loader2 className="animate-spin" /> : <GraduationCap />} Registrar inducción
        </Button>
      </div>
    </form>
  );
}

