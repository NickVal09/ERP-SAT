import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CurrentUser } from "@/server/auth/rbac";
import { checkRuc } from "@/lib/masters/ruc";
import type { ClientInput, ContactInput, SupplierInput } from "@/lib/validation/parties";
import type { MasterResult } from "./resources.service";
import { clientIssuedQuotes, describeSupplierUsage, supplierUsage } from "./parties.data";

/**
 * Clientes (con sus contactos) y proveedores. El dígito verificador del RUC se
 * valida solo si el RUC es nuevo o cambia, para que un dato antiguo mal digitado
 * no impida corregir lo demás. Las cotizaciones no copian los datos del cliente:
 * el FCC los lee al generarse, y los FCC ya emitidos conservan su PDF.
 */
type Tx = Prisma.TransactionClient;

const audit = (tx: Tx, user: CurrentUser, action: "CREATE" | "UPDATE" | "DELETE", entity: string, entityId: string, before?: object, after?: object) =>
  tx.auditLog.create({
    data: {
      userId: user.id,
      action,
      entity,
      entityId,
      before: before as Prisma.InputJsonValue | undefined,
      after: after as Prisma.InputJsonValue | undefined,
    },
  });

const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const listQuotes = (qs: { code: string; revision: string }[]) => {
  const names = qs.map((q) => `${q.code} Rev ${q.revision}`);
  return names.length <= 3 ? names.join(", ") : `${names.slice(0, 3).join(", ")} y ${names.length - 3} más`;
};

const STALE = (what: string) => `Otro usuario modificó este ${what} mientras lo editaba. Recargue la página para ver sus cambios.`;

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

// --- Clientes ------------------------------------------------------------------------------

export async function saveClient(user: CurrentUser, input: ClientInput): Promise<MasterResult> {
  try {
    return await prisma.$transaction(async (tx) => {
      const before = input.id ? await tx.client.findUnique({ where: { id: input.id } }) : null;
      if (input.id && !before) return { ok: false as const, error: "El cliente ya no existe." };
      if (before && input.expectedUpdatedAt && before.updatedAt.toISOString() !== input.expectedUpdatedAt) {
        return { ok: false as const, error: STALE("cliente") };
      }

      const rucChanged = !before || before.ruc !== input.ruc;
      if (rucChanged) {
        const check = checkRuc(input.ruc);
        if (!check.ok) return { ok: false as const, error: check.error };
        const other = await tx.client.findUnique({ where: { ruc: input.ruc }, select: { businessName: true } });
        if (other) return { ok: false as const, error: `El RUC ${input.ruc} ya está registrado a nombre de «${other.businessName}».` };
      }
      if (before && rucChanged) {
        const issued = await clientIssuedQuotes(tx, before.id);
        if (issued.length) {
          return {
            ok: false as const,
            error: `El RUC no se puede cambiar: el cliente tiene cotizaciones emitidas (${[...new Set(issued.map((q) => q.code))].join(", ")}). Si es otra empresa, regístrela como cliente nuevo.`,
          };
        }
      }

      const data = { ruc: input.ruc, businessName: input.businessName, tradeName: input.tradeName, address: input.address, sector: input.sector };
      if (!before) {
        const created = await tx.client.create({ data });
        await audit(tx, user, "CREATE", "Client", created.id, undefined, data);
        return { ok: true as const, id: created.id, message: `Cliente «${created.businessName}» creado. Agregue sus contactos.` };
      }

      const prev = { ruc: before.ruc, businessName: before.businessName, tradeName: before.tradeName, address: before.address, sector: before.sector };
      const changedKeys = (Object.keys(data) as (keyof typeof data)[]).filter((k) => prev[k] !== data[k]);
      if (!changedKeys.length) return { ok: true as const, id: before.id, changed: 0, message: "Sin cambios." };
      await tx.client.update({ where: { id: before.id }, data });
      await audit(tx, user, "UPDATE", "Client", before.id, prev, data);

      // Los datos que imprime el FCC: avisar que los ya emitidos no cambian
      const printed = changedKeys.some((k) => k === "businessName" || k === "address");
      const issuedDocs = printed ? await tx.generatedDocument.count({ where: { quote: { clientId: before.id } } }) : 0;
      return {
        ok: true as const,
        id: before.id,
        changed: changedKeys.length,
        message: `Cliente «${input.businessName}» guardado.${issuedDocs ? " Los FCC ya emitidos conservan los datos anteriores; los nuevos usarán estos." : ""}`,
      };
    });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, error: `El RUC ${input.ruc} ya está registrado.` };
    throw e;
  }
}

