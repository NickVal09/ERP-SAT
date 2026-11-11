"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { describeIssue, marginTiersInputSchema, materialMarginInputSchema, remypeParamsInputSchema, resourceInputSchema } from "@/lib/validation/resources";
import { ForbiddenError, requirePermission, type CurrentUser, type PermissionAction } from "@/server/auth/rbac";
import { clientInputSchema, contactInputSchema, supplierInputSchema } from "@/lib/validation/parties";
import {
  deleteClient,
  deleteContact,
  deleteSupplier,
  saveClient,
  saveContact,
  saveSupplier,
  setClientActive,
  setSupplierActive,
} from "@/server/masters/parties.service";
import { calendarInputSchema, holidayInputSchema, nationalHolidaysInputSchema } from "@/lib/validation/calendar";
import { deleteCalendar, deleteHoliday, loadNationalHolidays, saveCalendar, saveHoliday } from "@/server/masters/calendar.service";
import { saveMarginTiers, saveMaterialMargin, saveRemypeParams } from "@/server/masters/margins.service";
import { saveResource, setResourceActive, type MasterResult } from "@/server/masters/resources.service";

function forbidden(e: unknown): MasterResult {
  if (e instanceof ForbiddenError) return { ok: false, error: e.message };
  throw e;
}

function firstIssue(error: z.ZodError) {
  const issue = error.issues[0];
  return issue ? describeIssue(issue) : "Datos inválidos.";
}

export async function saveResourceAction(raw: unknown): Promise<MasterResult> {
  try {
    const parsed = resourceInputSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
    const user = await requirePermission("resource", parsed.data.id ? "UPDATE" : "CREATE");
    const res = await saveResource(user, parsed.data);
    if (res.ok) {
      revalidatePath("/maestros/recursos");
      if (res.id) revalidatePath(`/maestros/recursos/${res.id}`);
    }
    return res;
  } catch (e) {
    return forbidden(e);
  }
}

export async function setResourceActiveAction(input: { id: string; active: boolean }): Promise<MasterResult> {
  try {
    const user = await requirePermission("resource", "UPDATE");
    const id = z.string().min(1).parse(input.id);
    const res = await setResourceActive(user, id, input.active === true);
    if (res.ok) {
      revalidatePath("/maestros/recursos");
      revalidatePath(`/maestros/recursos/${id}`);
    }
    return res;
  } catch (e) {
    return forbidden(e);
  }
}

// --- Calendario laboral (configuración: cambia los días hábiles de los borradores) -----

async function calendarAction(run: (user: Awaited<ReturnType<typeof requirePermission>>) => Promise<MasterResult>): Promise<MasterResult> {
  try {
    const user = await requirePermission("settings", "UPDATE");
    const res = await run(user);
    if (res.ok) revalidatePath("/maestros/calendario");
    return res;
  } catch (e) {
    return forbidden(e);
  }
}

export async function saveCalendarAction(raw: unknown): Promise<MasterResult> {
  return calendarAction(async (user) => {
    const parsed = calendarInputSchema.safeParse(raw);
    return parsed.success ? saveCalendar(user, parsed.data) : { ok: false, error: firstIssue(parsed.error) };
  });
}

export async function deleteCalendarAction(id: string): Promise<MasterResult> {
  return calendarAction((user) => deleteCalendar(user, z.string().min(1).parse(id)));
}

export async function saveHolidayAction(raw: unknown): Promise<MasterResult> {
  return calendarAction(async (user) => {
    const parsed = holidayInputSchema.safeParse(raw);
    return parsed.success ? saveHoliday(user, parsed.data) : { ok: false, error: firstIssue(parsed.error) };
  });
}

export async function deleteHolidayAction(id: string): Promise<MasterResult> {
  return calendarAction((user) => deleteHoliday(user, z.string().min(1).parse(id)));
}

export async function loadNationalHolidaysAction(raw: unknown): Promise<MasterResult> {
  return calendarAction(async (user) => {
    const parsed = nationalHolidaysInputSchema.safeParse(raw);
    return parsed.success ? loadNationalHolidays(user, parsed.data.calendarId, parsed.data.year) : { ok: false, error: firstIssue(parsed.error) };
  });
}

/** Política de márgenes: afecta los precios de lista de toda una categoría → permiso de configuración. */
export async function saveMarginsAction(raw: unknown): Promise<MasterResult> {
  try {
    const user = await requirePermission("settings", "UPDATE");
    const parsed = marginTiersInputSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
    const res = await saveMarginTiers(user, parsed.data.category, parsed.data.tiers);
    if (res.ok) {
      revalidatePath("/maestros/margenes");
      revalidatePath("/maestros/recursos");
    }
    return res;
  } catch (e) {
    return forbidden(e);
  }
}

