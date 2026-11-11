import "server-only";
import type { Prisma } from "@prisma/client";

/**
 * Correlativo atómico por prefijo y año: SP-26-0001, FCC-26-0001…
 * El UPDATE del upsert bloquea la fila de DocumentSequence hasta el fin de la
 * transacción, así dos documentos nunca reciben el mismo número.
 */
export async function nextNumber(tx: Prisma.TransactionClient, prefix: string, date = new Date()) {
  const year = date.getUTCFullYear();
  const seq = await tx.documentSequence.upsert({
    where: { prefix_year: { prefix, year } },
    create: { prefix, year, lastNumber: 1 },
    update: { lastNumber: { increment: 1 } },
  });
  return `${prefix}-${String(year).slice(-2)}-${String(seq.lastNumber).padStart(4, "0")}`;
}