/** Un cliente inactivo no se ofrece al crear cotizaciones; las existentes no cambian. */
export async function setClientActive(user: CurrentUser, clientId: string, active: boolean): Promise<MasterResult> {
  return prisma.$transaction(async (tx) => {
    const c = await tx.client.findUnique({ where: { id: clientId }, select: { businessName: true, isActive: true } });
    if (!c) return { ok: false as const, error: "El cliente ya no existe." };
    if (c.isActive === active) return { ok: true as const, changed: 0, message: `«${c.businessName}» ya estaba ${active ? "activo" : "inactivo"}.` };
    await tx.client.update({ where: { id: clientId }, data: { isActive: active } });
    await audit(tx, user, "UPDATE", "Client", clientId, { isActive: c.isActive }, { isActive: active });
    return {
      ok: true as const,
      changed: 1,
      message: active
        ? `«${c.businessName}» activado: vuelve a ofrecerse al crear cotizaciones.`
        : `«${c.businessName}» desactivado: ya no se ofrece al crear cotizaciones; las existentes no cambian.`,
    };
  });
}

export async function deleteClient(user: CurrentUser, clientId: string): Promise<MasterResult> {
  return prisma.$transaction(async (tx) => {
    const c = await tx.client.findUnique({ where: { id: clientId }, include: { _count: { select: { quotes: true, contacts: true } } } });
    if (!c) return { ok: false as const, error: "El cliente ya no existe." };
    if (c._count.quotes > 0) {
      // Una cotización = un código (sus revisiones no cuentan aparte)
      const n = (await tx.projectQuote.groupBy({ by: ["code"], where: { clientId: c.id } })).length;
      return { ok: false as const, error: `No se puede eliminar: tiene ${n === 1 ? "1 cotización" : `${n} cotizaciones`}. Desactívelo en su lugar.` };
    }
    await tx.client.delete({ where: { id: c.id } }); // los contactos se eliminan en cascada
    await audit(tx, user, "DELETE", "Client", c.id, { ruc: c.ruc, businessName: c.businessName, contacts: c._count.contacts });
    return { ok: true as const, message: `Cliente «${c.businessName}» eliminado.` };
  });
}

// --- Contactos del cliente -------------------------------------------------------------------

export async function saveContact(user: CurrentUser, input: ContactInput): Promise<MasterResult> {
  return prisma.$transaction(async (tx) => {
    const client = await tx.client.findUnique({ where: { id: input.clientId }, include: { contacts: { select: { id: true, name: true } } } });
    if (!client) return { ok: false as const, error: "El cliente ya no existe." };
    const before = input.id ? await tx.clientContact.findUnique({ where: { id: input.id } }) : null;
    if (input.id && (!before || before.clientId !== client.id)) return { ok: false as const, error: "El contacto ya no existe." };
    const clash = client.contacts.find((c) => c.id !== before?.id && fold(c.name) === fold(input.name));
    if (clash) return { ok: false as const, error: `«${clash.name}» ya es contacto de este cliente.` };

    const data = { name: input.name, position: input.position, email: input.email, phone: input.phone };
    if (!before) {
      const created = await tx.clientContact.create({ data: { ...data, clientId: client.id } });
      await audit(tx, user, "CREATE", "ClientContact", created.id, undefined, { client: client.businessName, ...data });
      return { ok: true as const, id: created.id, message: `Contacto «${created.name}» agregado.` };
    }
    const prev = { name: before.name, position: before.position, email: before.email, phone: before.phone };
    if ((Object.keys(data) as (keyof typeof data)[]).every((k) => prev[k] === data[k])) return { ok: true as const, id: before.id, changed: 0, message: "Sin cambios." };
    await tx.clientContact.update({ where: { id: before.id }, data });
    await audit(tx, user, "UPDATE", "ClientContact", before.id, prev, { client: client.businessName, ...data });
    return { ok: true as const, id: before.id, changed: 1, message: `Contacto «${input.name}» guardado.` };
  });
}

/** Solo si ninguna cotización lo cita (las bloqueadas no admiten quitarle el contacto). */
export async function deleteContact(user: CurrentUser, contactId: string): Promise<MasterResult> {
  return prisma.$transaction(async (tx) => {
    const c = await tx.clientContact.findUnique({ where: { id: contactId }, include: { client: { select: { businessName: true } } } });
    if (!c) return { ok: false as const, error: "El contacto ya no existe." };
    const quotes = await tx.projectQuote.findMany({
      where: { contactId: c.id },
      orderBy: [{ code: "asc" }, { revisionNumber: "asc" }],
      select: { code: true, revision: true },
    });
    if (quotes.length) {
      return {
        ok: false as const,
        error: `No se puede eliminar: ${quotes.length === 1 ? "lo cita la cotización" : "lo citan las cotizaciones"} ${listQuotes(quotes)}. Puede actualizar sus datos.`,
      };
    }
    await tx.clientContact.delete({ where: { id: c.id } });
    await audit(tx, user, "DELETE", "ClientContact", c.id, { client: c.client.businessName, name: c.name, position: c.position, email: c.email, phone: c.phone });
    return { ok: true as const, message: `Contacto «${c.name}» eliminado.` };
  });
}

// --- Proveedores -----------------------------------------------------------------------------

const ratingDec = (n: number | null) => (n == null ? null : new Prisma.Decimal(String(n)));

