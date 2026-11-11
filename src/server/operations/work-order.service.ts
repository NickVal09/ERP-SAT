import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { calculateQuote, canTransition, type QuoteStatus } from "@/lib/engine/apu-engine";
import { d, roundTo, toNum } from "@/lib/engine/decimal";
import { solesRate } from "@/lib/operations/currency";
import { todayInLima } from "@/lib/quotes/new-quote";
import { BusinessError, toFailure } from "@/server/quotes/budget.service";
import { loadCalcInput } from "@/server/quotes/budget.queries";
import { createRequisitionTx } from "@/server/logistics/requisition.service";
import { releaseReservations, reserveForWorkOrder } from "@/server/inventory/stock.service";
import { nextNumber } from "@/server/sequence";
import { materialRequirements } from "./requirements";
import { initScheduleTx } from "./schedule.service";
import { compileSafetyFileTx } from "@/server/ssoma/safety-file.service";
import { isWorkOrderClosed } from "@/lib/operations/work-order-status";

/**
 * Órdenes de Trabajo (PM) derivadas de cotizaciones adjudicadas.
 *
 *   Cotización ADJUDICADA ──► OT PLANIFICADA  (línea base por partida + reservas + SolPed de faltantes)
 *   primer parte diario   ──► OT EN_EJECUCION y cotización EN_EJECUCION
 *   concluir              ──► OT TERMINADA (fin real)
 *   cerrar                ──► OT CERRADA, reservas liberadas, cotización CERRADA
 *   facturar              ──► OT FACTURADA (estado final; desde TERMINADA también libera reservas)
 *                             y cotización FACTURADA. Los partes pendientes no la bloquean.
 */

type Tx = Prisma.TransactionClient;
type Failure = { ok: false; error: string };
const dec = (n: number) => new Prisma.Decimal(n.toString());
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Estados de la cotización desde los que nace (o se regenera) la OT. */
export const WORK_ORDER_QUOTE_STATUSES: readonly QuoteStatus[] = ["ADJUDICADA", "EN_EJECUCION"];

export interface WorkOrderCreated {
  id: string;
  number: string;
  created: boolean;
  tasks: number;
  reservations: number;
  requisition: string | null;
}

/** Mueve la cotización si la transición es válida (no falla si ya está más adelante). */
async function moveQuote(tx: Tx, quoteId: string, to: QuoteStatus, user: CurrentUser, note: string) {
  const q = await tx.projectQuote.findUniqueOrThrow({ where: { id: quoteId }, select: { status: true } });
  if (q.status === to || !canTransition(q.status, to)) return;
  await tx.projectQuote.update({ where: { id: quoteId }, data: { status: to } });
  await tx.auditLog.create({ data: { userId: user.id, action: "STATUS_CHANGE", entity: "ProjectQuote", entityId: quoteId, before: { status: q.status }, after: { status: to, note } } });
}

/**
 * Crea la OT de una cotización adjudicada dentro de la transacción del llamador
 * (idempotente: si ya existe, la devuelve). Línea base = presupuesto adjudicado.
 */
