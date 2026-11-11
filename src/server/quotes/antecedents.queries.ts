import "server-only";
import { hasPermission, type CurrentUser } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { isQuoteEditable } from "@/lib/engine/apu-engine";
import { todayInLima } from "@/lib/quotes/new-quote";
import type { FieldAntecedents, FieldVisitSummary } from "@/lib/quotes/field-antecedents";
import type { TdrCondition } from "@/lib/quotes/tdr-parser";
import { readTdrAnalysis } from "@/lib/validation/tdr";

/**
 * Antecedentes técnicos (TDR y visitas) de una cotización. Se consultan por el
 * CÓDIGO de la cotización: los registrados en la Rev A se ven en la Rev B.
 */

/** Texto extraído que se envía a la pantalla (el resto se consulta en el archivo original). */
const TEXT_PREVIEW = 30_000;

const day = (d: Date) => d.toISOString().slice(0, 10);
const names = (json: unknown): string[] => (Array.isArray(json) ? json.filter((x): x is string => typeof x === "string") : []);

const visitInclude = {
  quote: { select: { id: true, revision: true } },
  createdBy: { select: { name: true } },
  photos: { orderBy: { sortOrder: "asc" as const }, select: { id: true, caption: true, width: true, height: true, sizeBytes: true } },
};

function visitSummary(v: {
  id: string;
  visitDate: Date;
  attendees: unknown;
  clientContact: string | null;
  clientContactRole: string | null;
  accessibility: string | null;
  interferences: string | null;
  needsScaffold: boolean;
  needsManlift: boolean;
  needsLoto: boolean;
  needsPetar: boolean;
  otherRequirements: string | null;
  notes: string | null;
  quote: { revision: string };
  photos: unknown[];
}): FieldVisitSummary {
  return {
    id: v.id,
    visitDate: day(v.visitDate),
    revision: v.quote.revision,
    attendees: names(v.attendees),
    clientContact: v.clientContact,
    clientContactRole: v.clientContactRole,
    accessibility: v.accessibility,
    interferences: v.interferences,
    needsScaffold: v.needsScaffold,
    needsManlift: v.needsManlift,
    needsLoto: v.needsLoto,
    needsPetar: v.needsPetar,
    otherRequirements: v.otherRequirements,
    notes: v.notes,
    photoCount: v.photos.length,
  };
}

