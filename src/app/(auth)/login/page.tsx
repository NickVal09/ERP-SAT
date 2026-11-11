import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { signIn } from "@/auth";
import { CompanyLogo } from "@/components/layout/company-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { COMPANY_NAME, COMPANY_TAGLINE } from "@/lib/brand";

export const metadata = { title: "Iniciar sesión" };

/** Solo rutas internas como destino (evita redirecciones abiertas). */
function safeCallback(value: unknown): string {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : "/cotizaciones";
}

async function login(formData: FormData) {
  "use server";
  const callbackUrl = safeCallback(formData.get("callbackUrl"));
  try {
    await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirectTo: callbackUrl,
    });
  } catch (e) {
    if (e instanceof AuthError) redirect(`/login?error=1&callbackUrl=${encodeURIComponent(callbackUrl)}`);
    throw e; // NEXT_REDIRECT de un inicio de sesión exitoso
  }
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; callbackUrl?: string }> }) {
  const { error, callbackUrl } = await searchParams;
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-brand-navy p-4">
      <form action={login} className="w-full max-w-sm space-y-4 rounded-lg border-t-4 border-brand-cyan bg-card p-6 shadow-lg">
        <div className="space-y-3">
          <CompanyLogo priority className="mx-auto max-w-[200px]" />
          <div className="border-t pt-3">
            <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">ERP SAT</p>
            <h1 className="text-xl font-semibold text-brand-navy">Iniciar sesión</h1>
          </div>
        </div>
        {error && (
          <p role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            Correo o contraseña incorrectos.
          </p>
        )}
        <input type="hidden" name="callbackUrl" value={safeCallback(callbackUrl)} />
        <label className="block space-y-1 text-sm">
          <span>Correo</span>
          <Input name="email" type="email" autoComplete="username" required />
        </label>
        <label className="block space-y-1 text-sm">
          <span>Contraseña</span>
          <Input name="password" type="password" autoComplete="current-password" required minLength={8} />
        </label>
        <Button type="submit" variant="brand" className="w-full">
          Ingresar
        </Button>
      </form>
      <p className="text-center text-xs text-white/60">
        <span className="font-semibold text-white/85">{COMPANY_NAME}</span> · {COMPANY_TAGLINE}
      </p>
    </main>
  );
}
