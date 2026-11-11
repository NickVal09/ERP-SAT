"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { FileWarning, Loader2 } from "lucide-react";
import { createPermitAction } from "@/app/(erp)/ssoma/actions";
import { Section } from "@/components/erp/page-parts";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { selectClass, textareaClass } from "@/components/masters/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { checklistIssues, PETAR_CHECKLIST, PETAR_LABEL, PETAR_PPE, PETAR_TYPES, type ChecklistAnswer, type PetarType } from "@/lib/ssoma/catalog";
import { cn } from "@/lib/utils";
import type { EmployeeOption, TaskOption, WorkOrderOption } from "@/server/ssoma/ssoma.queries";
import { WorkerPicker } from "./worker-picker";

const ANSWERS: { v: ChecklistAnswer; label: string }[] = [
  { v: "SI", label: "Sí" },
  { v: "NO", label: "No" },
  { v: "NA", label: "N.A." },
];

/** Formulario rápido de PETAR (antes de iniciar el trabajo de alto riesgo). */
export function PermitForm({
  workOrders,
  tasks,
  employees,
  today,
  defaultWorkOrderId,
  defaultType,
}: {
  workOrders: WorkOrderOption[];
  tasks: Record<string, TaskOption[]>;
  employees: EmployeeOption[];
  today: string;
  defaultWorkOrderId?: string;
  defaultType?: PetarType;
}) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [workOrderId, setWorkOrderId] = React.useState(defaultWorkOrderId ?? workOrders[0]?.id ?? "");
  const woTasks = React.useMemo(() => tasks[workOrderId] ?? [], [tasks, workOrderId]);
  const firstType = defaultType ?? woTasks.flatMap((t) => t.petar)[0] ?? "ALTURA";
  const [type, setType] = React.useState<PetarType>(firstType);
  const [workDate, setWorkDate] = React.useState(today);
  const [startTime, setStartTime] = React.useState("08:00");
  const [endTime, setEndTime] = React.useState("17:00");
  const [location, setLocation] = React.useState(workOrders.find((w) => w.id === workOrderId)?.functionalLocation ?? "");
  const [description, setDescription] = React.useState("");
  const [wbsItemIds, setWbsItemIds] = React.useState<string[]>([]);
  const [workerIds, setWorkerIds] = React.useState<string[]>([]);
  const [answers, setAnswers] = React.useState<Record<string, ChecklistAnswer>>({});
  const [ppe, setPpe] = React.useState<string[]>(PETAR_PPE[firstType]);

  // Al cambiar de OT o de tipo: partidas que exigen ese PETAR y su EPP
  React.useEffect(() => {
    setWbsItemIds(woTasks.filter((t) => t.petar.includes(type)).map((t) => t.wbsItemId));
  }, [woTasks, type]);
  const changeType = (t: PetarType) => {
    setType(t);
    setAnswers({});
    setPpe(PETAR_PPE[t]);
  };
  const changeWorkOrder = (id: string) => {
    setWorkOrderId(id);
    setLocation(workOrders.find((w) => w.id === id)?.functionalLocation ?? "");
    setWorkerIds([]);
  };

  const items = PETAR_CHECKLIST[type];
  const issues = checklistIssues(items, answers);
  const noAnswers = items.filter((i) => answers[i.key] === "NO");
  const lbl = "space-y-1 text-xs font-medium text-muted-foreground";

  const submit = () =>
    run(
      () =>
        createPermitAction({
          workOrderId,
          type,
          workDate,
          startTime: startTime || null,
          endTime: endTime || null,
          location,
          description,
          wbsItemIds,
          workerIds,
          checklist: answers,
          ppe,
        }),
      { onOk: (res) => router.push(`/ssoma/petar/${res.id}`) },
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
      <Section title="1. Trabajo a autorizar">
        <div className="grid gap-3 rounded-md border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className={cn(lbl, "sm:col-span-2")}>
            Orden de trabajo *
            <select className={selectClass} value={workOrderId} onChange={(e) => changeWorkOrder(e.target.value)}>
              {workOrders.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.number} · {w.title}
                </option>
              ))}
            </select>
          </label>
          <label className={cn(lbl, "sm:col-span-2")}>
            Tipo de PETAR *
            <select className={selectClass} value={type} onChange={(e) => changeType(e.target.value as PetarType)}>
              {PETAR_TYPES.map((t) => (
                <option key={t} value={t}>
                  {PETAR_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
          <label className={lbl}>
            Fecha *
            <Input type="date" value={workDate} onChange={(e) => setWorkDate(e.target.value)} required />
          </label>
          <label className={lbl}>
            Hora de inicio
            <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
          </label>
          <label className={lbl}>
            Hora de término
            <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
          </label>
          <label className={lbl}>
            Lugar exacto *
            <Input value={location} maxLength={200} placeholder="Nave de molienda, eje C-4, nivel +6,00" onChange={(e) => setLocation(e.target.value)} required />
          </label>
          <label className={cn(lbl, "sm:col-span-2 lg:col-span-4")}>
            Descripción del trabajo *
            <textarea className={textareaClass} rows={2} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} required />
          </label>
        </div>
      </Section>

      <Section title="2. Partidas cubiertas">
        {woTasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">La OT no tiene partidas.</p>
        ) : (
          <ul className="grid max-h-60 gap-1 overflow-auto rounded-md border bg-card p-2 md:grid-cols-2">
            {woTasks.map((t) => (
              <li key={t.wbsItemId}>
                <label className="flex cursor-pointer items-start gap-2 rounded px-1 py-0.5 text-sm hover:bg-muted/50">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={wbsItemIds.includes(t.wbsItemId)}
                    onChange={(e) => setWbsItemIds((ids) => (e.target.checked ? [...ids, t.wbsItemId] : ids.filter((x) => x !== t.wbsItemId)))}
                  />
                  <span>
                    <span className="font-mono text-xs">{t.code}</span> {t.description}
                    {t.petar.includes(type) && <span className="ml-1 text-xs font-medium text-amber-700 dark:text-amber-300">exige este PETAR</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">Sin partidas marcadas, el permiso cubre toda la OT en la fecha.</p>
      </Section>

      <Section title="3. Personal autorizado (SCTR y EMO vigentes)">
        <WorkerPicker employees={employees} workOrderId={workOrderId} value={workerIds} onChange={setWorkerIds} />
      </Section>

      <Section title="4. Verificación de condiciones críticas">
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[640px] text-sm">
            <tbody className="divide-y">
              {items.map((it) => (
                <tr key={it.key} className={cn(answers[it.key] === "NO" && "bg-destructive/5")}>
                  <td className="px-3 py-2">{it.label}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <span className="inline-flex gap-1" role="radiogroup" aria-label={it.label}>
                      {ANSWERS.map((a) => (
                        <label
                          key={a.v}
                          className={cn(
                            "cursor-pointer rounded border px-2.5 py-1 text-xs font-medium",
                            answers[it.key] === a.v
                              ? a.v === "NO"
                                ? "border-destructive bg-destructive text-white"
                                : "border-brand-blue bg-brand-blue text-white"
                              : "hover:bg-muted",
                          )}
                        >
                          <input type="radio" className="sr-only" name={it.key} checked={answers[it.key] === a.v} onChange={() => setAnswers((x) => ({ ...x, [it.key]: a.v }))} />
                          {a.label}
                        </label>
                      ))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {noAnswers.length > 0 && (
          <p role="alert" className="text-sm text-destructive">
            Condición crítica en NO: el trabajo no procede hasta corregirla ({noAnswers.map((i) => i.label).join("; ")}).
          </p>
        )}
      </Section>

      <Section title="5. EPP específico verificado">
        <div className="flex flex-wrap gap-2">
          {PETAR_PPE[type].map((p) => (
            <label key={p} className="flex cursor-pointer items-center gap-1.5 rounded-md border bg-card px-2 py-1 text-sm">
              <input type="checkbox" checked={ppe.includes(p)} onChange={(e) => setPpe((x) => (e.target.checked ? [...x, p] : x.filter((y) => y !== p)))} />
              {p}
            </label>
          ))}
        </div>
      </Section>

      <ActionMessage message={message} onClose={clear} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto text-xs text-muted-foreground">
          Luego firman el supervisor SSOMA y el residente de obra en la pantalla (firma táctil): con ambas firmas el PETAR queda autorizado.
        </span>
        <Button type="submit" variant="brand" disabled={pending || issues.length > 0 || workerIds.length === 0 || !location.trim() || !description.trim()}>
          {pending ? <Loader2 className="animate-spin" /> : <FileWarning />} Emitir PETAR
        </Button>
      </div>
    </form>
  );
}
