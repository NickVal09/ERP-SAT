"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ClipboardList, Loader2, Plus, Trash2 } from "lucide-react";
import { createAtsAction } from "@/app/(erp)/ssoma/actions";
import { Section } from "@/components/erp/page-parts";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { selectClass, textareaClass } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PPE_CATALOG } from "@/lib/ssoma/catalog";
import { cn, uid } from "@/lib/utils";
import type { EmployeeOption, TaskOption, WorkOrderOption } from "@/server/ssoma/ssoma.queries";
import { SignatureField, type SignatureValue } from "./signature-pad";
import { WorkerPicker } from "./worker-picker";

type Step = { key: string; step: string; hazards: string; controls: string };
const newStep = (p: Partial<Step> = {}): Step => ({ key: uid("st"), step: "", hazards: "", controls: "", ...p });
const BASE_PPE = ["Casco de seguridad con barbiquejo", "Lentes de seguridad", "Zapatos de seguridad dieléctricos", "Guantes de cuero", "Ropa de trabajo con cintas reflectivas"];

/** ATS rápido: pasos de la tarea con peligros y controles (sugeridos desde los PETS de la partida). */
export function AtsForm({
  workOrders,
  tasks,
  employees,
  today,
  userName,
  defaultWorkOrderId,
}: {
  workOrders: WorkOrderOption[];
  tasks: Record<string, TaskOption[]>;
  employees: EmployeeOption[];
  today: string;
  userName: string;
  defaultWorkOrderId?: string;
}) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [workOrderId, setWorkOrderId] = React.useState(defaultWorkOrderId ?? workOrders[0]?.id ?? "");
  const woTasks = tasks[workOrderId] ?? [];
  const [workDate, setWorkDate] = React.useState(today);
  const [shift, setShift] = React.useState<"DIA" | "NOCHE">("DIA");
  const [wbsItemId, setWbsItemId] = React.useState("");
  const [activity, setActivity] = React.useState("");
  const [location, setLocation] = React.useState(workOrders.find((w) => w.id === workOrderId)?.functionalLocation ?? "");
  const [steps, setSteps] = React.useState<Step[]>([newStep()]);
  const [ppe, setPpe] = React.useState<string[]>(BASE_PPE);
  const [workerIds, setWorkerIds] = React.useState<string[]>([]);
  const [sig, setSig] = React.useState<SignatureValue>({ signerName: userName, dataUrl: null });

  const chooseTask = (id: string) => {
    setWbsItemId(id);
    const t = woTasks.find((x) => x.wbsItemId === id);
    if (!t) return;
    setActivity(t.description);
    // Peligros y controles de los PETS de la partida como punto de partida
    if (t.hazards.length && steps.every((s) => !s.step && !s.hazards && !s.controls)) {
      setSteps(t.hazards.slice(0, 12).map((h) => newStep({ hazards: h.hazard, controls: h.control })));
    }
  };
  const setStep = (key: string, patch: Partial<Step>) => setSteps((s) => s.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const incomplete = steps.some((s) => s.step.trim().length < 2 || s.hazards.trim().length < 2 || s.controls.trim().length < 2);
  const lbl = "space-y-1 text-xs font-medium text-muted-foreground";

  const submit = () =>
    run(
      () =>
        createAtsAction({
          workOrderId,
          workDate,
          shift,
          wbsItemId: wbsItemId || null,
          activity,
          location: location || null,
          steps: steps.map(({ step, hazards, controls }) => ({ step, hazards, controls })),
          ppe,
          workerIds,
          signature: { signerName: sig.signerName, dataUrl: sig.dataUrl },
        }),
      { onOk: (res) => router.push(`/ssoma/ats/${res.id}`) },
    );

  if (workOrders.length === 0) return <p className="rounded-md border p-6 text-center text-sm text-muted-foreground">No hay órdenes de trabajo abiertas a su cargo.</p>;

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Section title="1. Tarea">
        <div className="grid gap-3 rounded-md border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className={cn(lbl, "sm:col-span-2")}>
            Orden de trabajo *
            <select
              className={selectClass}
              value={workOrderId}
              onChange={(e) => {
                setWorkOrderId(e.target.value);
                setWbsItemId("");
                setWorkerIds([]);
                setLocation(workOrders.find((w) => w.id === e.target.value)?.functionalLocation ?? "");
              }}
            >
              {workOrders.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.number} · {w.title}
                </option>
              ))}
            </select>
          </label>
          <label className={lbl}>
            Fecha *
            <Input type="date" value={workDate} onChange={(e) => setWorkDate(e.target.value)} required />
          </label>
          <label className={lbl}>
            Turno
            <select className={selectClass} value={shift} onChange={(e) => setShift(e.target.value as "DIA" | "NOCHE")}>
              <option value="DIA">Día</option>
              <option value="NOCHE">Noche</option>
            </select>
          </label>
          <label className={cn(lbl, "sm:col-span-2")}>
            Partida
            <select className={selectClass} value={wbsItemId} onChange={(e) => chooseTask(e.target.value)}>
              <option value="">— Actividad general —</option>
              {woTasks.map((t) => (
                <option key={t.wbsItemId} value={t.wbsItemId}>
                  {t.code} · {t.description}
                </option>
              ))}
            </select>
          </label>
          <label className={lbl}>
            Actividad *
            <Input value={activity} maxLength={300} onChange={(e) => setActivity(e.target.value)} required />
          </label>
          <label className={lbl}>
            Lugar
            <Input value={location} maxLength={200} onChange={(e) => setLocation(e.target.value)} />
          </label>
        </div>
      </Section>

      <Section
        title="2. Pasos, peligros y controles"
        actions={
          <Button type="button" size="sm" variant="outline" onClick={() => setSteps((s) => [...s, newStep()])}>
            <Plus /> Paso
          </Button>
        }
      >
        <div className="space-y-2">
          {steps.map((s, i) => (
            <div key={s.key} className="grid gap-2 rounded-md border bg-card p-3 md:grid-cols-[2rem_1fr_1fr_1.4fr_auto]">
              <span className="pt-6 text-center font-mono text-sm text-muted-foreground">{i + 1}</span>
              <label className={lbl}>
                Paso de la tarea *
                <textarea className={textareaClass} rows={2} maxLength={300} value={s.step} onChange={(e) => setStep(s.key, { step: e.target.value })} />
              </label>
              <label className={lbl}>
                Peligros / riesgos *
                <textarea className={textareaClass} rows={2} maxLength={500} value={s.hazards} onChange={(e) => setStep(s.key, { hazards: e.target.value })} />
              </label>
              <label className={lbl}>
                Controles *
                <textarea className={textareaClass} rows={2} maxLength={800} value={s.controls} onChange={(e) => setStep(s.key, { controls: e.target.value })} />
              </label>
              <Button type="button" size="icon" variant="ghost" className="mt-5" aria-label={`Quitar paso ${i + 1}`} disabled={steps.length === 1} onClick={() => setSteps((x) => x.filter((y) => y.key !== s.key))}>
                <Trash2 />
              </Button>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Al elegir la partida se cargan los peligros y controles de sus PETS: escriba el paso de la tarea en cada fila.</p>
      </Section>

      <Section title="3. EPP requerido">
        <div className="flex flex-wrap gap-2">
          {PPE_CATALOG.map((p) => (
            <label key={p} className="flex cursor-pointer items-center gap-1.5 rounded-md border bg-card px-2 py-1 text-sm">
              <input type="checkbox" checked={ppe.includes(p)} onChange={(e) => setPpe((x) => (e.target.checked ? [...x, p] : x.filter((y) => y !== p)))} />
              {p}
            </label>
          ))}
        </div>
      </Section>

      <Section title="4. Cuadrilla que participa">
        <WorkerPicker employees={employees} workOrderId={workOrderId} value={workerIds} onChange={setWorkerIds} />
      </Section>

      <Section title="5. Firma del supervisor responsable">
        <div className="max-w-lg">
          <SignatureField value={sig} onChange={setSig} label="Firma del supervisor" />
        </div>
      </Section>

      <ActionMessage message={message} onClose={clear} />
      <div className="flex justify-end">
        <Button type="submit" variant="brand" disabled={pending || incomplete || workerIds.length === 0 || !activity.trim() || !sig.dataUrl || sig.signerName.trim().length < 3}>
          {pending ? <Loader2 className="animate-spin" /> : <ClipboardList />} Registrar ATS
        </Button>
      </div>
    </form>
  );
}
