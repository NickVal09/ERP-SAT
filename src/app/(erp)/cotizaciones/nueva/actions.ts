"use server";

import { revalidatePath } from "next/cache";
import { ForbiddenError, hasPermission, requirePermission } from "@/server/auth/rbac";
import { createQuote, type CreateQuoteResult } from "@/server/quotes/quote-create.service";
import type { NewQuoteInput } from "@/lib/validation/new-quote";

/** Crea la cotización (Rev A, borrador) con sus ítems; el servidor valida y recalcula todo. */
export async function createQuoteAction(input: NewQuoteInput): Promise<CreateQuoteResult> {
  try {
    const user = await requirePermission("quote", "CREATE");
    const res = await createQuote(user, input, { canCreateClient: hasPermission(user, "quote", "CREATE") });
    if (res.ok) {
      revalidatePath("/cotizaciones");
      if (input.client.mode === "new") revalidatePath("/maestros/clientes");
    }
    return res;
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, error: e.message };
    throw e;
  }
}
