import "server-only";
import { createHash } from "node:crypto";
import type { Prisma, PrismaClient, SignatureRole } from "@prisma/client";
import { BusinessError } from "@/server/quotes/budget.service";

type Db = Prisma.TransactionClient | PrismaClient;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_BYTES = 200_000;

/** Decodifica la firma (data URL PNG del lienzo) y valida que sea un PNG con trazo. */
export function parseSignature(dataUrl: string): Buffer {
  const b64 = dataUrl.replace(/^data:image\/png;base64,/, "");
  const png = Buffer.from(b64, "base64");
  if (png.length < 300 || !png.subarray(0, 8).equals(PNG_MAGIC)) throw new BusinessError("La firma no es válida: vuelva a firmar.");
  if (png.length > MAX_BYTES) throw new BusinessError("La firma es demasiado grande.");
  return png;
}

export async function saveSignature(
  db: Db,
  s: { entity: string; entityId: string; role: SignatureRole; signerName: string; userId?: string | null; employeeId?: string | null; png: Buffer },
) {
  const existing = await db.safetySignature.findFirst({ where: { entity: s.entity, entityId: s.entityId, role: s.role, signerName: s.signerName }, select: { id: true } });
  if (existing) throw new BusinessError(`${s.signerName} ya firmó este registro.`);
  return db.safetySignature.create({
    data: {
      entity: s.entity,
      entityId: s.entityId,
      role: s.role,
      signerName: s.signerName,
      userId: s.userId ?? null,
      employeeId: s.employeeId ?? null,
      image: new Uint8Array(s.png),
      sha256: createHash("sha256").update(s.png).digest("hex"),
    },
    select: { id: true, signedAt: true },
  });
}

export interface SignatureView {
  id: string;
  entityId: string;
  role: SignatureRole;
  signerName: string;
  employeeId: string | null;
  signedAt: string;
  /** data URL para mostrar el trazo (PNG pequeño) */
  src: string;
}

/** Firmas de varios registros de una entidad, listas para mostrar. */
export async function signaturesFor(db: Db, entity: string, entityIds: string[]): Promise<Map<string, SignatureView[]>> {
  const out = new Map<string, SignatureView[]>();
  if (entityIds.length === 0) return out;
  const rows = await db.safetySignature.findMany({ where: { entity, entityId: { in: entityIds } }, orderBy: { signedAt: "asc" } });
  for (const r of rows) {
    const list = out.get(r.entityId) ?? [];
    list.push({
      id: r.id,
      entityId: r.entityId,
      role: r.role,
      signerName: r.signerName,
      employeeId: r.employeeId,
      signedAt: r.signedAt.toISOString(),
      src: `data:image/png;base64,${Buffer.from(r.image).toString("base64")}`,
    });
    out.set(r.entityId, list);
  }
  return out;
}
