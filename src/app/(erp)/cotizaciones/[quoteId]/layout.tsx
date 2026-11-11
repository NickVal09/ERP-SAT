import { DeleteProjectButton } from "@/components/quotes/delete-project-button";
import { getCurrentUser } from "@/server/auth/rbac";
import { prisma } from "@/server/db";

/**
 * Detalle de una revisión de cotización (presupuesto, aprobaciones, FCC, insumos, requerimiento, TDR…).
 * Para el Administrador agrega «Eliminar proyecto» (todas las revisiones del código, en cualquier estado).
 */
export default async function QuoteDetailLayout({ children, params }: { children: React.ReactNode; params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const user = await getCurrentUser();
  const quote = user?.roles.includes("ADMIN") ? await prisma.projectQuote.findUnique({ where: { id: quoteId }, select: { code: true } }) : null;
  if (!quote) return children;
  return (
    <>
      <div className="mx-auto -mb-3 flex max-w-7xl justify-end">
        <DeleteProjectButton quoteId={quoteId} code={quote.code} afterDelete="detail" />
      </div>
      {children}
    </>
  );
}
