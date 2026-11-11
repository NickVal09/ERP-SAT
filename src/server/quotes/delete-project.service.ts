import "server-only";
import { rm } from "node:fs/promises";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { removeStoredFile } from "@/server/documents/storage";
import { removeEvidence } from "@/server/operations/evidence";
import { BusinessError, toFailure } from "@/server/quotes/budget.service";

/**
 * Eliminación forzada de un PROYECTO (solo ADMIN): todas las revisiones de un código de
 * cotización (SAT-26-PE-0001 Rev A, B…) en cualquier estado, con su Orden de Trabajo y todo lo
 * que cuelga de ellas, en una sola transacción y en orden de llaves foráneas:
 *
 *   1. Firmas SSOMA, tareo, fotos y partes diarios (avance, MO, equipos, materiales)
 *   2. Curva S, cronograma (tareas, dependencias, líneas base), cuadrillas y SSOMA de obra
 *   3. Reservas de almacén y la Orden de Trabajo
 *   4. SolPed, cuadros comparativos, órdenes de compra y sus líneas
 *   5. Firmas HMAC de aprobación, documentos generados (FCC), TDR y visitas técnicas
 *   6. Partidas, APU y márgenes; por último las revisiones de la cotización
 *
 * El KARDEX NO se borra: los movimientos de almacén (salidas a obra, recepciones de OC) son
 * hechos físicos y sus saldos encadenados cuadran el stock. Solo se desvinculan de la OT, de la
 * OC y de la partida (el documento de referencia —vale, guía— queda en el movimiento).
 * Los triggers de bloqueo se suspenden solo dentro de la transacción. La auditoría anterior se
 * conserva y se agrega una entrada con el resumen de lo borrado.
 */

type Tx = Prisma.TransactionClient;
type Failure = { ok: false; error: string };

/** Tablas cuyos triggers (bloqueo de revisiones, inmutabilidad) se suspenden durante el borrado. */
const TRIGGER_TABLES = [
  "project_quotes",
  "wbs_items",
  "apu_headers",
  "apu_details",
  "overhead_items",
  "quote_markups",
  "inventory_movements",
  "schedule_baselines",
  "schedule_baseline_tasks",
];

export interface ProjectDeletionPreview {
  code: string;
  title: string;
  client: string;
  revisions: { id: string; revision: string; status: string }[];
  workOrders: { id: string; number: string; status: string; invoiceRef: string | null }[];
  counts: Record<string, number>;
}

async function family(db: Tx | typeof prisma, quoteId: string) {
  const q = await db.projectQuote.findUnique({ where: { id: quoteId }, select: { code: true } });
  if (!q) throw new BusinessError("La cotización ya no existe.");
  const revisions = await db.projectQuote.findMany({
    where: { code: q.code },
    orderBy: { revisionNumber: "asc" },
    select: { id: true, revision: true, status: true, title: true, client: { select: { businessName: true } }, workOrder: { select: { id: true, number: true, status: true, invoiceRef: true } } },
  });
  return { code: q.code, revisions };
}

const n = async (db: Tx | typeof prisma, sql: string, ...params: unknown[]) => Number((await db.$queryRawUnsafe<{ n: bigint }[]>(sql, ...params))[0]?.n ?? 0);