export async function saveSupplier(user: CurrentUser, input: SupplierInput): Promise<MasterResult> {
  try {
    return await prisma.$transaction(async (tx) => {
      const before = input.id ? await tx.supplier.findUnique({ where: { id: input.id } }) : null;
      if (input.id && !before) return { ok: false as const, error: "El proveedor ya no existe." };
      if (before && input.expectedUpdatedAt && before.updatedAt.toISOString() !== input.expectedUpdatedAt) {
        return { ok: false as const, error: STALE("proveedor") };
      }

      const rucChanged = !before || before.ruc !== input.ruc;
      if (rucChanged) {
        const check = checkRuc(input.ruc);
        if (!check.ok) return { ok: false as const, error: check.error };
        const other = await tx.supplier.findUnique({ where: { ruc: input.ruc }, select: { businessName: true } });
        if (other) return { ok: false as const, error: `El RUC ${input.ruc} ya está registrado a nombre de «${other.businessName}».` };
      }
      if (before && rucChanged) {
        const [quotes, orders] = await Promise.all([
          tx.supplierQuote.count({ where: { supplierId: before.id } }),
          tx.purchaseOrder.count({ where: { supplierId: before.id } }),
        ]);
        if (quotes + orders > 0) {
          return {
            ok: false as const,
            error: "El RUC no se puede cambiar: el proveedor ya tiene cotizaciones de compra u órdenes de compra. Si es otra empresa, regístrela como proveedor nuevo.",
          };
        }
      }

      const data = {
        ruc: input.ruc,
        businessName: input.businessName,
        tradeName: input.tradeName,
        address: input.address,
        contactName: input.contactName,
        email: input.email,
        phone: input.phone,
        paymentTerms: input.paymentTerms,
        rating: ratingDec(input.rating),
      };
      const plain = { ...data, rating: input.rating };
      if (!before) {
        const created = await tx.supplier.create({ data });
        await audit(tx, user, "CREATE", "Supplier", created.id, undefined, plain);
        return { ok: true as const, id: created.id, message: `Proveedor «${created.businessName}» creado.` };
      }

      const prev = {
        ruc: before.ruc,
        businessName: before.businessName,
        tradeName: before.tradeName,
        address: before.address,
        contactName: before.contactName,
        email: before.email,
        phone: before.phone,
        paymentTerms: before.paymentTerms,
        rating: before.rating?.toNumber() ?? null,
      };
      if ((Object.keys(plain) as (keyof typeof plain)[]).every((k) => prev[k] === plain[k])) {
        return { ok: true as const, id: before.id, changed: 0, message: "Sin cambios." };
      }
      await tx.supplier.update({ where: { id: before.id }, data });
      await audit(tx, user, "UPDATE", "Supplier", before.id, prev, plain);
      return { ok: true as const, id: before.id, changed: 1, message: `Proveedor «${input.businessName}» guardado.` };
    });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, error: `El RUC ${input.ruc} ya está registrado.` };
    throw e;
  }
}

/** Un proveedor inactivo no se ofrece como proveedor sugerido ni en compras; lo registrado no cambia. */
export async function setSupplierActive(user: CurrentUser, supplierId: string, active: boolean): Promise<MasterResult> {
  return prisma.$transaction(async (tx) => {
    const s = await tx.supplier.findUnique({ where: { id: supplierId }, select: { businessName: true, isActive: true } });
    if (!s) return { ok: false as const, error: "El proveedor ya no existe." };
    if (s.isActive === active) return { ok: true as const, changed: 0, message: `«${s.businessName}» ya estaba ${active ? "activo" : "inactivo"}.` };
    await tx.supplier.update({ where: { id: supplierId }, data: { isActive: active } });
    await audit(tx, user, "UPDATE", "Supplier", supplierId, { isActive: s.isActive }, { isActive: active });
    return {
      ok: true as const,
      changed: 1,
      message: active
        ? `«${s.businessName}» activado: vuelve a ofrecerse en recursos y compras.`
        : `«${s.businessName}» desactivado: ya no se ofrece en recursos ni compras; lo registrado no cambia.`,
    };
  });
}

/** Solo si no aparece en recursos, historial de precios ni compras (se perdería la trazabilidad). */
export async function deleteSupplier(user: CurrentUser, supplierId: string): Promise<MasterResult> {
  return prisma.$transaction(async (tx) => {
    const s = await tx.supplier.findUnique({ where: { id: supplierId } });
    if (!s) return { ok: false as const, error: "El proveedor ya no existe." };
    const usage = await supplierUsage(tx, s.id);
    if (usage.inUse) return { ok: false as const, error: `No se puede eliminar: ${describeSupplierUsage(usage)}. Desactívelo en su lugar.` };
    await tx.supplier.delete({ where: { id: s.id } });
    await audit(tx, user, "DELETE", "Supplier", s.id, { ruc: s.ruc, businessName: s.businessName });
    return { ok: true as const, message: `Proveedor «${s.businessName}» eliminado.` };
  });
}