/** Factor único de materiales o por tramos (reprecia la lista de materiales). */
export async function saveMaterialMarginAction(raw: unknown): Promise<MasterResult> {
  try {
    const user = await requirePermission("settings", "UPDATE");
    const parsed = materialMarginInputSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
    const res = await saveMaterialMargin(user, parsed.data);
    if (res.ok) {
      revalidatePath("/maestros/margenes");
      revalidatePath("/maestros/recursos");
    }
    return res;
  } catch (e) {
    return forbidden(e);
  }
}

/** Parámetros REMYPE (recalcula la planilla MYPE). */
export async function saveRemypeParamsAction(raw: unknown): Promise<MasterResult> {
  try {
    const user = await requirePermission("settings", "UPDATE");
    const parsed = remypeParamsInputSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
    const res = await saveRemypeParams(user, parsed.data);
    if (res.ok) {
      revalidatePath("/maestros/margenes");
      revalidatePath("/maestros/recursos");
    }
    return res;
  } catch (e) {
    return forbidden(e);
  }
}

// --- Clientes (permisos de cotización) y proveedores (permisos de compra) ---------------

type Guard = { resource: "quote" | "purchase_order"; action: PermissionAction };

async function partyAction(guard: Guard, run: (user: CurrentUser) => Promise<MasterResult>, paths: (res: MasterResult) => string[]): Promise<MasterResult> {
  try {
    const user = await requirePermission(guard.resource, guard.action);
    const res = await run(user);
    if (res.ok) for (const p of paths(res)) revalidatePath(p);
    return res;
  } catch (e) {
    return forbidden(e);
  }
}

const idSchema = z.string().min(1);
const clientPaths = (id?: string) => ["/maestros/clientes", ...(id ? [`/maestros/clientes/${id}`] : [])];
const supplierPaths = (id?: string) => ["/maestros/proveedores", "/maestros/recursos", ...(id ? [`/maestros/proveedores/${id}`] : [])];

export async function saveClientAction(raw: unknown): Promise<MasterResult> {
  const parsed = clientInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return partyAction(
    { resource: "quote", action: parsed.data.id ? "UPDATE" : "CREATE" },
    (user) => saveClient(user, parsed.data),
    (res) => clientPaths(res.ok ? res.id : undefined),
  );
}

export async function setClientActiveAction(input: { id: string; active: boolean }): Promise<MasterResult> {
  const id = idSchema.safeParse(input?.id);
  if (!id.success) return { ok: false, error: "Cliente no válido." };
  return partyAction({ resource: "quote", action: "UPDATE" }, (user) => setClientActive(user, id.data, input.active === true), () => clientPaths(id.data));
}

export async function deleteClientAction(clientId: string): Promise<MasterResult> {
  const id = idSchema.safeParse(clientId);
  if (!id.success) return { ok: false, error: "Cliente no válido." };
  return partyAction({ resource: "quote", action: "CREATE" }, (user) => deleteClient(user, id.data), () => clientPaths());
}

export async function saveContactAction(raw: unknown): Promise<MasterResult> {
  const parsed = contactInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return partyAction({ resource: "quote", action: "UPDATE" }, (user) => saveContact(user, parsed.data), () => clientPaths(parsed.data.clientId));
}

export async function deleteContactAction(input: { id: string; clientId: string }): Promise<MasterResult> {
  const id = idSchema.safeParse(input?.id);
  const clientId = idSchema.safeParse(input?.clientId);
  if (!id.success || !clientId.success) return { ok: false, error: "Contacto no válido." };
  return partyAction({ resource: "quote", action: "UPDATE" }, (user) => deleteContact(user, id.data), () => clientPaths(clientId.data));
}

export async function saveSupplierAction(raw: unknown): Promise<MasterResult> {
  const parsed = supplierInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return partyAction(
    { resource: "purchase_order", action: parsed.data.id ? "UPDATE" : "CREATE" },
    (user) => saveSupplier(user, parsed.data),
    (res) => supplierPaths(res.ok ? res.id : undefined),
  );
}

export async function setSupplierActiveAction(input: { id: string; active: boolean }): Promise<MasterResult> {
  const id = idSchema.safeParse(input?.id);
  if (!id.success) return { ok: false, error: "Proveedor no válido." };
  return partyAction(
    { resource: "purchase_order", action: "UPDATE" },
    (user) => setSupplierActive(user, id.data, input.active === true),
    () => supplierPaths(id.data),
  );
}

export async function deleteSupplierAction(supplierId: string): Promise<MasterResult> {
  const id = idSchema.safeParse(supplierId);
  if (!id.success) return { ok: false, error: "Proveedor no válido." };
  return partyAction({ resource: "purchase_order", action: "CREATE" }, (user) => deleteSupplier(user, id.data), () => supplierPaths());
}
