import "server-only";
import { randomBytes, scryptSync } from "node:crypto";

/** Mismo formato que verifica src/auth.ts: scrypt$<salt>$<hash>. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString("hex")}`;
}

export { passwordProblem } from "@/lib/validation/users";
