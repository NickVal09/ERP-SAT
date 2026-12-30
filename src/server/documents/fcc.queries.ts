import "server-only";
import { prisma } from "@/server/db";
import { hasPermission, type CurrentUser } from "@/server/auth/rbac";
import { isQuoteEditable } from "@/lib/engine/apu-engine";
import { budgetSnapshot } from "@/server/quotes/signature";
import type { CommercialTerms } from "@/lib/validation/documents";
import { loadCompanyProfile } from "./fcc.data";
import { fccOfficialBlock, sha256, verifyApprovedContent, type StoredDocumentState } from "./fcc.service";
import { openCompanyLogo } from "./logo.service";
import { readStoredFile } from "./storage";

export type FccPageData = Awaited<ReturnType<typeof loadFccPage>>;

/** Página FCC: textos comerciales, datos de empresa, emisión y documentos emitidos (verificados). */
export async function loadFccPage(quoteId: string, user: CurrentUser) {
  const [q, company, logo] = await Promise.all([
    prisma.projectQuote.findUniqueOrThrow({
      where: { id: quoteId },
      select: {
        id: true, code: true, revision: true, title: true, status: true, isLocked: true, currency: true, cacheTotal: true, quoteDate: true,
        location: true, validityDays: true, executionDays: true, startDate: true, scope: true, paymentTerms: true, deliveryTerms: true, warrantyTerms: true, exclusions: true, notes: true,
        client: { select: { businessName: true } },
        documents: {
          where: { type: "FCC" },
          orderBy: { createdAt: "desc" },
          select: { id: true, fileName: true, storageKey: true, sha256: true, showCostBreakdown: true, createdAt: true, generatedBy: { select: { name: true } } },
        },
      },
    }),
    loadCompanyProfile(prisma),
    openCompanyLogo(prisma),
  ]);

  const editable = isQuoteEditable(q);
  const blocked = fccOfficialBlock(q);
  // Bloqueada: el total aprobado (caché congelada). Abierta: el total vigente, igual que el PDF.
  const total = q.isLocked ? q.cacheTotal.toNumber() : (await budgetSnapshot(prisma, quoteId)).summary.total;
  const integrity = blocked ? null : await verifyApprovedContent(prisma, quoteId);
  const canExport = hasPermission(user, "quote", "EXPORT");

  const documents = await Promise.all(
    q.documents.map(async (doc) => {
      const bytes = await readStoredFile(doc.storageKey);
      const state: StoredDocumentState = !bytes ? "SIN_ARCHIVO" : sha256(bytes) === doc.sha256 ? "OK" : "ALTERADO";
      return {
        id: doc.id,
        number: doc.fileName.split(" ")[0] ?? doc.fileName,
        fileName: doc.fileName,
        sha256: doc.sha256,
        breakdown: doc.showCostBreakdown,
        createdAt: doc.createdAt.toISOString(),
        generatedBy: doc.generatedBy.name,
        state,
      };
    }),
  );

  const terms: CommercialTerms = {
    location: q.location ?? "",
    startDate: q.startDate ? q.startDate.toISOString().slice(0, 10) : null,
    validityDays: q.validityDays,
    executionDays: q.executionDays,
    scope: q.scope ?? "",
    paymentTerms: q.paymentTerms ?? "",
    deliveryTerms: q.deliveryTerms ?? "",
    warrantyTerms: q.warrantyTerms ?? "",
    exclusions: q.exclusions ?? "",
    notes: q.notes ?? "",
  };

  return {
    quote: {
      id: q.id,
      code: q.code,
      revision: q.revision,
      title: q.title,
      status: q.status,
      isLocked: q.isLocked,
      currency: q.currency,
      total,
      clientName: q.client.businessName,
      /** Fecha de emisión (AAAA-MM-DD): de ella se cuenta la validez de la oferta */
      quoteDate: q.quoteDate.toISOString().slice(0, 10),
    },
    terms,
    canEditTerms: editable && hasPermission(user, "quote", "UPDATE"),
    termsNote: editable
      ? null
      : q.status === "EN_REVISION"
        ? "En aprobación: retírela de aprobación para cambiar los textos."
        : "Revisión bloqueada: los textos forman parte de lo aprobado. Para cambiarlos, cree una nueva revisión.",
    company,
    logo: logo && {
      // La huella en la URL invalida la caché del navegador al cambiar el logo
      url: `/api/company/logo?v=${logo.meta.sha256.slice(0, 12)}`,
      fileName: logo.meta.fileName,
      format: logo.meta.format,
      width: logo.meta.width,
      height: logo.meta.height,
      bytes: logo.meta.bytes,
      state: logo.state,
    },
    canEditCompany: user.roles.includes("ADMIN"),
    missingCompany: [!company.ruc && "RUC", !company.address && "dirección", !company.phone && !company.email && "teléfono o correo"].filter(
      (x): x is string => typeof x === "string",
    ),
    canGenerate: !blocked && integrity?.ok === true && canExport,
    generateBlockedReason:
      blocked ?? (integrity && !integrity.ok ? integrity.error : !canExport ? "Su rol no tiene permiso para emitir documentos." : null),
    contentHash: integrity?.ok ? integrity.contentHash : null,
    documents,
  };
}