export async function createWorkOrderForQuote(tx: Tx, quoteId: string, user: CurrentUser): Promise<WorkOrderCreated> {
  const existing = await tx.workOrder.findUnique({ where: { quoteId }, select: { id: true, number: true } });
  if (existing) return { ...existing, created: false, tasks: 0, reservations: 0, requisition: null };

  const q = await tx.projectQuote.findUniqueOrThrow({
    where: { id: quoteId },
    select: { code: true, revision: true, title: true, scope: true, location: true, startDate: true, endDate: true, discipline: true, currency: true, exchangeRate: true, calendarId: true },
  });
  const input = await loadCalcInput(tx, quoteId);
  const calc = calculateQuote(input);
  const leaves = calc.rows.filter((r) => r.itemType === "PARTIDA" && r.childIds.length === 0);
  if (leaves.length === 0) throw new BusinessError("La cotización no tiene partidas: no se puede generar la orden de trabajo.");
  // Línea base en soles (moneda de los costos reales)
  const fx = solesRate(q.currency, q.exchangeRate);
  const pen = (n: number) => dec(toNum(roundTo(d(n).mul(fx.rate), 2)));

  const number = await nextNumber(tx, "OT");
  const wo = await tx.workOrder.create({
    data: {
      number,
      quoteId,
      type: "PROYECTO",
      status: "PLANIFICADA",
      title: q.title,
      description: q.scope,
      functionalLocation: q.location,
      plannedStart: q.startDate,
      plannedEnd: q.endDate,
      calendarId: q.calendarId,
      budgetDirectCost: pen(calc.summary.directCostBase),
      budgetLaborHours: dec(toNum(roundTo(d(leaves.reduce((s, r) => s + r.laborHours, 0)), 4))),
      tasks: {
        create: leaves.map((r, i) => ({
          wbsItemId: r.id,
          sortOrder: i,
          plannedQty: dec(r.quantity),
          plannedLaborHours: dec(r.laborHours),
          plannedCost: pen(r.total),
        })),
      },
    },
  });

  // Reservas: el stock libre se separa para la OT (primero el almacén central)
  const req = await materialRequirements(tx, quoteId);
  const warehouses = await tx.warehouse.findMany({ where: { isActive: true }, orderBy: [{ type: "asc" }, { code: "asc" }], select: { id: true } });
  let reservations = 0;
  for (const m of req.values()) {
    let need = m.required;
    for (const w of warehouses) {
      if (!(need > 0)) break;
      const took = await reserveForWorkOrder(tx, user.id, wo.id, w.id, m.resourceId, need);
      if (took > 0) reservations++;
      need = toNum(d(need).minus(took));
    }
  }

  // Cronograma (duraciones del APU + calendario laboral) y Línea Base Contractual v1
  const schedule = await initScheduleTx(tx, wo.id, { id: quoteId, startDate: q.startDate }, user.id);

  // SolPed automática con los materiales que no alcanzan
  const sp = await createRequisitionTx(tx, quoteId, user, {
    resourceIds: [...req.keys()],
    requiredDate: q.startDate ? q.startDate.toISOString().slice(0, 10) : null,
    notes: `Generada al adjudicar ${q.code} Rev ${q.revision} (${number}): materiales sin stock suficiente.`,
  });

  // Legajo técnico de seguridad: PETS por partida, PETAR exigidos e IPERC inicial
  const safety = await compileSafetyFileTx(tx, wo.id, user.id);

  await tx.auditLog.create({
    data: {
      userId: user.id, action: "CREATE", entity: "WorkOrder", entityId: wo.id,
      after: {
        number, quote: `${q.code} Rev ${q.revision}`, tasks: leaves.length, reservations, requisition: sp?.number ?? null,
        safetyFile: safety,
        schedule: { start: schedule.start, end: schedule.end, workingDays: schedule.workingDays },
        budgetDirectCost: calc.summary.directCostBase, currency: q.currency, ...(q.currency === "USD" ? { exchangeRate: fx.missing ? null : fx.rate } : {}),
      },
    },
  });
  return { id: wo.id, number, created: true, tasks: leaves.length, reservations, requisition: sp?.number ?? null };
}

