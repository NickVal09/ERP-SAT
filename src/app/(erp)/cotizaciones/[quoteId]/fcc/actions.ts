"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { commercialTermsSchema, companyProfileSchema } from "@/lib/validation/documents";
import { ForbiddenError, requirePermission, requireRole } from "@/server/auth/rbac";
import { saveCompanyProfile } from "@/server/documents/company.service";
import { generateOfficialFcc } from "@/server/documents/fcc.service";
import { MAX_LOGO_BYTES, removeCompanyLogo, saveCompanyLogo } from "@/server/documents/logo.service";
import { updateCommercialTerms } from "@/server/quotes/terms.service";

export type FccActionResult = { ok: true; message: string; documentId?: string } | { ok: false; error: string };

const quoteId = z.string().min(1);
const page = (id: string) => `/cotizaciones/${id}/fcc`;

function forbidden(e: unknown): FccActionResult {
  if (e instanceof ForbiddenError) return { ok: false, error: e.message };
  throw e;
}

export async function saveTermsAction(input: { quoteId: string; terms: unknown }): Promise<FccActionResult> {
  try {
    const user = await requirePermission("quote", "UPDATE");
    const id = quoteId.parse(input.quoteId);
    const parsed = commercialTermsSchema.safeParse(input.terms);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." };
    const res = await updateCommercialTerms(id, user, parsed.data);
    if (!res.ok) return res;
    revalidatePath(page(id));
    return { ok: true, message: res.changed ? "Textos comerciales guardados." : "Sin cambios que guardar." };
  } catch (e) {
    return forbidden(e);
  }
}

export async function generateFccAction(input: { quoteId: string; breakdown: boolean }): Promise<FccActionResult> {
  try {
    const user = await requirePermission("quote", "EXPORT");
    const id = quoteId.parse(input.quoteId);
    const res = await generateOfficialFcc(id, user, { breakdown: input.breakdown === true });
    if (!res.ok) return res;
    revalidatePath(page(id));
    return { ok: true, message: `${res.number} emitido y registrado.`, documentId: res.id };
  } catch (e) {
    return forbidden(e);
  }
}

/** Carga o reemplaza el logo (FormData: quoteId, logo). */
export async function saveLogoAction(form: FormData): Promise<FccActionResult> {
  try {
    const user = await requireRole("ADMIN");
    const id = quoteId.parse(form.get("quoteId"));
    const file = form.get("logo");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Seleccione una imagen PNG o JPG." };
    if (file.size > MAX_LOGO_BYTES) return { ok: false, error: `La imagen pesa ${(file.size / 1024 / 1024).toFixed(1)} MB; el máximo es 1 MB.` };
    const res = await saveCompanyLogo(user, { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) });
    if (res.ok) revalidatePath(page(id));
    return res;
  } catch (e) {
    return forbidden(e);
  }
}

export async function removeLogoAction(input: { quoteId: string }): Promise<FccActionResult> {
  try {
    const user = await requireRole("ADMIN");
    const id = quoteId.parse(input.quoteId);
    const res = await removeCompanyLogo(user);
    if (res.ok) revalidatePath(page(id));
    return res;
  } catch (e) {
    return forbidden(e);
  }
}

export async function saveCompanyAction(input: { quoteId: string; profile: unknown }): Promise<FccActionResult> {
  try {
    const user = await requireRole("ADMIN");
    const id = quoteId.parse(input.quoteId);
    const parsed = companyProfileSchema.safeParse(input.profile);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." };
    await saveCompanyProfile(user, parsed.data);
    revalidatePath(page(id));
    return { ok: true, message: "Datos de la empresa guardados; se aplican a los próximos FCC." };
  } catch (e) {
    return forbidden(e);
  }
}
