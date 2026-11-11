import "server-only";
import { d, roundTo, toNum } from "@/lib/engine/decimal";
import { buildScheduleXlsx, scheduleXlsxFileName, type ScheduleXlsxData, type ScheduleXlsxLedgerRow } from "@/lib/export/schedule-xlsx";
import { DAILY_LOG_STATUS_LABEL, WORK_ORDER_STATUS_LABEL } from "@/lib/labels";
import type { CurrentUser } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { loadCompanyProfile } from "@/server/documents/fcc.data";
import { docxLogo } from "@/server/documents/word.service";
import { COUNTED_LOGS } from "./actuals";
import type { Can } from "./operations.queries";
import { loadSchedulePage } from "./schedule.queries";

// Exportación del cronograma (Gantt) y la Curva S de una OT a Excel.

const iso = (dt: Date) => dt.toISOString().slice(0, 10);
const limaDay = (dt: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(dt);
const qty = new Intl.NumberFormat("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 3 });

/**
 * Registro cronológico de la OT (hoja «Datos de avance»), con las mismas fuentes
 * que el costo real del ERP (server/operations/actuals.ts):
 *   partes diarios  → metrado, HH, costo MO y equipos por partida (todos; cuentan los aprobados)
 *   kardex          → salidas a obra (+) y devoluciones (−) a costo promedio, por partida
 *   servicios (OC)  → subcontratos y alquileres recibidos, sin partida
 */
export async function workOrderLedger(workOrderId: string): Promise<ScheduleXlsxLedgerRow[]> {
  const wbs = { select: { code: true, description: true, unit: { select: { code: true } } } } as const;
  const [logs, movements, services] = await Promise.all([
    prisma.dailyWorkLog.findMany({
      where: { workOrderId },
      orderBy: [{ logDate: "asc" }, { shift: "asc" }],
      select: {
        number: true, logDate: true, shift: true, status: true,
        progress: { select: { executedQty: true, wbsItemId: true, wbsItem: wbs } },
        labor: { select: { headcount: true, normalHours: true, overtime25Hours: true, overtime35Hours: true, cacheCost: true, wbsItemId: true, wbsItem: wbs } },
        equipment: { select: { cacheCost: true, wbsItemId: true, wbsItem: wbs } },
      },
    }),
    prisma.inventoryMovement.findMany({
      where: { workOrderId, type: { in: ["SALIDA_CAMPO", "DEVOLUCION_CAMPO"] } },
      orderBy: { movedAt: "asc" },
      select: { type: true, quantity: true, totalCost: true, movedAt: true, documentRef: true, wbsItem: wbs, resource: { select: { code: true, name: true, unit: { select: { code: true } } } } },
    }),
    prisma.purchaseOrderLine.findMany({
      where: { purchaseOrder: { workOrderId, status: { not: "ANULADA" } }, resource: { category: { not: "MATERIAL" } }, receivedQty: { gt: 0 } },
      select: {
        receivedQty: true, unitPrice: true,
        resource: { select: { code: true, name: true, unit: { select: { code: true } } } },
        purchaseOrder: { select: { number: true, currency: true, exchangeRate: true, updatedAt: true } },
      },
    }),
  ]);

  const rows: ScheduleXlsxLedgerRow[] = [];
  type Wbs = { code: string; description: string; unit: { code: string } | null } | null;
  for (const log of logs) {
    const counted = (COUNTED_LOGS as readonly string[]).includes(log.status);
    const byWbs = new Map<string, ScheduleXlsxLedgerRow>();
    const row = (key: string | null, w: Wbs) => {
      const k = key ?? "";
      let r = byWbs.get(k);
      if (!r) {
        r = {
          date: iso(log.logDate),
          document: `${log.number ?? "Parte s/n"}${log.shift === "NOCHE" ? " (noche)" : ""}`,
          source: "PARTE",
          status: DAILY_LOG_STATUS_LABEL[log.status] ?? log.status,
          counted,
          code: w?.code ?? null,
          description: w ? w.description : "Sin partida asignada (MO / equipos generales)",
          unit: w?.unit?.code ?? "",
          qty: 0, hours: 0, labor: 0, equipment: 0, materials: 0, services: 0,
        };
        byWbs.set(k, r);
      }
      return r;
    };
    for (const p of log.progress) row(p.wbsItemId, p.wbsItem).qty += p.executedQty.toNumber();
    for (const l of log.labor) {
      const r = row(l.wbsItemId, l.wbsItem);
      r.hours += d(l.normalHours.toString()).plus(l.overtime25Hours.toString()).plus(l.overtime35Hours.toString()).mul(l.headcount).toNumber();
      r.labor += l.cacheCost.toNumber();
    }
    for (const e of log.equipment) row(e.wbsItemId, e.wbsItem).equipment += e.cacheCost.toNumber();
    rows.push(...byWbs.values());
  }
  for (const m of movements) {
    const out = m.type === "SALIDA_CAMPO";
    rows.push({
      date: limaDay(m.movedAt),
      document: m.documentRef ?? (out ? "Salida a obra" : "Devolución"),
      source: "KARDEX",
      status: out ? "Salida" : "Devolución",
      counted: true,
      code: m.wbsItem?.code ?? null,
      description: `${out ? "Salida" : "Devolución"} ${qty.format(m.quantity.toNumber())} ${m.resource.unit.code} · ${m.resource.code} ${m.resource.name}`,
      unit: m.wbsItem?.unit?.code ?? "",
      qty: 0, hours: 0, labor: 0, equipment: 0,
      materials: (out ? 1 : -1) * m.totalCost.toNumber(),
      services: 0,
    });
  }
  for (const s of services) {
    const rate = s.purchaseOrder.currency === "USD" ? (s.purchaseOrder.exchangeRate?.toNumber() ?? 0) : 1;
    rows.push({
      date: limaDay(s.purchaseOrder.updatedAt),
      document: s.purchaseOrder.number,
      source: "SERVICIO",
      status: "Recibido",
      counted: true,
      code: null,
      description: `${qty.format(s.receivedQty.toNumber())} ${s.resource.unit.code} · ${s.resource.code} ${s.resource.name}`,
      unit: "",
      qty: 0, hours: 0, labor: 0, equipment: 0, materials: 0,
      services: toNum(roundTo(d(s.receivedQty.toString()).mul(s.unitPrice.toString()).mul(rate), 2)),
    });
  }
  return rows;
}

/**
 * Cronograma_CurvaS_<OT>.xlsx. null = la OT no existe o no está al alcance del
 * usuario; `error` = la OT aún no tiene cronograma.
 */
export async function renderScheduleXlsx(workOrderId: string, user: CurrentUser, can: Can) {
  const page = await loadSchedulePage(workOrderId, user, can);
  if (!page) return null;
  if (!page.scheduled || !page.evm) return { error: "La OT todavía no tiene cronograma: genérelo desde la pantalla de cronograma." } as const;

  const active = page.baselines[0] ?? null;
  const [wo, baselineTasks, ledger, company, logo] = await Promise.all([
    prisma.workOrder.findUnique({
      where: { id: workOrderId },
      select: { functionalLocation: true, quote: { select: { title: true, location: true } } },
    }),
    active
      ? prisma.scheduleBaselineTask.findMany({
          where: { baseline: { workOrderId, version: active.version } },
          select: { wbsItemId: true, plannedCost: true, plannedQty: true },
        })
      : Promise.resolve([]),
    workOrderLedger(workOrderId),
    loadCompanyProfile(prisma),
    docxLogo(),
  ]);
  const base = new Map(baselineTasks.map((b) => [b.wbsItemId, b]));

  const data: ScheduleXlsxData = {
    company: { legalName: company.legalName, ruc: company.ruc },
    logo: logo ? { data: logo.data, extension: logo.type === "jpg" ? "jpeg" : "png", width: logo.width, height: logo.height } : null,
    workOrder: {
      number: page.workOrder.number,
      title: page.workOrder.title,
      project: wo?.quote?.title ?? page.workOrder.title,
      client: page.workOrder.client,
      location: wo?.functionalLocation ?? wo?.quote?.location ?? null,
      quote: page.workOrder.quote,
      resident: page.workOrder.resident,
      supervisor: page.workOrder.supervisor,
      status: WORK_ORDER_STATUS_LABEL[page.workOrder.status] ?? page.workOrder.status,
    },
    calendar: { name: page.calendar.name, weekendMask: page.calendar.weekendMask, holidays: page.calendar.holidays },
    baseline: active ? { version: active.version, start: active.start, end: active.end, workingDays: active.workingDays } : null,
    cutoff: page.today,
    tasks: page.tasks.map((t) => {
      const b = base.get(t.wbsItemId);
      return {
        code: t.code,
        description: t.description,
        unit: t.unit,
        qty: t.qty,
        dailyOutput: t.dailyOutput,
        crews: t.crews,
        durationDays: t.durationDays,
        start: t.start,
        end: t.end,
        baselineStart: t.baselineStart,
        baselineEnd: t.baselineEnd,
        // Sin línea base, el valor ganado se mide contra la programación vigente (igual que la pantalla)
        budgetCost: b ? b.plannedCost.toNumber() : active ? 0 : t.cost,
        budgetQty: b ? b.plannedQty.toNumber() : active ? 0 : t.qty,
        critical: t.critical,
      };
    }),
    curve: page.evm.points.map((p) => ({ date: p.date, pv: p.pv })),
    step: page.evm.step,
    ledger,
    generatedAt: new Date().toISOString(),
  };
  return { bytes: await buildScheduleXlsx(data), fileName: scheduleXlsxFileName(page.workOrder.number), indicators: page.evm.indicators };
}
