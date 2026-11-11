"use client";

/**
 * Informe diario de campo (parte diario, formato SAT-CPP-IF-1026-003), pensado
 * para llenarse en menos de 3 minutos desde el teléfono:
 *   1. Datos generales: OT, TAG / equipo intervenido, tipo de mantenimiento, taller, fecha, turno y horario
 *   2. Checklist rápido (Sí / No) y SSOMA: charla de 5 minutos, ATS, PETAR
 *   3. Resumen de actividades (lista numerada)
 *   4. Observaciones y hallazgos
 *   5. Mediciones / pruebas (opcional, error % automático)
 *   6. Avance por partida, personal, equipos e instrumentos, materiales y repuestos
 *      — SOLO los recursos de la OT: cuadrilla asignada, equipos despachados y
 *        materiales despachados con vale de salida
 *   7. Evidencias: hasta 6 fotos comprimidas en el navegador (WebP), con pie de foto obligatorio
 * El costo lo calcula el servidor con las tarifas del APU; el parte cuenta en la
 * Curva S recién cuando lo aprueba el residente o el gerente técnico.
 */
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, ArrowDown, ArrowUp, Camera, ClipboardCheck, FileText, Gauge, HardHat, ImagePlus, ListOrdered, Loader2, Package, Plus, Save, Send, Trash2, Truck, Users,
  type LucideIcon,
} from "lucide-react";
import { saveDailyLogAction } from "@/app/(erp)/operaciones/actions";
import { checkDailyLogGateAction } from "@/app/(erp)/ssoma/actions";
import { SafetyGatePanel } from "@/components/ssoma/gate-panel";
import type { GateItem } from "@/lib/ssoma/gate";
import { guidesFor } from "@/lib/library/procedures";
import { EmptyRow, NUM, Section, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { selectClass, textareaClass } from "@/components/masters/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Hint } from "@/components/ui/tooltip";
import { fieldFitness } from "@/lib/hr/tareo";
import { compressImage, MAX_SIDE } from "@/lib/images/compress-image";
import { DAILY_LOG_CHECK_LABEL, MAINTENANCE_TYPE_LABEL, SAFETY_CHECK_LABEL, WORKSHOP_LABEL } from "@/lib/labels";
import { assignmentCovers, DAILY_LOG_CHECKS, measurementError, MEASUREMENT_UNITS, type DailyLogCheck } from "@/lib/operations/daily-log-fields";
import { DAILY_LOG_HELP, type HelpText } from "@/lib/ui/help-texts";
import type { DailyLogInput } from "@/lib/validation/operations";
import { cn, fmt, uid } from "@/lib/utils";
import type { DailyLogFormData } from "@/server/operations/operations.queries";
import { QtyInput } from "./qty-input";

type SafetyCheck = NonNullable<DailyLogInput["atsCheck"]>;
type Maintenance = NonNullable<DailyLogInput["maintenanceType"]>;
type Workshop = NonNullable<DailyLogInput["workshop"]>;
const SAFETY_CHECKS: SafetyCheck[] = ["CUMPLE", "NO_CUMPLE", "NO_APLICA"];

type LaborRow = {
  key: string;
  employeeId: string;
  resourceId: string;
  wbsItemId: string;
  workerName: string;
  headcount: number | null;
  normalHours: number | null;
  overtime25Hours: number | null;
  overtime35Hours: number | null;
  /** Cuadrilla genérica por cargo de un parte antiguo (ya no se agregan nuevas) */
  legacyCrew: boolean;
};
type EquipmentRow = { key: string; resourceId: string; wbsItemId: string; operatingHours: number | null; standbyHours: number | null };
type MaterialEntry = { quantity: number | null; wbsItemId: string };
type ActivityRow = { key: string; text: string };
type MeasurementRow = { key: string; item: string; unit: string; value: string; reference: string };
type PhotoItem = { key: string; id: string | null; url: string; caption: string; blob: Blob | null; ext: string; size: number | null; width: number | null; height: number | null };

const MAX_PHOTOS = 6;
const n = (v: number | null) => v ?? 0;
const SMALL = "h-9 text-sm";
const label = "space-y-1 text-xs font-medium text-muted-foreground";

const newLabor = (patch: Partial<LaborRow> = {}): LaborRow => ({
  key: uid("mo"), employeeId: "", resourceId: "", wbsItemId: "", workerName: "", headcount: 1, normalHours: 8, overtime25Hours: null, overtime35Hours: null, legacyCrew: false, ...patch,
});
const newEquipment = (resourceId = ""): EquipmentRow => ({ key: uid("eq"), resourceId, wbsItemId: "", operatingHours: 8, standbyHours: null });
const newActivity = (text = ""): ActivityRow => ({ key: uid("ac"), text });
const newMeasurement = (): MeasurementRow => ({ key: uid("md"), item: "", unit: "", value: "", reference: "" });

export function DailyLogForm({ data }: { data: DailyLogFormData }) {
  const router = useRouter();
  const { workOrder, tasks, defaults } = data;
  const log = data.log;
  const { run, pending, message, setMessage, clear } = useAction();
  const crewById = React.useMemo(() => new Map(data.crew.map((c) => [c.employeeId, c])), [data.crew]);
  const equipmentById = React.useMemo(() => new Map(data.equipment.map((e) => [e.resourceId, e])), [data.equipment]);

  // 1. Datos generales
  const [logDate, setLogDate] = React.useState(log?.logDate ?? data.today);
  const [shift, setShift] = React.useState<"DIA" | "NOCHE">(log?.shift ?? "DIA");
  const [shiftStart, setShiftStart] = React.useState(log ? (log.shiftStart ?? "") : (defaults.shiftStart ?? ""));
  const [shiftEnd, setShiftEnd] = React.useState(log ? (log.shiftEnd ?? "") : (defaults.shiftEnd ?? ""));
  const [equipmentTag, setEquipmentTag] = React.useState(log ? (log.equipmentTag ?? workOrder.equipmentTag ?? "") : (defaults.equipmentTag ?? ""));
  const [maintenanceType, setMaintenanceType] = React.useState<Maintenance | null>(log ? log.maintenanceType : defaults.maintenanceType);
  const [workshop, setWorkshop] = React.useState<Workshop | null>(log ? log.workshop : defaults.workshop);
  // 2. Checklist y SSOMA
  const [checks, setChecks] = React.useState<Record<DailyLogCheck, boolean | null>>({
    equipmentRunning: log?.equipmentRunning ?? null,
    lotoExecuted: log?.lotoExecuted ?? null,
    toolsComplete: log?.toolsComplete ?? null,
    sparesAvailable: log?.sparesAvailable ?? null,
  });
  const [talkTopic, setTalkTopic] = React.useState(log?.talkTopic ?? "");
  const [talkAttendees, setTalkAttendees] = React.useState<number | null>(log?.talkAttendees ?? null);
  const [atsCheck, setAtsCheck] = React.useState<SafetyCheck | "">(log?.atsCheck ?? "");
  const [petarCheck, setPetarCheck] = React.useState<SafetyCheck | "">(log?.petarCheck ?? "");
  const [weather, setWeather] = React.useState(log?.weather ?? "");
  const [interferences, setInterferences] = React.useState(log?.interferences ?? "");
  const [safetyNotes, setSafetyNotes] = React.useState(log?.safetyNotes ?? "");
  const [incidents, setIncidents] = React.useState(log?.incidents ?? "");
  // 3–5. Actividades, hallazgos y mediciones (partes antiguos: observaciones generales → hallazgos)
  const [activities, setActivities] = React.useState<ActivityRow[]>(() => (log?.activities.length ? log.activities.map((a) => newActivity(a)) : [newActivity()]));
  const [findings, setFindings] = React.useState(log ? (log.findings ?? log.notes ?? "") : "");
  const [measurements, setMeasurements] = React.useState<MeasurementRow[]>(() =>
    (log?.measurements ?? []).map((m) => ({ key: uid("md"), item: m.item, unit: m.unit, value: m.value, reference: m.reference ?? "" })),
  );
  // 6. Avance y recursos
  const [progress, setProgress] = React.useState<Record<string, number | null>>(log?.progress ?? {});
  const [labor, setLabor] = React.useState<LaborRow[]>(() => {
    if (log) {
      return log.labor.map((l) =>
        newLabor({
          employeeId: l.employeeId ?? "", resourceId: l.resourceId, wbsItemId: l.wbsItemId ?? "", workerName: l.employeeId ? "" : (l.workerName ?? ""), headcount: l.headcount,
          normalHours: l.normalHours, overtime25Hours: l.overtime25Hours || null, overtime35Hours: l.overtime35Hours || null, legacyCrew: !l.employeeId,
        }),
      );
    }
    // Parte nuevo: la cuadrilla de la OT habilitada hoy, lista para ajustar horas o quitar ausentes
    return data.crew
      .filter((c) => !c.legacy && c.periods.some((p) => assignmentCovers(p, data.today)) && fieldFitness({ ...c }, data.today).ok)
      .map((c) => newLabor({ employeeId: c.employeeId, resourceId: c.laborResourceId ?? "" }));
  });
  const [equipment, setEquipment] = React.useState<EquipmentRow[]>(() =>
    (log?.equipment ?? []).map((e) => ({ key: uid("eq"), resourceId: e.resourceId, wbsItemId: e.wbsItemId ?? "", operatingHours: e.operatingHours, standbyHours: e.standbyHours || null })),
  );
  const [materials, setMaterials] = React.useState<Record<string, MaterialEntry>>(() => {
    const out: Record<string, MaterialEntry> = {};
    for (const m of log?.materials ?? []) {
      const cur = out[m.resourceId];
      out[m.resourceId] = { quantity: (cur?.quantity ?? 0) + m.quantity, wbsItemId: cur?.wbsItemId || (m.wbsItemId ?? "") };
    }
    return out;
  });
  // 7. Evidencias
  const [photos, setPhotos] = React.useState<PhotoItem[]>(() =>
    (log?.photos ?? []).map((p) => ({ key: p.id, id: p.id, url: p.url, caption: p.caption, blob: null, ext: "", size: p.sizeBytes, width: p.width, height: p.height })),
  );
  const [compressing, setCompressing] = React.useState(0);
  const cameraInput = React.useRef<HTMLInputElement>(null);
  const galleryInput = React.useRef<HTMLInputElement>(null);

  // Libera las vistas previas locales al salir
  const photosRef = React.useRef(photos);
  photosRef.current = photos;
  React.useEffect(() => () => photosRef.current.forEach((p) => p.blob && URL.revokeObjectURL(p.url)), []);

  // Foco en la actividad recién agregada
  const activityRefs = React.useRef(new Map<string, HTMLInputElement>());
  const [focusActivity, setFocusActivity] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!focusActivity) return;
    activityRefs.current.get(focusActivity)?.focus();
    setFocusActivity(null);
  }, [focusActivity]);

  // Recursos de la OT vigentes a la fecha del parte
  const keptEmployees = React.useMemo(() => new Set((log?.labor ?? []).flatMap((l) => (l.employeeId ? [l.employeeId] : []))), [log]);
  const crewOnDate = data.crew.filter((c) => c.periods.some((p) => assignmentCovers(p, logDate)) || (c.legacy && keptEmployees.has(c.employeeId)));
  const inCrew = (employeeId: string) => {
    const c = crewById.get(employeeId);
    return !!c && (c.periods.some((p) => assignmentCovers(p, logDate)) || keptEmployees.has(employeeId));
  };

  const taken = data.taken.includes(`${logDate}|${shift}`);
  const progressCount = Object.values(progress).filter((v) => (v ?? 0) > 0).length;
  const laborHours = labor.reduce((s, r) => s + (r.employeeId ? 1 : n(r.headcount)) * (n(r.normalHours) + n(r.overtime25Hours) + n(r.overtime35Hours)), 0);
  const equipmentHours = equipment.reduce((s, r) => s + n(r.operatingHours), 0);

  const setLaborRow = (key: string, patch: Partial<LaborRow>) => setLabor((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const setEquipmentRow = (key: string, patch: Partial<EquipmentRow>) => setEquipment((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const setMaterial = (resourceId: string, patch: Partial<MaterialEntry>) =>
    setMaterials((m) => ({ ...m, [resourceId]: { quantity: m[resourceId]?.quantity ?? null, wbsItemId: m[resourceId]?.wbsItemId ?? "", ...patch } }));
  const setMeasurement = (key: string, patch: Partial<MeasurementRow>) => setMeasurements((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const chooseEmployee = (key: string, employeeId: string) => {
    const c = crewById.get(employeeId);
    setLaborRow(key, { employeeId, headcount: 1, workerName: "", resourceId: c?.laborResourceId ?? "" });
  };
  const loadCrew = () => {
    const present = new Set(labor.map((r) => r.employeeId).filter(Boolean));
    const add = crewOnDate.filter((c) => !present.has(c.employeeId)).map((c) => newLabor({ employeeId: c.employeeId, resourceId: c.laborResourceId ?? "" }));
    if (add.length === 0) setMessage({ kind: "error", text: "Toda la cuadrilla de la OT vigente en la fecha ya está en el parte." });
    setLabor((rows) => [...rows.filter((r) => r.employeeId || r.resourceId), ...add]);
  };
  const loadEquipment = () => {
    const present = new Set(equipment.map((r) => r.resourceId));
    const add = data.equipment.filter((e) => e.onSite && !present.has(e.resourceId)).map((e) => newEquipment(e.resourceId));
    if (add.length === 0) setMessage({ kind: "error", text: "Todos los equipos despachados a la OT ya están en el parte." });
    setEquipment((rows) => [...rows.filter((r) => r.resourceId), ...add]);
  };

  // Actividades: agregar (Enter), editar, quitar y reordenar
  const addActivityAfter = (key: string | null) => {
    const row = newActivity();
    setActivities((rows) => {
      const i = key ? rows.findIndex((r) => r.key === key) : rows.length - 1;
      return [...rows.slice(0, i + 1), row, ...rows.slice(i + 1)];
    });
    setFocusActivity(row.key);
  };
  const moveActivity = (index: number, delta: -1 | 1) =>
    setActivities((rows) => {
      const j = index + delta;
      if (j < 0 || j >= rows.length) return rows;
      const next = [...rows];
      [next[index], next[j]] = [next[j]!, next[index]!];
      return next;
    });
  const removeActivity = (key: string) => setActivities((rows) => (rows.length > 1 ? rows.filter((r) => r.key !== key) : [newActivity()]));

  const addFiles = async (files: FileList | null, input: HTMLInputElement | null) => {
    if (!files?.length) return;
    const room = MAX_PHOTOS - photos.length;
    const list = [...files].filter((f) => f.type.startsWith("image/")).slice(0, room);
    if (files.length > room) setMessage({ kind: "error", text: `Máximo ${MAX_PHOTOS} fotografías por parte: se agregaron ${list.length}.` });
    setCompressing((c) => c + list.length);
    for (const f of list) {
      try {
        const c = await compressImage(f, { format: "webp" });
        setPhotos((p) => [...p, { key: uid("ft"), id: null, url: URL.createObjectURL(c.blob), caption: "", blob: c.blob, ext: c.ext, size: c.blob.size, width: c.width, height: c.height }]);
      } catch (e) {
        setMessage({ kind: "error", text: e instanceof Error ? e.message : "No se pudo procesar la imagen." });
      } finally {
        setCompressing((x) => x - 1);
      }
    }
    if (input) input.value = "";
  };
  const removePhoto = (key: string) =>
    setPhotos((p) => {
      const x = p.find((y) => y.key === key);
      if (x?.blob) URL.revokeObjectURL(x.url);
      return p.filter((y) => y.key !== key);
    });

  // Validación local (el servidor vuelve a validar todo)
  const problems: string[] = [];
  if (taken) problems.push(`Ya existe un parte del ${fmt.date(logDate)} en el turno ${shift === "DIA" ? "día" : "noche"}.`);
  if (logDate > data.today) problems.push("El parte no puede tener fecha futura.");
  if (shiftStart && shiftEnd && shiftStart === shiftEnd) problems.push("La hora de inicio y fin del turno no pueden ser iguales.");
  const usedLabor = labor.filter((r) => r.employeeId || r.resourceId);
  const usedEquipment = equipment.filter((r) => r.resourceId);
  const usedMaterials = data.materials.flatMap((m) => {
    const e = materials[m.resourceId];
    return e && n(e.quantity) > 0 ? [{ ...m, quantity: n(e.quantity), wbsItemId: e.wbsItemId }] : [];
  });
  const usedActivities = activities.map((a) => a.text.trim()).filter(Boolean);
  const usedMeasurements = measurements.filter((m) => m.item.trim() || m.value.trim() || m.reference.trim());
  if (labor.some((r) => !r.employeeId && !r.legacyCrew)) problems.push("Elija el trabajador de cada fila de personal (o quite la fila).");
  if (usedLabor.some((r) => !r.resourceId)) problems.push("Elija el cargo de cada trabajador (su cargo no tiene tarifa enlazada).");
  if (usedLabor.some((r) => n(r.normalHours) + n(r.overtime25Hours) + n(r.overtime35Hours) <= 0)) problems.push("Cada fila de personal necesita horas trabajadas.");
  if (usedLabor.some((r) => n(r.normalHours) + n(r.overtime25Hours) + n(r.overtime35Hours) > 24)) problems.push("Una fila de personal tiene más de 24 horas.");
  if (usedLabor.some((r) => !r.employeeId && (!(n(r.headcount) >= 1) || !Number.isInteger(n(r.headcount))))) problems.push("La cantidad de personas debe ser un entero mayor o igual a 1.");
  const hoursByEmployee = new Map<string, number>();
  for (const r of usedLabor) if (r.employeeId) hoursByEmployee.set(r.employeeId, (hoursByEmployee.get(r.employeeId) ?? 0) + n(r.normalHours) + n(r.overtime25Hours) + n(r.overtime35Hours));
  if ([...hoursByEmployee.values()].some((h) => h > 24)) problems.push("Un trabajador suma más de 24 horas en el día.");
  const outOfCrew = [...new Set(usedLabor.flatMap((r) => (r.employeeId && !inCrew(r.employeeId) ? [crewById.get(r.employeeId)?.name ?? "Un trabajador"] : [])))];
  if (outOfCrew.length) problems.push(`No están en la cuadrilla de la OT el ${fmt.date(logDate)}: ${outOfCrew.join(", ")}. Retírelos o revise su asignación en el panel de la OT.`);
  const unfit = [
    ...new Set(
      usedLabor.flatMap((r) => {
        const c = r.employeeId ? crewById.get(r.employeeId) : undefined;
        return c && !fieldFitness({ ...c }, logDate).ok ? [c.name] : [];
      }),
    ),
  ];
  if (unfit.length) problems.push(`No habilitados para campo (SCTR / EMO): ${unfit.join(", ")}. Retírelos del parte o actualice su ficha en RR. HH.`);
  if (usedEquipment.some((r) => n(r.operatingHours) + n(r.standbyHours) <= 0)) problems.push("Cada equipo necesita horas de operación.");
  if (equipment.some((r) => !r.resourceId)) problems.push("Elija el equipo de cada fila (o quite la fila).");
  const overMaterials = usedMaterials.filter((m) => m.quantity > m.remaining + 1e-6);
  if (overMaterials.length) problems.push(`Consumo mayor al saldo despachado: ${overMaterials.map((m) => `${m.code} (disponible ${fmt.qty(m.remaining)} ${m.unit})`).join(", ")}.`);
  if (usedMeasurements.some((m) => !m.item.trim() || !m.value.trim())) problems.push("Complete el parámetro y el valor medido de cada medición (o quite la fila).");
  if (photos.some((p) => p.caption.trim().length < 5)) problems.push("Cada foto necesita su pie de foto o descripción técnica (mín. 5 caracteres).");
  const empty = usedActivities.length === 0 && progressCount === 0 && usedLabor.length === 0 && usedEquipment.length === 0 && usedMaterials.length === 0;

  // Verificación SSOMA en vivo (charla del turno, SCTR/EMO, PETAR de partidas de alto riesgo): bloquea el envío
  const gateEmployees = [...new Set(usedLabor.flatMap((r) => (r.employeeId ? [r.employeeId] : [])))].sort();
  const gateWbs = [
    ...new Set([
      ...Object.entries(progress).flatMap(([id, v]) => ((v ?? 0) > 0 ? [id] : [])),
      ...usedLabor.flatMap((r) => (r.wbsItemId ? [r.wbsItemId] : [])),
      ...usedEquipment.flatMap((r) => (r.wbsItemId ? [r.wbsItemId] : [])),
    ]),
  ].sort();
  const gateKey = JSON.stringify([logDate, shift, gateEmployees, gateWbs]);
  const [gate, setGate] = React.useState<{ items: GateItem[]; ok: boolean; talk: { topic: string; attendeeCount: number } | null } | null>(null);
  React.useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const [d, sh, employeeIds, wbsItemIds] = JSON.parse(gateKey) as [string, "DIA" | "NOCHE", string[], string[]];
        const res = await checkDailyLogGateAction({ workOrderId: workOrder.id, logDate: d, shift: sh, employeeIds, wbsItemIds });
        if (alive && res.ok) setGate({ items: res.items, ok: res.gateOk, talk: res.talk });
      } catch {
        // sin conexión: el servidor vuelve a verificar al enviar
      }
    }, 500);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [gateKey, workOrder.id]);
  const talkFromSsoma = gate?.talk ?? null;

  const save = (submit: boolean) => {
    const fd = new FormData();
    const photoPayload = photos.map((p, i) => {
      if (p.id) return { id: p.id, caption: p.caption.trim() };
      const key = `foto${i + 1}`;
      fd.append(key, p.blob!, `${key}.${p.ext || "jpg"}`);
      return { upload: key, caption: p.caption.trim() };
    });
    const input: DailyLogInput = {
      id: log?.id ?? null,
      workOrderId: workOrder.id,
      logDate,
      shift,
      shiftStart: shiftStart || null,
      shiftEnd: shiftEnd || null,
      equipmentTag: equipmentTag.trim() || null,
      maintenanceType,
      workshop,
      ...checks,
      activities: usedActivities,
      findings: findings.trim() || null,
      measurements: usedMeasurements.map((m) => ({ item: m.item.trim(), unit: m.unit.trim() || null, value: m.value.trim(), reference: m.reference.trim() || null })),
      weather: weather.trim() || null,
      // El resumen se arma con las actividades numeradas (en el servidor)
      summary: null,
      interferences: interferences.trim() || null,
      talkTopic: talkTopic.trim() || null,
      talkAttendees,
      atsCheck: atsCheck || null,
      petarCheck: petarCheck || null,
      safetyNotes: safetyNotes.trim() || null,
      incidents: incidents.trim() || null,
      // Partes antiguos: las observaciones generales pasaron a «Observaciones y hallazgos»
      notes: log && log.findings != null ? log.notes : null,
      submit,
      progress: Object.entries(progress)
        .filter(([, v]) => (v ?? 0) > 0)
        .map(([wbsItemId, v]) => ({ wbsItemId, executedQty: v ?? 0 })),
      labor: usedLabor.map((r) => ({
        employeeId: r.employeeId || null,
        resourceId: r.resourceId || null,
        wbsItemId: r.wbsItemId || null,
        workerName: r.employeeId ? null : r.workerName.trim() || null,
        headcount: r.employeeId ? 1 : n(r.headcount),
        normalHours: n(r.normalHours),
        overtime25Hours: n(r.overtime25Hours),
        overtime35Hours: n(r.overtime35Hours),
      })),
      equipment: usedEquipment.map((r) => ({ resourceId: r.resourceId, wbsItemId: r.wbsItemId || null, operatingHours: n(r.operatingHours), standbyHours: n(r.standbyHours) })),
      materials: usedMaterials.map((m) => ({ resourceId: m.resourceId, wbsItemId: m.wbsItemId || null, quantity: m.quantity })),
      photos: photoPayload,
    };
    fd.append("payload", JSON.stringify(input));
    run(() => saveDailyLogAction(fd), { onOk: (res) => router.push(`/operaciones/partes/${res.id}`) });
  };

  const taskOptions = (
    <>
      <option value="">— Sin partida (gasto común) —</option>
      {tasks.map((t) => (
        <option key={t.wbsItemId} value={t.wbsItemId}>
          {t.code} · {t.description}
        </option>
      ))}
    </>
  );
  const visibleMaterials = data.materials.filter((m) => m.remaining > 0 || n(materials[m.resourceId]?.quantity ?? null) > 0);
  const exhausted = data.materials.length - visibleMaterials.length;
  const extrasFilled = !!(weather || interferences || safetyNotes || incidents);
  const blocked = pending || compressing > 0 || problems.length > 0 || !workOrder.open;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(true);
      }}
      className="space-y-6 pb-4"
    >
      {log?.status === "OBSERVADO" && log.reviewNote && (
        <div role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-100">
          <p className="font-medium">Observado{log.reviewedBy ? ` por ${log.reviewedBy}` : ""}: corrija y vuelva a enviar.</p>
          <p className="mt-1 whitespace-pre-line">{log.reviewNote}</p>
        </div>
      )}
      {log?.status === "ENVIADO" && (
        <div role="status" className="rounded-md border border-sky-500/40 bg-sky-500/10 p-3 text-sm text-sky-900 dark:text-sky-100">
          <p className="font-medium">Este parte está enviado y pendiente de aprobación.</p>
          <p className="mt-1">
            Si lo guarda como borrador vuelve a «Borrador» y debe enviarse otra vez. Al reenviarlo conserva su número {log.number ? <span className="font-mono">{log.number}</span> : null}.
          </p>
        </div>
      )}

      {/* 1. Datos generales */}
      <Section title={<SectionTitle icon={FileText} n={1} text="Datos generales" />}>
        <div className="grid gap-3 rounded-md border bg-card p-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2 lg:col-span-4">
            <p className="text-xs font-medium text-muted-foreground">Orden de trabajo</p>
            <p className="text-sm">
              <span className="font-mono font-medium">{workOrder.number}</span> · {workOrder.title}
              {workOrder.location && <span className="text-muted-foreground"> · {workOrder.location}</span>}
            </p>
          </div>
          <label className={cn(label, "sm:col-span-2")}>
            <FieldLabel text="TAG / equipo intervenido" help={DAILY_LOG_HELP.equipmentTag} />
            <Input value={equipmentTag} maxLength={120} placeholder="MTR-101 · Motor del molino 2" onChange={(e) => setEquipmentTag(e.target.value)} />
          </label>
          <div className={label}>
            <FieldLabel text="Tipo de mantenimiento" help={DAILY_LOG_HELP.maintenanceType} />
            <Segmented<Maintenance> name="Tipo de mantenimiento" value={maintenanceType} onChange={setMaintenanceType} options={["PREVENTIVO", "CORRECTIVO"]} labels={MAINTENANCE_TYPE_LABEL} />
          </div>
          <div className={label}>
            <FieldLabel text="Taller" help={DAILY_LOG_HELP.workshop} />
            <Segmented<Workshop> name="Taller" value={workshop} onChange={setWorkshop} options={["ELECTRICO", "INSTRUMENTACION"]} labels={WORKSHOP_LABEL} />
          </div>
          <label className={label}>
            Fecha *
            <Input type="date" value={logDate} max={data.today} onChange={(e) => setLogDate(e.target.value)} required />
          </label>
          <div className={label}>
            Turno *
            <Segmented<"DIA" | "NOCHE"> name="Turno" value={shift} onChange={(v) => v && setShift(v)} options={["DIA", "NOCHE"]} labels={{ DIA: "Día", NOCHE: "Noche" }} required />
          </div>
          <label className={label}>
            Hora de inicio
            <Input type="time" value={shiftStart} onChange={(e) => setShiftStart(e.target.value)} />
          </label>
          <label className={label}>
            Hora de término
            <Input type="time" value={shiftEnd} onChange={(e) => setShiftEnd(e.target.value)} />
          </label>
        </div>
      </Section>

      {/* 2. Checklist rápido y SSOMA */}
      <Section title={<SectionTitle icon={ClipboardCheck} n={2} text="Checklist rápido y SSOMA" help={DAILY_LOG_HELP.checklist} />}>
        <div className="grid gap-2 sm:grid-cols-2">
          {DAILY_LOG_CHECKS.map((c) => (
            <YesNo key={c} label={DAILY_LOG_CHECK_LABEL[c]} value={checks[c]} onChange={(v) => setChecks((x) => ({ ...x, [c]: v }))} />
          ))}
        </div>
        <div className="grid gap-3 rounded-md border bg-card p-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className={label}>
            ATS del turno
            <select className={selectClass} value={atsCheck} onChange={(e) => setAtsCheck(e.target.value as SafetyCheck | "")}>
              <option value="">Sin verificar</option>
              {SAFETY_CHECKS.map((c) => (
                <option key={c} value={c}>
                  {SAFETY_CHECK_LABEL[c]}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            PETAR (trabajo de alto riesgo)
            <select className={selectClass} value={petarCheck} onChange={(e) => setPetarCheck(e.target.value as SafetyCheck | "")}>
              <option value="">Sin verificar</option>
              {SAFETY_CHECKS.map((c) => (
                <option key={c} value={c}>
                  {SAFETY_CHECK_LABEL[c]}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Charla de 5 minutos: tema
            <Input value={talkFromSsoma?.topic ?? talkTopic} disabled={!!talkFromSsoma} maxLength={200} placeholder="Uso de arnés y línea de vida" onChange={(e) => setTalkTopic(e.target.value)} />
            <span className="block text-[11px] font-normal">
              {talkFromSsoma ? (
                "Tomada del registro de charlas SSOMA de este turno."
              ) : (
                <>
                  Regístrela en{" "}
                  <Link className="text-brand-blue hover:underline" href={`/ssoma/charlas?ot=${workOrder.id}&fecha=${logDate}&turno=${shift}`} target="_blank">
                    SSOMA › Charlas
                  </Link>{" "}
                  para poder enviar el parte.
                </>
              )}
            </span>
          </label>
          <label className={label}>
            Asistentes a la charla
            <QtyInput className="w-full" label="Asistentes a la charla" disabled={!!talkFromSsoma} value={talkFromSsoma?.attendeeCount ?? talkAttendees} onChange={(v) => setTalkAttendees(v == null ? null : Math.round(v))} placeholder="0" />
          </label>
        </div>
        <details className="group rounded-md border bg-card" open={extrasFilled}>
          <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground">
            Clima, interferencias y condiciones de seguridad <span className="font-normal">(opcional)</span>
          </summary>
          <div className="grid gap-3 border-t p-3 sm:grid-cols-2">
            <label className={label}>
              Clima / condiciones
              <Input value={weather} maxLength={120} placeholder="Soleado, sin lluvias" onChange={(e) => setWeather(e.target.value)} />
            </label>
            <label className={label}>
              Interferencias y restricciones
              <textarea className={textareaClass} rows={2} maxLength={4000} placeholder="Permisos, accesos, paradas de planta, espera de materiales…" value={interferences} onChange={(e) => setInterferences(e.target.value)} />
            </label>
            <label className={label}>
              Condiciones de seguridad
              <textarea className={textareaClass} rows={2} maxLength={4000} placeholder="Orden y limpieza, señalización, EPP, bloqueos LOTO…" value={safetyNotes} onChange={(e) => setSafetyNotes(e.target.value)} />
            </label>
            <label className={label}>
              Ocurrencias e incidentes
              <textarea className={textareaClass} rows={2} maxLength={4000} placeholder="Sin incidentes. (Registre accidentes, incidentes, actos o condiciones subestándar)" value={incidents} onChange={(e) => setIncidents(e.target.value)} />
            </label>
          </div>
        </details>
      </Section>

      {/* 3. Resumen de actividades */}
      <Section
        title={<SectionTitle icon={ListOrdered} n={3} text="Resumen de actividades" help={DAILY_LOG_HELP.activities} />}
        actions={
          <Button type="button" size="sm" variant="outline" onClick={() => addActivityAfter(null)} disabled={activities.length >= 40}>
            <Plus /> Agregar actividad
          </Button>
        }
      >
        <ol className="space-y-2">
          {activities.map((a, i) => (
            <li key={a.key} className="flex items-center gap-1.5">
              <span className="w-6 shrink-0 text-right font-mono text-sm text-muted-foreground">{i + 1}.</span>
              <Input
                ref={(el) => {
                  if (el) activityRefs.current.set(a.key, el);
                  else activityRefs.current.delete(a.key);
                }}
                aria-label={`Actividad ${i + 1}`}
                className="h-10 flex-1"
                maxLength={1000}
                enterKeyHint="next"
                placeholder={i === 0 ? "Bloqueo LOTO y verificación de ausencia de tensión" : "Siguiente actividad…"}
                value={a.text}
                onChange={(e) => setActivities((rows) => rows.map((r) => (r.key === a.key ? { ...r, text: e.target.value } : r)))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (activities.length < 40) addActivityAfter(a.key);
                  }
                }}
              />
              <Button type="button" size="icon" variant="ghost" aria-label={`Subir actividad ${i + 1}`} disabled={i === 0} onClick={() => moveActivity(i, -1)}>
                <ArrowUp />
              </Button>
              <Button type="button" size="icon" variant="ghost" aria-label={`Bajar actividad ${i + 1}`} disabled={i === activities.length - 1} onClick={() => moveActivity(i, 1)}>
                <ArrowDown />
              </Button>
              <Button type="button" size="icon" variant="ghost" aria-label={`Quitar actividad ${i + 1}`} onClick={() => removeActivity(a.key)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ol>
      </Section>

      {/* 4. Observaciones y hallazgos */}
      <Section title={<SectionTitle icon={AlertTriangle} n={4} text="Observaciones y hallazgos" help={DAILY_LOG_HELP.findings} />}>
        <textarea
          className={textareaClass}
          rows={3}
          maxLength={4000}
          aria-label="Observaciones y hallazgos"
          placeholder="Rodamiento lado acople con ruido; se recomienda cambio en la próxima parada. Pendiente: prueba en vacío."
          value={findings}
          onChange={(e) => setFindings(e.target.value)}
        />
      </Section>

      {/* 5. Mediciones / pruebas */}
      <Section
        title={<SectionTitle icon={Gauge} n={5} text="Mediciones y pruebas (opcional)" help={DAILY_LOG_HELP.measurements} />}
        actions={
          <Button type="button" size="sm" variant="outline" onClick={() => setMeasurements((r) => [...r, newMeasurement()])} disabled={measurements.length >= 60}>
            <Plus /> Agregar medición
          </Button>
        }
      >
        <datalist id="unidades-medicion">
          {MEASUREMENT_UNITS.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
        {measurements.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
            Sin mediciones. Agregue filas para capacitancia (µF), corriente (A, mA), tensión (V), temperatura (°C), lazos 4–20 mA (%), etc.
          </p>
        ) : (
          <ul className="space-y-2">
            <li className="hidden grid-cols-[minmax(10rem,2fr)_6rem_minmax(6rem,1fr)_minmax(6rem,1fr)_5.5rem_2rem] gap-2 px-2 text-xs font-medium text-muted-foreground sm:grid">
              <span>Ítem / parámetro</span>
              <span>Unidad</span>
              <span>Valor medido</span>
              <span>Referencia</span>
              <span className="text-right">Error %</span>
              <span className="sr-only">Quitar</span>
            </li>
            {measurements.map((m, i) => {
              const err = measurementError(m.value, m.reference);
              return (
                <li key={m.key} className="grid grid-cols-2 gap-2 rounded-md border bg-card p-2 sm:grid-cols-[minmax(10rem,2fr)_6rem_minmax(6rem,1fr)_minmax(6rem,1fr)_5.5rem_2rem] sm:items-center">
                  <Input className={cn(SMALL, "col-span-2 sm:col-span-1")} aria-label={`Parámetro de la medición ${i + 1}`} maxLength={160} placeholder="Capacitancia C1" value={m.item} onChange={(e) => setMeasurement(m.key, { item: e.target.value })} />
                  <Input className={SMALL} aria-label={`Unidad de la medición ${i + 1}`} list="unidades-medicion" maxLength={20} placeholder="Unidad" value={m.unit} onChange={(e) => setMeasurement(m.key, { unit: e.target.value })} />
                  <Input className={SMALL} aria-label={`Valor medido ${i + 1}`} inputMode="decimal" maxLength={40} placeholder="Medido" value={m.value} onChange={(e) => setMeasurement(m.key, { value: e.target.value })} />
                  <Input className={SMALL} aria-label={`Referencia de la medición ${i + 1}`} inputMode="decimal" maxLength={40} placeholder="Referencia" value={m.reference} onChange={(e) => setMeasurement(m.key, { reference: e.target.value })} />
                  <span className={cn("self-center text-right font-mono text-sm", err != null && Math.abs(err) > 5 && "font-semibold text-amber-700 dark:text-amber-300")} aria-label={`Error de la medición ${i + 1}`}>
                    <span className="mr-1 text-xs font-sans text-muted-foreground sm:hidden">Error:</span>
                    {err == null ? "—" : `${fmt.money(err)} %`}
                  </span>
                  <Button type="button" size="icon" variant="ghost" className="justify-self-end" aria-label={`Quitar medición ${i + 1}`} onClick={() => setMeasurements((rows) => rows.filter((x) => x.key !== m.key))}>
                    <Trash2 />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {/* 6a. Avance por partida */}
      <Section title={<SectionTitle icon={ClipboardCheck} n={6} text="Avance por partida" />} actions={<span className="text-xs text-muted-foreground">{progressCount} partida(s) con avance</span>}>
        <div className="overflow-auto rounded-md border">
          <table className="w-full min-w-[640px] text-sm">
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Partida</th>
                <th className={TH}>Und</th>
                <th className={cn(TH, "text-right")}>Metrado</th>
                <th className={cn(TH, "text-right")}>Aprobado acum.</th>
                <th className={cn(TH, "text-right")}>Saldo</th>
                <th className={cn(TH, "text-right")}>Ejecutado hoy</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((t) => {
                const today = progress[t.wbsItemId] ?? null;
                const balance = Math.max(0, t.plannedQty - t.executedQty);
                const exceeds = today != null && today > balance;
                const scheduled = t.plannedStart && t.plannedEnd && logDate >= t.plannedStart && logDate <= t.plannedEnd;
                return (
                  <tr key={t.wbsItemId} className="border-t">
                    <td className={TD}>
                      <span className="font-mono text-xs text-muted-foreground">{t.code}</span> {t.description}
                      {scheduled && (
                        <Badge variant="outline" className="ml-1">
                          Programada hoy
                        </Badge>
                      )}
                      <ProcedureLinks description={t.description} />
                    </td>
                    <td className={cn(TD, "text-muted-foreground")}>{t.unit}</td>
                    <td className={NUM}>{fmt.qty(t.plannedQty)}</td>
                    <td className={NUM}>{fmt.qty(t.executedQty)}</td>
                    <td className={NUM}>{fmt.qty(balance)}</td>
                    <td className="px-3 py-1.5 text-right">
                      <QtyInput label={`Ejecutado hoy en ${t.code}`} value={today} onChange={(v) => setProgress((p) => ({ ...p, [t.wbsItemId]: v }))} />
                      {exceeds && <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300">Supera el saldo presupuestado</p>}
                    </td>
                  </tr>
                );
              })}
              {tasks.length === 0 && <EmptyRow colSpan={6}>La orden de trabajo no tiene partidas.</EmptyRow>}
            </tbody>
          </table>
        </div>
      </Section>

      {/* 6b. Personal */}
      <Section
        title={<SectionTitle icon={HardHat} text="Personal" help={DAILY_LOG_HELP.crew} />}
        actions={
          crewOnDate.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={loadCrew}>
                <Users /> Cargar cuadrilla de la OT
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setLabor((r) => [...r, newLabor()])}>
                <Plus /> Agregar trabajador
              </Button>
            </div>
          ) : undefined
        }
      >
        {crewOnDate.length === 0 && labor.length === 0 ? (
          <EmptyState>
            No hay personal asignado a la cuadrilla de la {workOrder.number} el {fmt.date(logDate)}. Asigne personal a la cuadrilla de la OT en el{" "}
            <Link className="text-brand-blue hover:underline" href={`/operaciones/${workOrder.id}`} target="_blank">
              panel de la OT › Cuadrilla
            </Link>{" "}
            (con SCTR y EMO vigentes) y vuelva a abrir el parte.
          </EmptyState>
        ) : (
          <ul className="space-y-2">
            {labor.map((r, i) => {
              const c = r.employeeId ? crewById.get(r.employeeId) : undefined;
              const fit = c ? fieldFitness({ ...c }, logDate) : null;
              const people = r.employeeId ? 1 : n(r.headcount);
              const hh = people * (n(r.normalHours) + n(r.overtime25Hours) + n(r.overtime35Hours));
              const options = c && !crewOnDate.some((x) => x.employeeId === c.employeeId) ? [...crewOnDate, c] : crewOnDate;
              return (
                <li key={r.key} className="space-y-2 rounded-md border bg-card p-2">
                  <div className="flex flex-wrap items-start gap-2">
                    <div className="min-w-[13rem] flex-[2]">
                      {r.legacyCrew ? (
                        <div className="space-y-1">
                          <p className="text-xs text-muted-foreground">Cuadrilla por cargo sin ficha (registro anterior)</p>
                          <Input className={SMALL} aria-label={`Nombres de la cuadrilla ${i + 1}`} maxLength={120} placeholder="Nombres (opcional)" value={r.workerName} onChange={(ev) => setLaborRow(r.key, { workerName: ev.target.value })} />
                        </div>
                      ) : (
                        <select className={cn(selectClass, SMALL)} aria-label={`Trabajador ${i + 1}`} value={r.employeeId} onChange={(ev) => chooseEmployee(r.key, ev.target.value)}>
                          <option value="">— Elija de la cuadrilla —</option>
                          {options.map((x) => (
                            <option key={x.employeeId} value={x.employeeId}>
                              {x.name} · {x.jobTitle}
                            </option>
                          ))}
                        </select>
                      )}
                      {r.employeeId && !inCrew(r.employeeId) && <p className="mt-0.5 text-[11px] text-destructive">No está en la cuadrilla de la OT en esta fecha.</p>}
                      {fit && !fit.ok && (
                        <p className="mt-0.5 flex items-start gap-1 text-[11px] text-destructive">
                          <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden /> {fit.blocks.join(" · ")}
                        </p>
                      )}
                      {fit && fit.ok && fit.warnings.length > 0 && <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300">{fit.warnings.join(" · ")}</p>}
                    </div>
                    {(r.legacyCrew || (r.employeeId && !c?.laborResourceId)) && (
                      <select className={cn(selectClass, SMALL, "min-w-[11rem] flex-1")} aria-label={`Cargo ${i + 1}`} value={r.resourceId} onChange={(ev) => setLaborRow(r.key, { resourceId: ev.target.value })}>
                        <option value="">— Elija el cargo (tarifa) —</option>
                        {data.labor.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.code} · {x.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <select className={cn(selectClass, SMALL, "min-w-[11rem] flex-1")} aria-label={`Partida de la fila ${i + 1}`} value={r.wbsItemId} onChange={(ev) => setLaborRow(r.key, { wbsItemId: ev.target.value })}>
                      {taskOptions}
                    </select>
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    {r.legacyCrew && (
                      <HoursField text="Personas">
                        <QtyInput className="w-16" label={`Personas de la fila ${i + 1}`} value={r.headcount} onChange={(v) => setLaborRow(r.key, { headcount: v })} placeholder="1" />
                      </HoursField>
                    )}
                    <HoursField text="H. normales">
                      <QtyInput className="w-20" label={`Horas normales de la fila ${i + 1}`} value={r.normalHours} max={24} onChange={(v) => setLaborRow(r.key, { normalHours: v })} />
                    </HoursField>
                    <HoursField text="H. extra 25 %">
                      <QtyInput className="w-20" label={`Horas extra 25 % de la fila ${i + 1}`} value={r.overtime25Hours} max={24} onChange={(v) => setLaborRow(r.key, { overtime25Hours: v })} />
                    </HoursField>
                    <HoursField text="H. extra 35 %">
                      <QtyInput className="w-20" label={`Horas extra 35 % de la fila ${i + 1}`} value={r.overtime35Hours} max={24} onChange={(v) => setLaborRow(r.key, { overtime35Hours: v })} />
                    </HoursField>
                    <span className="pb-2 text-sm">
                      <span className="text-xs text-muted-foreground">HH </span>
                      <span className="font-mono">{fmt.money(hh)}</span>
                    </span>
                    <Button type="button" size="icon" variant="ghost" className="ml-auto" aria-label={`Quitar fila ${i + 1}`} onClick={() => setLabor((rows) => rows.filter((x) => x.key !== r.key))}>
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              );
            })}
            {labor.length === 0 && <EmptyState>Sin personal en el parte. Use «Cargar cuadrilla de la OT» o agregue trabajadores.</EmptyState>}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          {labor.length > 0 && <span className="font-medium text-foreground">Total: {fmt.money(laborHours)} HH. </span>}
          Solo la cuadrilla asignada a la OT en la fecha del parte. Los trabajadores generan su asistencia (tareo) al aprobarse el parte; SCTR y EMO se evalúan a la fecha del parte.
        </p>
      </Section>

      {/* 6c. Equipos e instrumentos */}
      <Section
        title={<SectionTitle icon={Truck} text="Equipos e instrumentos" help={DAILY_LOG_HELP.equipment} />}
        actions={
          data.equipment.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={loadEquipment}>
                <Truck /> Cargar equipos de la OT
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setEquipment((r) => [...r, newEquipment()])}>
                <Plus /> Agregar equipo
              </Button>
            </div>
          ) : undefined
        }
      >
        {data.equipment.length === 0 ? (
          <EmptyState>
            No hay equipos ni instrumentos despachados a la {workOrder.number}. Despáchelos desde{" "}
            <Link className="text-brand-blue hover:underline" href="/almacen/equipos" target="_blank">
              Almacén › Equipos
            </Link>{" "}
            (requieren la inspección pre-uso del mes) y vuelva a abrir el parte.
          </EmptyState>
        ) : (
          <ul className="space-y-2">
            {equipment.map((r, i) => {
              const e = equipmentById.get(r.resourceId);
              return (
                <li key={r.key} className="flex flex-wrap items-end gap-2 rounded-md border bg-card p-2">
                  <div className="min-w-[13rem] flex-[2]">
                    <select className={cn(selectClass, SMALL)} aria-label={`Equipo ${i + 1}`} value={r.resourceId} onChange={(ev) => setEquipmentRow(r.key, { resourceId: ev.target.value })}>
                      <option value="">— Elija el equipo —</option>
                      {data.equipment.map((x) => (
                        <option key={x.resourceId} value={x.resourceId}>
                          {x.code} · {x.name}
                          {x.onSite ? "" : " (ya no está en obra)"}
                        </option>
                      ))}
                    </select>
                    {e?.detail && <p className="mt-0.5 text-[11px] text-muted-foreground">{e.detail}</p>}
                  </div>
                  <select className={cn(selectClass, SMALL, "min-w-[11rem] flex-1")} aria-label={`Partida del equipo ${i + 1}`} value={r.wbsItemId} onChange={(ev) => setEquipmentRow(r.key, { wbsItemId: ev.target.value })}>
                    {taskOptions}
                  </select>
                  <HoursField text="H. operación">
                    <QtyInput className="w-20" label={`Horas de operación del equipo ${i + 1}`} value={r.operatingHours} max={24} onChange={(v) => setEquipmentRow(r.key, { operatingHours: v })} />
                  </HoursField>
                  <HoursField text="H. standby">
                    <QtyInput className="w-20" label={`Horas standby del equipo ${i + 1}`} value={r.standbyHours} max={24} onChange={(v) => setEquipmentRow(r.key, { standbyHours: v })} />
                  </HoursField>
                  <Button type="button" size="icon" variant="ghost" className="ml-auto" aria-label={`Quitar equipo ${i + 1}`} onClick={() => setEquipment((rows) => rows.filter((x) => x.key !== r.key))}>
                    <Trash2 />
                  </Button>
                </li>
              );
            })}
            {equipment.length === 0 && <EmptyState>Sin equipos en el parte. Use «Cargar equipos de la OT» o agregue los que se usaron.</EmptyState>}
          </ul>
        )}
      </Section>

      {/* 6d. Materiales y repuestos */}
      <Section title={<SectionTitle icon={Package} text="Materiales y repuestos" help={DAILY_LOG_HELP.materials} />} actions={<span className="text-xs text-muted-foreground">{usedMaterials.length} con consumo</span>}>
        {data.materials.length === 0 ? (
          <EmptyState>
            No hay materiales despachados a la {workOrder.number}. Despache materiales con un vale de salida en{" "}
            <Link className="text-brand-blue hover:underline" href={`/almacen/despachos?ot=${workOrder.id}`} target="_blank">
              Almacén › Despachos
            </Link>{" "}
            y luego declare aquí lo consumido.
          </EmptyState>
        ) : (
          <ul className="space-y-2">
            {visibleMaterials.map((m) => {
              const e = materials[m.resourceId];
              const qty = e?.quantity ?? null;
              const over = n(qty) > m.remaining + 1e-6;
              return (
                <li key={m.resourceId} className={cn("flex flex-wrap items-end gap-2 rounded-md border bg-card p-2", n(qty) > 0 && "border-brand-blue/40")}>
                  <div className="min-w-[13rem] flex-[2] text-sm">
                    <p>
                      <span className="font-mono text-xs text-muted-foreground">{m.code}</span> {m.name}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Despachado {fmt.qty(m.issued)} {m.unit} · en otros partes {fmt.qty(m.consumedElsewhere)} ·{" "}
                      <span className={cn("font-medium", m.remaining > 0 ? "text-foreground" : "text-destructive")}>
                        disponible {fmt.qty(m.remaining)} {m.unit}
                      </span>
                      {m.documents.length > 0 && <> · {m.documents.join(", ")}</>}
                    </p>
                  </div>
                  <select className={cn(selectClass, SMALL, "min-w-[11rem] flex-1")} aria-label={`Partida del material ${m.code}`} value={e?.wbsItemId ?? ""} onChange={(ev) => setMaterial(m.resourceId, { wbsItemId: ev.target.value })}>
                    {taskOptions}
                  </select>
                  <HoursField text={`Consumido hoy (${m.unit})`}>
                    <QtyInput className="w-24" label={`Consumido hoy de ${m.code}`} value={qty} max={m.remaining} onChange={(v) => setMaterial(m.resourceId, { quantity: v })} />
                  </HoursField>
                  {over && <p className="w-full text-[11px] text-destructive">Supera el saldo despachado sin consumir ({fmt.qty(m.remaining)} {m.unit}).</p>}
                </li>
              );
            })}
            {visibleMaterials.length === 0 && <EmptyState>Todo lo despachado a la OT ya figura como consumido en otros partes. Para más material, pida otro vale de salida a Almacén.</EmptyState>}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          {exhausted > 0 && `${exhausted} material(es) despachado(s) ya consumido(s) por completo en otros partes. `}
          El stock salió del almacén con el vale de salida; el parte registra el consumo de la jornada (no genera otra salida en el kardex).
        </p>
      </Section>

      {/* 7. Evidencias */}
      <Section
        title={<SectionTitle icon={Camera} n={7} text={`Evidencias fotográficas (${photos.length}/${MAX_PHOTOS})`} help={DAILY_LOG_HELP.photos} />}
        actions={
          <div className="flex flex-wrap gap-2">
            <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="sr-only" id="evidencias-camara" onChange={(e) => void addFiles(e.target.files, e.target)} />
            <input ref={galleryInput} type="file" accept="image/*" multiple className="sr-only" id="evidencias" onChange={(e) => void addFiles(e.target.files, e.target)} />
            <Button type="button" size="sm" variant="outline" disabled={photos.length >= MAX_PHOTOS || compressing > 0} onClick={() => cameraInput.current?.click()}>
              {compressing > 0 ? <Loader2 className="animate-spin" /> : <Camera />} Tomar foto
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={photos.length >= MAX_PHOTOS || compressing > 0} onClick={() => galleryInput.current?.click()}>
              <ImagePlus /> Galería
            </Button>
          </div>
        }
      >
        {photos.length === 0 ? (
          <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
            Sin fotos. Agregue hasta {MAX_PHOTOS} (se comprimen a {MAX_SIDE} px en el teléfono antes de enviarse) y describa cada una.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {photos.map((p, i) => (
              <li key={p.key} className="space-y-2 rounded-md border bg-card p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={p.caption || `Foto ${i + 1}`} className="aspect-[4/3] w-full rounded object-cover" />
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>
                    Foto {i + 1}
                    {p.size != null && ` · ${(p.size / 1024).toFixed(0)} KB`}
                    {p.width != null && ` · ${p.width}×${p.height}`}
                    {p.blob && p.ext && ` · ${p.ext.toUpperCase()}`}
                    {p.id && " · guardada"}
                  </span>
                  <Button type="button" size="icon" variant="ghost" aria-label={`Quitar foto ${i + 1}`} onClick={() => removePhoto(p.key)}>
                    <Trash2 />
                  </Button>
                </div>
                <label className={label}>
                  Pie de foto / descripción técnica *
                  <textarea
                    className={cn(textareaClass, p.caption.trim().length < 5 && "border-amber-500")}
                    rows={2}
                    maxLength={500}
                    placeholder="Medición de aislamiento del motor MTR-101 con megóhmetro"
                    value={p.caption}
                    onChange={(e) => setPhotos((list) => list.map((x) => (x.key === p.key ? { ...x, caption: e.target.value } : x)))}
                  />
                </label>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {/* Envío */}
      <div className="sticky bottom-0 -mx-4 space-y-2 border-t bg-background/95 px-4 py-3 backdrop-blur">
        {problems.length > 0 && (
          <ul className="max-h-32 space-y-0.5 overflow-auto text-sm text-amber-700 dark:text-amber-300">
            {problems.map((p) => (
              <li key={p} className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {p}
              </li>
            ))}
          </ul>
        )}
        {gate && !gate.ok && <SafetyGatePanel items={gate.items} title="Verificación SSOMA para enviar" />}
        <ActionMessage message={message} onClose={clear} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="hidden text-xs text-muted-foreground sm:block">
            {usedActivities.length} actividad(es) · {progressCount} partida(s) · {fmt.money(laborHours)} HH · {fmt.money(equipmentHours)} HM · {usedMaterials.length} material(es) · {photos.length} foto(s).
          </p>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <Button asChild variant="ghost" className="hidden sm:inline-flex">
              <Link href={log ? `/operaciones/partes/${log.id}` : `/operaciones/${workOrder.id}`}>Cancelar</Link>
            </Button>
            <Button type="button" variant="outline" className="flex-1 sm:flex-none" disabled={blocked} onClick={() => save(false)} title={log?.status === "ENVIADO" ? "El parte vuelve a «Borrador» y debe reenviarse" : undefined}>
              {pending ? <Loader2 className="animate-spin" /> : <Save />} Guardar borrador
            </Button>
            <Button
              type="submit"
              variant="brand"
              className="flex-1 sm:flex-none"
              disabled={blocked || empty || (gate != null && !gate.ok)}
              title={gate != null && !gate.ok ? "Complete la verificación SSOMA (charla, SCTR/EMO, PETAR)" : empty ? "Registre al menos una actividad, avance o recurso" : undefined}
            >
              {pending ? <Loader2 className="animate-spin" /> : <Send />} {log?.status === "ENVIADO" ? "Guardar y reenviar" : "Enviar para aprobación"}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}

// --- Piezas del formulario ---------------------------------------------------------------

function SectionTitle({ icon: Icon, n, text, help }: { icon: LucideIcon; n?: number; text: string; help?: HelpText }) {
  const body = (
    <span className="inline-flex items-center gap-1.5">
      <Icon className="size-4" aria-hidden />
      {n != null && <span>{n}.</span>} {text}
    </span>
  );
  return help ? <Hint help={help}>{body}</Hint> : body;
}

function FieldLabel({ text, help }: { text: string; help?: HelpText }) {
  return help ? (
    <Hint help={help} className="w-fit">
      <span className="underline decoration-dotted underline-offset-2">{text}</span>
    </Hint>
  ) : (
    <span>{text}</span>
  );
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">{children}</p>;
}

function HoursField({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <label className="space-y-0.5 text-[11px] font-medium text-muted-foreground">
      <span className="block">{text}</span>
      {children}
    </label>
  );
}

/** Botones grandes de opción única (táctiles); tocar la opción activa la deja vacía salvo `required`. */
function Segmented<T extends string>({
  name,
  value,
  onChange,
  options,
  labels,
  required,
}: {
  name: string;
  value: T | null;
  onChange: (v: T | null) => void;
  options: readonly T[];
  labels: Record<string, string>;
  required?: boolean;
}) {
  return (
    <div role="group" aria-label={name} className="flex rounded-md border bg-background p-0.5">
      {options.map((o) => {
        const on = value === o;
        return (
          <button
            key={o}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on && !required ? null : o)}
            className={cn(
              "h-9 flex-1 rounded px-2 text-sm font-medium text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              on ? "bg-brand-blue text-white shadow-sm" : "hover:bg-accent",
            )}
          >
            {labels[o] ?? o}
          </button>
        );
      })}
    </div>
  );
}

/** Pregunta del checklist con botones grandes Sí / No (otra vez = sin responder). */
function YesNo({ label: text, value, onChange }: { label: string; value: boolean | null; onChange: (v: boolean | null) => void }) {
  const btn = (v: boolean) => {
    const on = value === v;
    return (
      <button
        type="button"
        aria-pressed={on}
        onClick={() => onChange(on ? null : v)}
        className={cn(
          "h-11 min-w-16 rounded-md border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          on ? (v ? "border-emerald-600 bg-emerald-600 text-white" : "border-red-600 bg-red-600 text-white") : "bg-background text-foreground hover:bg-accent",
        )}
      >
        {v ? "Sí" : "No"}
      </button>
    );
  };
  return (
    <div role="group" aria-label={text} className="flex items-center justify-between gap-3 rounded-md border bg-card p-2 pl-3">
      <span className="text-sm font-medium">
        {text}
        {value == null && <span className="ml-1 text-xs font-normal text-muted-foreground">(sin responder)</span>}
      </span>
      <div className="flex gap-1.5">
        {btn(true)}
        {btn(false)}
      </div>
    </div>
  );
}

/** PETS / instructivos de la biblioteca que aplican a la partida (por su descripción). */
function ProcedureLinks({ description }: { description: string }) {
  const codes = [...new Set(guidesFor(description).flatMap((g) => g.documents))];
  if (codes.length === 0) return null;
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
      Aplica:
      {codes.map((c) => (
        <Link key={c} href={`/biblioteca/${c}`} target="_blank" className="rounded border px-1 font-mono hover:bg-accent hover:text-foreground">
          {c}
        </Link>
      ))}
    </span>
  );
}
