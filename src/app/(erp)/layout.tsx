import { redirect } from "next/navigation";
import { LogOut } from "lucide-react";
import { signOut } from "@/auth";
import { SidebarNav, TopNav } from "@/components/layout/app-nav";
import { CompanyLogo } from "@/components/layout/company-logo";
import { COMPANY_NAME, COMPANY_TAGLINE } from "@/lib/brand";
import { ROLE_LABEL } from "@/lib/labels";
import { getCurrentUser } from "@/server/auth/rbac";
import { navKeys } from "@/server/nav";

async function logout() {
  "use server";
  await signOut({ redirectTo: "/login" });
}

function LogoutButton({ className }: { className?: string }) {
  return (
    <form action={logout} className={className}>
      <button type="submit" className="flex items-center gap-1.5 text-xs text-white/70 hover:text-white">
        <LogOut className="size-3.5" aria-hidden /> Cerrar sesión
      </button>
    </form>
  );
}

export default async function ErpLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const roles = user.roles.map((r) => ROLE_LABEL[r] ?? r).join(", ");
  const keys = navKeys(user);

  return (
    <div className="flex min-h-dvh">
      {/* Barra lateral (escritorio) */}
      <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col gap-4 bg-brand-navy p-3 text-white md:flex">
        <div className="rounded-lg bg-white px-3 py-2 shadow-sm">
          <CompanyLogo priority />
        </div>
        <nav aria-label="Módulos" className="flex-1 overflow-y-auto">
          <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-widest text-white/45">ERP</p>
          <SidebarNav keys={keys} />
        </nav>
        <div className="space-y-1 border-t border-white/15 px-2 pt-3">
          <p className="truncate text-sm font-medium">{user.name}</p>
          <p className="truncate text-xs text-white/60">{roles}</p>
          <LogoutButton />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Cabecera (móvil) */}
        <header className="space-y-2 bg-brand-navy px-4 py-2 text-white md:hidden">
          <div className="flex items-center justify-between gap-3">
            <div className="w-28 rounded-md bg-white px-2 py-1">
              <CompanyLogo priority />
            </div>
            <div className="min-w-0 text-right">
              <p className="truncate text-xs">{user.name}</p>
              <LogoutButton className="flex justify-end" />
            </div>
          </div>
          <TopNav keys={keys} />
        </header>

        <main className="min-w-0 flex-1 p-4">{children}</main>

        {/* Barra de estado */}
        <footer className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t bg-card px-4 py-2 text-xs text-muted-foreground">
          <span>
            <span className="font-semibold text-brand-navy">{COMPANY_NAME}</span> · {COMPANY_TAGLINE}
          </span>
          <span className="hidden sm:inline">ERP SAT</span>
        </footer>
      </div>
    </div>
  );
}