/** Página «TDR y visita» de una revisión. */
export async function loadTdrPage(quoteId: string, user: CurrentUser) {
  const quote = await prisma.projectQuote.findUniqueOrThrow({
    where: { id: quoteId },
    select: {
      id: true, code: true, revision: true, title: true, status: true, isLocked: true,
      client: { select: { businessName: true } },
      contact: { select: { name: true, position: true } },
    },
  });
  const byCode = { quote: { code: quote.code } };
  const canEdit = hasPermission(user, "quote", "UPDATE") && quote.status !== "SUPERADA";
  const [docs, visits, users, employees, latest, units] = await Promise.all([
    prisma.quoteTdrDocument.findMany({
      where: byCode,
      orderBy: { createdAt: "desc" },
      include: { quote: { select: { id: true, revision: true } }, uploadedBy: { select: { name: true } } },
    }),
    prisma.fieldVisit.findMany({ where: byCode, orderBy: [{ visitDate: "desc" }, { createdAt: "desc" }], include: visitInclude }),
    // Nombres para el formulario de visita: solo a quien puede registrarla
    canEdit ? prisma.user.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { name: true, jobTitle: true } }) : Promise.resolve([]),
    canEdit
      ? prisma.employee.findMany({
          where: { isActive: true },
          orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
          take: 3000,
          select: { firstName: true, lastName: true, jobTitle: { select: { name: true } } },
        })
      : Promise.resolve([]),
    prisma.projectQuote.findFirst({ where: { code: quote.code }, orderBy: { revisionNumber: "desc" }, select: { id: true, revision: true } }),
    prisma.unitOfMeasure.findMany({ orderBy: { code: "asc" }, select: { code: true, name: true } }),
  ]);

  // Personal sugerido para «asistentes»: usuarios y trabajadores activos (sin repetir nombres)
  const people = new Map<string, string | null>();
  for (const u of users) if (u.name.trim()) people.set(u.name.trim(), u.jobTitle);
  for (const e of employees) {
    const name = `${e.firstName} ${e.lastName}`.replace(/\s+/g, " ").trim();
    if (name && !people.has(name)) people.set(name, e.jobTitle.name);
  }

  return {
    quote: {
      id: quote.id,
      code: quote.code,
      revision: quote.revision,
      title: quote.title,
      status: quote.status,
      clientName: quote.client.businessName,
      contactName: quote.contact?.name ?? null,
      contactRole: quote.contact?.position ?? null,
    },
    /** Revisión vigente (si esta fue superada, el trabajo se hace allí) */
    latest: latest && latest.id !== quote.id ? latest : null,
    canEdit,
    /** Puede agregar partidas al presupuesto de ESTA revisión */
    budgetEditable: isQuoteEditable(quote) && hasPermission(user, "apu", "UPDATE"),
    today: todayInLima(),
    docs: docs.map((d) => ({
      id: d.id,
      fileName: d.fileName,
      mimeType: d.mimeType,
      sizeBytes: d.sizeBytes,
      revision: d.quote.revision,
      thisRevision: d.quote.id === quote.id,
      parseStatus: d.parseStatus,
      parseMessage: d.parseMessage,
      text: d.extractedText ? d.extractedText.slice(0, TEXT_PREVIEW) : null,
      textTruncated: (d.extractedText?.length ?? 0) > TEXT_PREVIEW,
      analysis: readTdrAnalysis(d.analysis) ?? { items: [], term: null, conditions: [], reviewedAt: null, reviewedBy: null },
      uploadedBy: d.uploadedBy.name,
      createdAt: d.createdAt.toISOString(),
    })),
    visits: visits.map((v) => ({
      ...visitSummary(v),
      thisRevision: v.quote.id === quote.id,
      createdBy: v.createdBy.name,
      createdAt: v.createdAt.toISOString(),
      photos: v.photos.map((p) => ({ id: p.id, caption: p.caption, width: p.width, height: p.height, sizeBytes: p.sizeBytes, url: `/api/visitas/fotos/${p.id}` })),
    })),
    people: [...people].map(([name, role]) => ({ name, role })),
    units,
  };
}
export type TdrPageData = Awaited<ReturnType<typeof loadTdrPage>>;

/** Panel «Antecedentes de campo» del editor de presupuesto. */
export async function loadFieldAntecedents(quoteId: string): Promise<FieldAntecedents | null> {
  const quote = await prisma.projectQuote.findUnique({ where: { id: quoteId }, select: { code: true } });
  if (!quote) return null;
  const byCode = { quote: { code: quote.code } };
  const [docs, visitCount, latestVisit, units] = await Promise.all([
    prisma.quoteTdrDocument.findMany({
      where: byCode,
      orderBy: { createdAt: "desc" },
      select: { id: true, fileName: true, analysis: true, quote: { select: { revision: true } } },
    }),
    prisma.fieldVisit.count({ where: byCode }),
    prisma.fieldVisit.findFirst({ where: byCode, orderBy: [{ visitDate: "desc" }, { createdAt: "desc" }], include: { quote: { select: { revision: true } }, photos: { select: { id: true } } } }),
    prisma.unitOfMeasure.findMany({ orderBy: { code: "asc" }, select: { code: true } }),
  ]);

  const analyzed = docs.map((d) => ({ doc: d, a: readTdrAnalysis(d.analysis) }));
  const withTerm = analyzed.find((x) => x.a?.term && (x.a.term.days || x.a.term.text));
  const conditions: TdrCondition[] = [];
  const seen = new Set<string>();
  for (const { a } of analyzed) {
    for (const c of a?.conditions ?? []) {
      const key = `${c.topic}|${c.text.toLowerCase().slice(0, 120)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      conditions.push(c);
    }
  }

  return {
    tdrCount: docs.length,
    visitCount,
    latestVisit: latestVisit ? visitSummary(latestVisit) : null,
    term: withTerm?.a?.term ? { ...withTerm.a.term, fileName: withTerm.doc.fileName } : null,
    conditions: conditions.slice(0, 30),
    itemGroups: analyzed
      .filter((x) => (x.a?.items.length ?? 0) > 0)
      .map(({ doc, a }) => ({ docId: doc.id, fileName: doc.fileName, revision: doc.quote.revision, reviewed: Boolean(a?.reviewedAt), items: a!.items })),
    unitCodes: units.map((u) => u.code),
  };
}
