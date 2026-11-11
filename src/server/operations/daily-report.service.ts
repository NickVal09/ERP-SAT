import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { COMPANY_LOGO } from "@/lib/brand";
import { buildDailyReportDocx, dailyReportFileName, type DailyReportPhoto } from "@/lib/export/daily-report-docx";
import type { CurrentUser } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { renderDailyReportPdf } from "@/server/documents/daily-report-pdf";
import { loadCompanyProfile } from "@/server/documents/fcc.data";
import { loadLogoForPdf } from "@/server/documents/logo.service";
import { ImageError, toPdfImage, type PdfImage } from "@/server/documents/pdf/image";
import { docxLogo } from "@/server/documents/word.service";
import { loadDailyLogDetail } from "./daily-log.queries";
import { photoForDocument, readEvidence } from "./evidence";
import type { Can } from "./operations.queries";

/** Logo para el PDF: el cargado en Configuración o, si no hay, el de `public/`. */
async function pdfLogo(): Promise<PdfImage | null> {
  const uploaded = await loadLogoForPdf(prisma);
  if (uploaded) return uploaded;
  try {
    const bytes = await readFile(path.join(process.cwd(), "public", COMPANY_LOGO.src.replace(/^\//, "")));
    return toPdfImage(bytes, { maxWidth: 720, maxHeight: 240 });
  } catch {
    return null;
  }
}

/**
 * Informe diario de campo (Word o PDF) con el formato SAT-CPP-IF de SAT INDUSTRIALES S.A.C.
 * Las fotos WebP se convierten a JPEG para el documento (Word y PDF no aceptan WebP).
 * null = el parte no existe o no está al alcance del usuario.
 */
export async function renderDailyReport(dailyLogId: string, user: CurrentUser, can: Can, format: "docx" | "pdf") {
  const detail = await loadDailyLogDetail(dailyLogId, user, can);
  if (!detail) return null;
  const { can: _can, ...log } = detail;
  const [company, files] = await Promise.all([
    loadCompanyProfile(prisma),
    Promise.all(log.photos.map(async (p) => {
      const raw = await readEvidence(p.fileKey);
      return raw ? photoForDocument(raw) : null;
    })),
  ]);
  const fileName = dailyReportFileName(log, format);

  if (format === "docx") {
    const photos: DailyReportPhoto[] = [];
    let missing = 0;
    log.photos.forEach((p, i) => {
      const file = files[i];
      if (!file) return void missing++;
      photos.push({ caption: p.caption, data: file.bytes, type: file.kind === "jpeg" ? "jpg" : "png", width: p.width, height: p.height, takenAt: p.takenAt });
    });
    const bytes = await buildDailyReportDocx({ company, logo: await docxLogo(), log, photos, missingPhotos: missing });
    return { bytes, fileName };
  }

  const photos: { caption: string; image: PdfImage; takenAt: string }[] = [];
  let missing = 0;
  log.photos.forEach((p, i) => {
    const file = files[i];
    if (!file) return void missing++;
    try {
      photos.push({ caption: p.caption, image: toPdfImage(file.bytes, { maxWidth: 1600, maxHeight: 1600 }), takenAt: p.takenAt });
    } catch (e) {
      if (!(e instanceof ImageError)) throw e;
      missing++;
    }
  });
  const bytes = renderDailyReportPdf({ company, logo: await pdfLogo(), log, photos, missingPhotos: missing });
  return { bytes, fileName };
}
