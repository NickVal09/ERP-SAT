import "server-only";
import type { Prisma, Shift } from "@prisma/client";
import { prisma } from "@/server/db";
import { safetyGate, type GateResult } from "@/lib/ssoma/gate";
import { petarFor } from "@/lib/ssoma/safety-file";
import { safetyTasks } from "./safety-file.service";

/**
 * Verificación SSOMA del parte diario con datos de la base: charla del turno,
 * habilitación (SCTR / EMO) de los trabajadores del parte y PETAR autorizados para
 * las partidas de alto riesgo trabajadas ese día.
 */

type Db = Prisma.TransactionClient | typeof prisma;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (dt: Date) => dt.toISOString().slice(0, 10);

export interface DailyGateArgs {
  workOrderId: string;
  logDate: string;
  shift: Shift;
  /** Trabajadores de la ficha de RR. HH. en el parte */
  employeeIds: string[];
  /** Partidas con avance, personal o equipos en el parte */
  wbsItemIds: string[];
}

export type DailyGate = GateResult & { talk: { topic: string; attendeeCount: number } | null };

export async function dailyLogGate(db: Db, a: DailyGateArgs): Promise<DailyGate> {
  const talk = await db.safetyTalk.findUnique({
    where: { workOrderId_talkDate_shift: { workOrderId: a.workOrderId, talkDate: day(a.logDate), shift: a.shift } },
    select: { topic: true, attendeeCount: true },
  });
  const ids = [...new Set(a.employeeIds)];
  const employees = ids.length
    ? await db.employee.findMany({ where: { id: { in: ids } }, select: { firstName: true, lastName: true, isActive: true, sctrExpiry: true, emoExpiry: true, emoResult: true } })
    : [];
  const worked = new Set(a.wbsItemIds);
  const tasks = worked.size ? (await safetyTasks(db, a.workOrderId, { persistSuggestions: false })).filter((t) => worked.has(t.wbsItemId)) : [];
  const permits = await db.workPermit.findMany({ where: { workOrderId: a.workOrderId, workDate: day(a.logDate) }, select: { number: true, type: true, status: true, wbsItemIds: true } });
  const result = safetyGate({
    logDate: a.logDate,
    talk,
    workers: employees.map((e) => ({
      name: `${e.lastName}, ${e.firstName}`,
      isActive: e.isActive,
      sctrExpiry: e.sctrExpiry && iso(e.sctrExpiry),
      emoExpiry: e.emoExpiry && iso(e.emoExpiry),
      emoResult: e.emoResult,
    })),
    tasks: tasks.map((t) => ({ wbsItemId: t.wbsItemId, code: t.code, description: t.description, petar: petarFor(t.procedureCodes) })),
    permits,
  });
  return { ...result, talk };
}

/** Verificación de un parte ya guardado (detalle del parte y aprobación). */
export async function gateForDailyLog(db: Db, dailyLogId: string): Promise<DailyGate | null> {
  const log = await db.dailyWorkLog.findUnique({
    where: { id: dailyLogId },
    select: {
      workOrderId: true,
      logDate: true,
      shift: true,
      progress: { select: { wbsItemId: true } },
      labor: { select: { wbsItemId: true, employeeId: true } },
      equipment: { select: { wbsItemId: true } },
    },
  });
  if (!log) return null;
  const wbs = [...log.progress, ...log.labor, ...log.equipment].flatMap((r) => (r.wbsItemId ? [r.wbsItemId] : []));
  return dailyLogGate(db, {
    workOrderId: log.workOrderId,
    logDate: iso(log.logDate),
    shift: log.shift,
    employeeIds: log.labor.flatMap((l) => (l.employeeId ? [l.employeeId] : [])),
    wbsItemIds: wbs,
  });
}

/** Para las páginas (fuera de transacción). */
export const loadDailyLogGate = (dailyLogId: string) => gateForDailyLog(prisma, dailyLogId);