/** Qué se borraría (para el modal de confirmación). */
export async function previewProjectDeletion(quoteId: string): Promise<ProjectDeletionPreview> {
  const f = await family(prisma, quoteId);
  const quoteIds = f.revisions.map((r) => r.id);
  const woIds = f.revisions.flatMap((r) => (r.workOrder ? [r.workOrder.id] : []));
  const counts: Record<string, number> = {
    "partidas (WBS)": await n(prisma, `SELECT count(*) AS n FROM wbs_items WHERE "quoteId" = ANY($1::text[])`, quoteIds),
    "firmas de aprobación": await n(prisma, `SELECT count(*) AS n FROM quote_approvals WHERE "quoteId" = ANY($1::text[])`, quoteIds),
    "partes diarios": await n(prisma, `SELECT count(*) AS n FROM daily_work_logs WHERE "workOrderId" = ANY($1::text[])`, woIds),
    "SolPed": await n(prisma, `SELECT count(*) AS n FROM purchase_requisitions WHERE "quoteId" = ANY($1::text[]) OR "workOrderId" = ANY($2::text[])`, quoteIds, woIds),
    "órdenes de compra": await n(
      prisma,
      `SELECT count(*) AS n FROM purchase_orders WHERE "workOrderId" = ANY($2::text[]) OR "requisitionId" IN (SELECT id FROM purchase_requisitions WHERE "quoteId" = ANY($1::text[]) OR "workOrderId" = ANY($2::text[]))`,
      quoteIds,
      woIds,
    ),
    "reservas de stock": await n(prisma, `SELECT count(*) AS n FROM stock_reservations WHERE "workOrderId" = ANY($1::text[])`, woIds),
    "documentos generados (FCC)": await n(prisma, `SELECT count(*) AS n FROM generated_documents WHERE "quoteId" = ANY($1::text[])`, quoteIds),
    "TDR del cliente": await n(prisma, `SELECT count(*) AS n FROM quote_tdr_documents WHERE "quoteId" = ANY($1::text[])`, quoteIds),
    "visitas técnicas": await n(prisma, `SELECT count(*) AS n FROM field_visits WHERE "quoteId" = ANY($1::text[])`, quoteIds),
    "movimientos de kardex (se conservan, desvinculados)": await n(prisma, `SELECT count(*) AS n FROM inventory_movements WHERE "workOrderId" = ANY($1::text[])`, woIds),
  };
  return {
    code: f.code,
    title: f.revisions.at(-1)?.title ?? "",
    client: f.revisions.at(-1)?.client.businessName ?? "",
    revisions: f.revisions.map((r) => ({ id: r.id, revision: r.revision, status: r.status })),
    workOrders: f.revisions.flatMap((r) => (r.workOrder ? [r.workOrder] : [])),
    counts,
  };
}

/**
 * Borra el proyecto completo. `confirmCode` debe ser el código de la cotización (segunda
 * verificación del modal). Devuelve las filas borradas por tabla.
 */
