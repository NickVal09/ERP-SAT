import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/server/db";
import { COMPANY_LOGO } from "@/lib/brand";
import { buildQuoteDocx, quoteDocxFileName, type QuoteDocxData } from "@/lib/export/word-generator";
import { loadFccData } from "./fcc.data";
import { fccOfficialBlock, previewWatermark } from "./fcc.service";
import { openCompanyLogo } from "./logo.service";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Logo para Word: el cargado en el FCC (verificado) o, si no hay, el de `public/`. */
export async function docxLogo(): Promise<QuoteDocxData["logo"]> {
  const logo = await openCompanyLogo(prisma);
  if (logo?.bytes) {
    return { data: logo.bytes, type: logo.meta.format === "jpeg" ? "jpg" : "png", width: logo.meta.width, height: logo.meta.height };
  }
  try {
    const data = await readFile(path.join(process.cwd(), "public", COMPANY_LOGO.src.replace(/^\//, "")));
    return { data, type: "png", width: COMPANY_LOGO.width, height: COMPANY_LOGO.height };
  } catch {
    return null;
  }
}

/**
 * Cotización en Word con los mismos datos y cálculo que el FCC. No se registra
 * como documento emitido: es el formato editable para el cliente. Si la
 * revisión no está aprobada, lleva la leyenda del estado (BORRADOR…).
 */
export async function renderQuoteDocx(quoteId: string) {
  const q = await prisma.projectQuote.findUniqueOrThrow({
    where: { id: quoteId },
    select: { code: true, revision: true, status: true, isLocked: true, exchangeRate: true },
  });
  const [fcc, logo] = await Promise.all([loadFccData(prisma, quoteId), docxLogo()]);
  const fq = fcc.quote;

  const data: QuoteDocxData = {
    company: fcc.company,
    logo,
    quote: {
      code: fq.code,
      revision: fq.revision,
      title: fq.title,
      discipline: fq.discipline,
      currency: fq.currency,
      exchangeRate: q.exchangeRate?.toNumber() ?? null,
      quoteDate: iso(fq.quoteDate),
      validityDays: fq.validityDays,
      executionDays: fq.executionDays,
      workingDays: fq.workingDays,
      startDate: fq.startDate ? iso(fq.startDate) : null,
      endDate: fq.endDate ? iso(fq.endDate) : null,
      location: fq.location,
      client: fq.client,
      contact: fq.contact,
      owner: fq.owner,
      terms: fq.terms,
    },
    rows: fcc.rows.map((r) => ({
      code: r.code,
      description: r.description,
      itemType: r.itemType,
      level: r.level,
      unit: r.unit,
      quantity: r.quantity,
      unitPrice: r.unitPrice,
      total: r.total,
    })),
    summary: fcc.summary,
    applyIgv: fcc.applyIgv,
    draftLabel: fccOfficialBlock(q) ? previewWatermark(q) : null,
  };

  return { bytes: await buildQuoteDocx(data), fileName: quoteDocxFileName(q.code, q.revision) };
}
