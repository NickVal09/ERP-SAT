/**
 * Auth.js v5 — Credentials + sesiones JWT con roles y permisos embebidos.
 * Las contraseñas se almacenan como "scrypt$<salt>$<hash>" (node:crypto, sin
 * dependencias nativas). Para SSO corporativo agregar el proveedor
 * correspondiente (Microsoft Entra ID / Google Workspace) en `providers`.
 */
import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { scryptSync, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/server/db";

declare module "next-auth" {
  interface Session {
    user: { id: string; roles: string[]; permissions: string[] } & DefaultSession["user"];
  }
}

function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = scryptSync(password, salt, expected.length);
  return timingSafeEqual(expected, actual);
}

const credentialsSchema = z.object({ email: z.string().email(), password: z.string().min(8) });

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 }, // una jornada
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const user = await prisma.user.findUnique({ where: { email: parsed.data.email.toLowerCase() } });
        if (!user?.isActive || !user.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) return null;
        await prisma.auditLog.create({ data: { userId: user.id, action: "LOGIN", entity: "User", entityId: user.id } });
        return { id: user.id, name: user.name, email: user.email };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user?.id) {
        const roles = await prisma.userRole.findMany({
          where: { userId: user.id },
          include: { role: { include: { permissions: { include: { permission: true } } } } },
        });
        token.uid = user.id;
        token.roles = roles.map((r) => r.role.code);
        token.permissions = [
          ...new Set(roles.flatMap((r) => r.role.permissions.map((p) => `${p.permission.resource}:${p.permission.action}`))),
        ];
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.uid as string;
      session.user.roles = (token.roles as string[]) ?? [];
      session.user.permissions = (token.permissions as string[]) ?? [];
      return session;
    },
  },
});
