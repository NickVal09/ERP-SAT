"use server";

import { revalidatePath } from "next/cache";
import { ForbiddenError, requirePermission } from "@/server/auth/rbac";
import { createRevision, currentPrices, saveBudget } from "@/server/quotes/budget.service";
import type { SaveBudgetInput, SaveBudgetResult } from "@/lib/validation/budget";

export async function saveBudgetAction(input: SaveBudgetInput): Promise<SaveBudgetResult> {
  try {
    const user = await requirePermission("apu", "UPDATE");
    const res = await saveBudget(input, user);
    if (res.ok) revalidatePath(`/cotizaciones/${input.quoteId}`);
    return res;
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, error: e.message };
    throw e;
  }
}

export async function createRevisionAction(quoteId: string) {
  try {
    const user = await requirePermission("quote", "CREATE");
    const res = await createRevision(quoteId, user);
    if (res.ok) revalidatePath("/cotizaciones");
    return res;
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false as const, error: e.message };
    throw e;
  }
}

export async function currentPricesAction(resourceIds: string[]) {
  await requirePermission("resource", "VIEW");
  return currentPrices(resourceIds);
}