export async function deleteProject(admin: CurrentUser, quoteId: string, confirmCode: string): Promise<{ ok: true; code: string; deleted: Record<string, number>; detachedMovements: number } | Failure> {
  const files = { evidence: [] as string[], documents: [] as string[], quoteDirs: [] as string[] };
  try {
    const result = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '15s'`);
        const f = await family(tx, quoteId);
        if (confirmCode.trim().toUpperCase() !== f.code.toUpperCase()) throw new BusinessError(`Para confirmar escriba el código exacto: ${f.code}.`);
        const quoteIds = f.revisions.map((r) => r.id);
        // Bloquea las revisiones y sus OT mientras se borran
        await tx.$queryRawUnsafe(`SELECT id FROM project_quotes WHERE id = ANY($1::text[]) FOR UPDATE`, quoteIds);
        const woIds = (await tx.workOrder.findMany({ where: { quoteId: { in: quoteIds } }, select: { id: true } })).map((w) => w.id);
        if (woIds.length) await tx.$queryRawUnsafe(`SELECT id FROM work_orders WHERE id = ANY($1::text[]) FOR UPDATE`, woIds);

        const ids = async (sql: string, ...params: unknown[]) => (await tx.$queryRawUnsafe<{ id: string }[]>(sql, ...params)).map((r) => r.id);
        const logIds = await ids(`SELECT id FROM daily_work_logs WHERE "workOrderId" = ANY($1::text[])`, woIds);
        const wbsIds = await ids(`SELECT id FROM wbs_items WHERE "quoteId" = ANY($1::text[])`, quoteIds);
        const reqIds = await ids(`SELECT id FROM purchase_requisitions WHERE "quoteId" = ANY($1::text[]) OR "workOrderId" = ANY($2::text[])`, quoteIds, woIds);
        const poIds = await ids(`SELECT id FROM purchase_orders WHERE "workOrderId" = ANY($1::text[]) OR "requisitionId" = ANY($2::text[])`, woIds, reqIds);
        const poLineIds = await ids(`SELECT id FROM purchase_order_lines WHERE "purchaseOrderId" = ANY($1::text[])`, poIds);
        const ssomaIds = [
          ...logIds,
          ...(await ids(`SELECT id FROM work_permits WHERE "workOrderId" = ANY($1::text[])`, woIds)),
          ...(await ids(`SELECT id FROM safety_analyses WHERE "workOrderId" = ANY($1::text[])`, woIds)),
          ...(await ids(`SELECT id FROM safety_talks WHERE "workOrderId" = ANY($1::text[])`, woIds)),
          ...(await ids(`SELECT id FROM safety_files WHERE "workOrderId" = ANY($1::text[])`, woIds)),
        ];

        // Archivos a borrar del disco después de confirmar
        files.evidence = (await tx.dailyLogPhoto.findMany({ where: { dailyLogId: { in: logIds } }, select: { fileKey: true } })).map((p) => p.fileKey);
        files.documents = (
          await tx.generatedDocument.findMany({ where: { OR: [{ quoteId: { in: quoteIds } }, { requisitionId: { in: reqIds } }, { purchaseOrderId: { in: poIds } }] }, select: { storageKey: true } })
        ).map((d) => d.storageKey);
        files.quoteDirs = quoteIds;

        const deleted: Record<string, number> = {};
        const del = async (label: string, sql: string, ...params: unknown[]) => {
          deleted[label] = (deleted[label] ?? 0) + (await tx.$executeRawUnsafe(sql, ...params));
        };

        for (const t of TRIGGER_TABLES) await tx.$executeRawUnsafe(`ALTER TABLE "${t}" DISABLE TRIGGER USER`);

        // Kardex: se conserva, solo se desvincula de lo que se borra
        const detachedMovements = await tx.$executeRawUnsafe(
          `UPDATE inventory_movements SET
             "workOrderId" = CASE WHEN "workOrderId" = ANY($1::text[]) THEN NULL ELSE "workOrderId" END,
             "purchaseOrderLineId" = CASE WHEN "purchaseOrderLineId" = ANY($2::text[]) THEN NULL ELSE "purchaseOrderLineId" END,
             "wbsItemId" = CASE WHEN "wbsItemId" = ANY($3::text[]) THEN NULL ELSE "wbsItemId" END
           WHERE "workOrderId" = ANY($1::text[]) OR "purchaseOrderLineId" = ANY($2::text[]) OR "wbsItemId" = ANY($3::text[])`,
          woIds,
          poLineIds,
          wbsIds,
        );

        // 1. Partes diarios y lo que cuelga de ellos
        await del("firmas SSOMA", `DELETE FROM safety_signatures WHERE "entityId" = ANY($1::text[])`, ssomaIds);
        await del("tareo", `DELETE FROM attendance_records WHERE "workOrderId" = ANY($1::text[]) OR "dailyLogId" = ANY($2::text[])`, woIds, logIds);
        await del("fotos de partes", `DELETE FROM daily_log_photos WHERE "dailyLogId" = ANY($1::text[])`, logIds);
        await del("partes diarios", `DELETE FROM daily_work_logs WHERE id = ANY($1::text[])`, logIds); // avance, MO, equipos y materiales en cascada

        // 2. Cronograma, curva S, cuadrillas y SSOMA de obra
        await del("cargos de PETS", `DELETE FROM procedure_acks WHERE "workOrderId" = ANY($1::text[])`, woIds);
        for (const t of ["s_curve_snapshots", "crew_assignments", "iperc_rows", "work_permits", "safety_analyses", "safety_talks", "safety_files", "schedule_baselines"]) {
          await del(t, `DELETE FROM "${t}" WHERE "workOrderId" = ANY($1::text[])`, woIds); // tareas de línea base en cascada
        }
        await del("dependencias del cronograma", `DELETE FROM task_dependencies WHERE "predecessorId" IN (SELECT id FROM work_order_tasks WHERE "workOrderId" = ANY($1::text[])) OR "successorId" IN (SELECT id FROM work_order_tasks WHERE "workOrderId" = ANY($1::text[]))`, woIds);
        await del("tareas de la OT", `DELETE FROM work_order_tasks WHERE "workOrderId" = ANY($1::text[])`, woIds);

        // 3. Reservas y OT (el almacén de obra y los equipos en sitio quedan sin OT)
        await del("reservas de stock", `DELETE FROM stock_reservations WHERE "workOrderId" = ANY($1::text[])`, woIds);

        // 4. Compras (las OC antes que las SolPed: la OC referencia a la SolPed)
        await del("documentos generados", `DELETE FROM generated_documents WHERE "quoteId" = ANY($1::text[]) OR "requisitionId" = ANY($2::text[]) OR "purchaseOrderId" = ANY($3::text[])`, quoteIds, reqIds, poIds);
        await del("líneas de OC", `DELETE FROM purchase_order_lines WHERE "purchaseOrderId" = ANY($1::text[])`, poIds);
        await del("órdenes de compra", `DELETE FROM purchase_orders WHERE id = ANY($1::text[])`, poIds);
        await del("cuadros comparativos", `DELETE FROM supplier_quote_reviews WHERE "requisitionId" = ANY($1::text[])`, reqIds);
        await del("líneas de SolPed", `DELETE FROM purchase_requisition_lines WHERE "requisitionId" = ANY($1::text[])`, reqIds);
        await del("SolPed", `DELETE FROM purchase_requisitions WHERE id = ANY($1::text[])`, reqIds);
        await del("órdenes de trabajo", `DELETE FROM work_orders WHERE id = ANY($1::text[])`, woIds);

        // 5 y 6. Cotización: firmas, TDR, visitas, partidas, APU, GG, márgenes y revisiones
        await tx.$executeRawUnsafe(`UPDATE project_quotes SET "previousRevisionId" = NULL WHERE id = ANY($1::text[])`, quoteIds);
        await del("firmas de aprobación", `DELETE FROM quote_approvals WHERE "quoteId" = ANY($1::text[])`, quoteIds);
        await del("TDR", `DELETE FROM quote_tdr_documents WHERE "quoteId" = ANY($1::text[])`, quoteIds);
        await del("visitas técnicas", `DELETE FROM field_visits WHERE "quoteId" = ANY($1::text[])`, quoteIds); // fotos en cascada
        await del("procedimientos por partida", `DELETE FROM wbs_item_procedures WHERE "wbsItemId" = ANY($1::text[])`, wbsIds);
        await del("detalle de APU", `DELETE FROM apu_details WHERE "apuHeaderId" IN (SELECT id FROM apu_headers WHERE "wbsItemId" = ANY($1::text[]))`, wbsIds);
        await del("APU", `DELETE FROM apu_headers WHERE "wbsItemId" = ANY($1::text[])`, wbsIds);
        await tx.$executeRawUnsafe(`UPDATE wbs_items SET "parentId" = NULL WHERE "quoteId" = ANY($1::text[])`, quoteIds);
        await del("partidas (WBS)", `DELETE FROM wbs_items WHERE id = ANY($1::text[])`, wbsIds);
        await del("gastos generales", `DELETE FROM overhead_items WHERE "quoteId" = ANY($1::text[])`, quoteIds);
        await del("márgenes", `DELETE FROM quote_markups WHERE "quoteId" = ANY($1::text[])`, quoteIds);
        await del("revisiones de la cotización", `DELETE FROM project_quotes WHERE id = ANY($1::text[])`, quoteIds);

        for (const t of TRIGGER_TABLES) await tx.$executeRawUnsafe(`ALTER TABLE "${t}" ENABLE TRIGGER USER`);

        await tx.auditLog.create({
          data: {
            userId: admin.id,
            action: "DELETE",
            entity: "ProyectoEliminado",
            entityId: f.code,
            before: {
              code: f.code,
              title: f.revisions.at(-1)?.title ?? null,
              client: f.revisions.at(-1)?.client.businessName ?? null,
              revisions: f.revisions.map((r) => `${r.revision} (${r.status})`),
              workOrders: f.revisions.flatMap((r) => (r.workOrder ? [`${r.workOrder.number} (${r.workOrder.status}${r.workOrder.invoiceRef ? `, factura ${r.workOrder.invoiceRef}` : ""})`] : [])),
            },
            after: { deleted, detachedMovements } as Prisma.InputJsonValue,
          },
        });
        return { code: f.code, deleted, detachedMovements };
      },
      { timeout: 120_000, maxWait: 15_000 },
    );

    // Archivos del proyecto (fuera de la transacción: si alguno falla, la base ya quedó bien)
    await removeEvidence(files.evidence).catch(() => undefined);
    for (const key of files.documents) await removeStoredFile(key).catch(() => undefined);
    const cwd = process.cwd();
    const roots = [process.env.TDR_STORAGE_DIR || path.join(cwd, "storage", "tdr"), process.env.FIELD_VISIT_STORAGE_DIR || path.join(cwd, "storage", "visitas")].map((r) => path.resolve(r));
    for (const root of roots) {
      for (const id of files.quoteDirs) {
        if (!/^[a-z0-9]+$/i.test(id)) continue;
        await rm(path.join(root, id), { recursive: true, force: true }).catch(() => undefined);
      }
    }
    return { ok: true as const, ...result };
  } catch (e) {
    return toFailure(e);
  }
}
