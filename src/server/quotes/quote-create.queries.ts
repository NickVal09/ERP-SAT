import "server-only";
import { prisma } from "@/server/db";
import { hasPermission, type CurrentUser } from "@/server/auth/rbac";
import { todayInLima } from "@/lib/quotes/new-quote";
import { suggestNextQuoteCode } from "./quote-create.service";

/** Unidades que se ofrecen primero en los ítems (las más usadas en cotizaciones rápidas). */
const PREFERRED_UNITS = ["und", "glb", "m", "kg", "m2", "m3", "pto", "hh", "dia", "mes"];

export type NewQuoteFormData = Awaited<ReturnType<typeof loadNewQuoteForm>>;

/** Datos del formulario «Nueva cotización»: catálogos y valores por defecto. */
export async function loadNewQuoteForm(user: CurrentUser) {
  const today = todayInLima();
  const [code, clients, units, users] = await Promise.all([
    suggestNextQuoteCode(prisma, Number(today.slice(0, 4))),
    prisma.client.findMany({
      where: { isActive: true },
      orderBy: { businessName: "asc" },
      select: { id: true, ruc: true, businessName: true, tradeName: true, contacts: { orderBy: { name: "asc" }, select: { id: true, name: true, position: true } } },
    }),
    prisma.unitOfMeasure.findMany({ where: { code: { not: "%MO" } }, select: { code: true, name: true } }),
    prisma.user.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, jobTitle: true } }),
  ]);
  const rank = (c: string) => {
    const i = PREFERRED_UNITS.indexOf(c);
    return i === -1 ? PREFERRED_UNITS.length : i;
  };
  return {
    suggestedCode: code,
    today,
    clients,
    units: units.sort((a, b) => rank(a.code) - rank(b.code) || a.code.localeCompare(b.code)),
    users,
    currentUserId: user.id,
    canCreateClient: hasPermission(user, "quote", "CREATE"),
  };
}