/** Genera a mano la OT de una cotización adjudicada que aún no la tiene. */
export async function generateWorkOrder(quoteId: string, user: CurrentUser): Promise<({ ok: true } & WorkOrderCreated) | Failure> {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM project_quotes WHERE id = ${quoteId} FOR UPDATE`;
      const q = await tx.projectQuote.findUniqueOrThrow({ where: { id: quoteId }, select: { status: true, code: true } });
      if (!WORK_ORDER_QUOTE_STATUSES.includes(q.status)) throw new BusinessError(`La cotización ${q.code} no está adjudicada.`);
      return { ok: true as const, ...(await createWorkOrderForQuote(tx, quoteId, user)) };
    });
  } catch (e) {
    return toFailure(e);
  }
}

async function lockWorkOrder(tx: Tx, workOrderId: string) {
  await tx.$queryRaw`SELECT id FROM work_orders WHERE id = ${workOrderId} FOR UPDATE`;
  const wo = await tx.workOrder.findUnique({ where: { id: workOrderId } });
  if (!wo) throw new BusinessError("Orden de trabajo inexistente.");
  return wo;
}

/** Pone la OT (y su cotización) en ejecución con el primer parte enviado. */
export async function startWorkOrderTx(tx: Tx, wo: { id: string; status: string; quoteId: string | null; actualStart: Date | null }, date: Date, user: CurrentUser) {
  if (wo.status !== "PLANIFICADA" && wo.status !== "LIBERADA") return;
  await tx.workOrder.update({ where: { id: wo.id }, data: { status: "EN_EJECUCION", actualStart: wo.actualStart ?? date } });
  await tx.auditLog.create({ data: { userId: user.id, action: "STATUS_CHANGE", entity: "WorkOrder", entityId: wo.id, before: { status: wo.status }, after: { status: "EN_EJECUCION" } } });
  if (wo.quoteId) await moveQuote(tx, wo.quoteId, "EN_EJECUCION", user, "Inicio de ejecución de la OT");
}

export type WorkOrderAction = "INICIAR" | "CONCLUIR" | "CERRAR";

/** Iniciar ejecución, concluir (fin real) o cerrar (libera reservas y cierra la cotización). */
export async function changeWorkOrderStatus(
  user: CurrentUser,
  workOrderId: string,
  action: WorkOrderAction,
  opts: { date?: string | null } = {},
): Promise<{ ok: true; status: string; released?: number } | Failure> {
  try {
    return await prisma.$transaction(async (tx) => {
      const wo = await lockWorkOrder(tx, workOrderId);
      const date = day(opts.date || todayInLima());
      if (action === "INICIAR") {
        if (wo.status !== "PLANIFICADA" && wo.status !== "LIBERADA") throw new BusinessError(`La ${wo.number} ya está ${wo.status.toLowerCase()}.`);
        await startWorkOrderTx(tx, wo, date, user);
        return { ok: true as const, status: "EN_EJECUCION" };
      }
      if (action === "CONCLUIR") {
        if (wo.status !== "EN_EJECUCION") throw new BusinessError(`Solo se concluye una OT en ejecución (la ${wo.number} está ${wo.status.toLowerCase()}).`);
        if (wo.actualStart && date < wo.actualStart) throw new BusinessError("La fecha de término es anterior al inicio real.");
        await tx.workOrder.update({ where: { id: wo.id }, data: { status: "TERMINADA", actualEnd: date } });
        await tx.auditLog.create({ data: { userId: user.id, action: "STATUS_CHANGE", entity: "WorkOrder", entityId: wo.id, before: { status: wo.status }, after: { status: "TERMINADA", actualEnd: date.toISOString().slice(0, 10) } } });
        return { ok: true as const, status: "TERMINADA" };
      }
      if (wo.status !== "TERMINADA") throw new BusinessError(`Primero concluya la ${wo.number} (está ${wo.status.toLowerCase()}).`);
      const released = await releaseReservations(tx, wo.id);
      await tx.workOrder.update({ where: { id: wo.id }, data: { status: "CERRADA" } });
      await tx.auditLog.create({ data: { userId: user.id, action: "STATUS_CHANGE", entity: "WorkOrder", entityId: wo.id, before: { status: wo.status }, after: { status: "CERRADA", releasedReservations: released } } });
      if (wo.quoteId) await moveQuote(tx, wo.quoteId, "CERRADA", user, `Cierre de la ${wo.number}`);
      return { ok: true as const, status: "CERRADA", released };
    });
  } catch (e) {
    return toFailure(e);
  }
}

export interface InvoiceRegistered {
  ok: true;
  /** true si era la primera factura (la OT y su cotización pasaron a FACTURADA) */
  firstInvoice: boolean;
  /** Reservas de stock liberadas (la OT estaba solo concluida: facturar también la cierra) */
  released: number;
  /** Partes ENVIADOS que siguen pendientes de revisión (no bloquean la factura) */
  pendingLogs: number;
}

/**
 * Registra (o corrige) la factura al cliente de una OT concluida, cerrada o ya facturada.
 * La primera factura deja la OT y su cotización en FACTURADA, el estado final del ciclo; si la OT
 * estaba solo concluida (TERMINADA) también se cierra: se liberan sus reservas de stock.
 * Los partes diarios pendientes no la bloquean (se pueden revisar después), pero se informan.
 */
export async function registerInvoice(user: CurrentUser, input: { workOrderId: string; invoiceRef: string; invoicedAt: string }): Promise<InvoiceRegistered | Failure> {
  try {
    const ref = input.invoiceRef.trim().toUpperCase();
    if (!ref) throw new BusinessError("Indique el número de factura.");
    if (!/^[A-Z0-9][A-Z0-9-]{2,39}$/.test(ref)) throw new BusinessError("Número de factura inválido: use letras, números y guiones (p. ej. F001-00001234).");
    if (input.invoicedAt > todayInLima()) throw new BusinessError("La fecha de factura no puede ser futura.");
    return await prisma.$transaction(async (tx) => {
      const wo = await lockWorkOrder(tx, input.workOrderId);
      if (wo.status !== "TERMINADA" && wo.status !== "CERRADA" && wo.status !== "FACTURADA") {
        throw new BusinessError(`Solo se factura una OT concluida o cerrada (la ${wo.number} está ${wo.status.toLowerCase().replace("_", " ")}).`);
      }
      if (wo.actualEnd && day(input.invoicedAt) < wo.actualEnd) throw new BusinessError("La fecha de la factura es anterior al término real de la OT.");
      const firstInvoice = wo.status !== "FACTURADA";
      const released = wo.status === "TERMINADA" ? await releaseReservations(tx, wo.id) : 0;
      await tx.workOrder.update({ where: { id: wo.id }, data: { invoiceRef: ref, invoicedAt: day(input.invoicedAt), status: "FACTURADA" } });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: firstInvoice ? "STATUS_CHANGE" : "UPDATE",
          entity: "WorkOrder",
          entityId: wo.id,
          before: { status: wo.status, invoiceRef: wo.invoiceRef, invoicedAt: wo.invoicedAt?.toISOString().slice(0, 10) ?? null },
          after: { status: "FACTURADA", invoiceRef: ref, invoicedAt: input.invoicedAt, ...(released ? { releasedReservations: released } : {}) },
        },
      });
      // Sincroniza la cotización comercial asociada (EN_EJECUCION / CERRADA → FACTURADA)
      if (wo.quoteId && firstInvoice) await moveQuote(tx, wo.quoteId, "FACTURADA", user, `Factura ${ref} de la ${wo.number}`);
      const pendingLogs = await tx.dailyWorkLog.count({ where: { workOrderId: wo.id, status: "ENVIADO" } });
      return { ok: true as const, firstInvoice, released, pendingLogs };
    });
  } catch (e) {
    return toFailure(e);
  }
}


/** Residente y supervisor de campo de la OT (el supervisor solo ve y reporta sus OT asignadas). */
export async function assignWorkOrderTeam(
  user: CurrentUser,
  input: { workOrderId: string; residentId: string | null; supervisorId: string | null },
): Promise<{ ok: true } | Failure> {
  try {
    return await prisma.$transaction(async (tx) => {
      const wo = await lockWorkOrder(tx, input.workOrderId);
      if (isWorkOrderClosed(wo.status)) throw new BusinessError(`La ${wo.number} está cerrada.`);
      const check = async (userId: string | null, roles: string[], label: string) => {
        if (!userId) return;
        const u = await tx.user.findUnique({ where: { id: userId }, select: { isActive: true, name: true, roles: { select: { role: { select: { code: true } } } } } });
        if (!u || !u.isActive) throw new BusinessError(`El ${label} elegido no existe o está inactivo.`);
        if (!u.roles.some((r) => roles.includes(r.role.code))) throw new BusinessError(`${u.name} no tiene el rol de ${label}.`);
      };
      await check(input.residentId, ["RESIDENTE", "GERENTE_TECNICO", "ADMIN"], "residente");
      await check(input.supervisorId, ["SUPERVISOR", "RESIDENTE", "ADMIN"], "supervisor de campo");
      await tx.workOrder.update({ where: { id: wo.id }, data: { residentId: input.residentId, supervisorId: input.supervisorId } });
      await tx.auditLog.create({
        data: {
          userId: user.id, action: "UPDATE", entity: "WorkOrder", entityId: wo.id,
          before: { residentId: wo.residentId, supervisorId: wo.supervisorId }, after: { residentId: input.residentId, supervisorId: input.supervisorId },
        },
      });
      return { ok: true as const };
    });
  } catch (e) {
    return toFailure(e);
  }
}
