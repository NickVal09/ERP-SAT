import { notFound } from "next/navigation";
import { BookOpenText, Download, FileCog, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getCurrentUser, hasPermission } from "@/server/auth/rbac";
import { MANUAL_VERSION } from "@/server/documents/manual.service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ayuda y manuales" };

const MANUALS = [
  {
    slug: "usuario",
    file: "Manual_Usuario_ERP_SAT.docx",
    title: "Manual de Usuario",
    icon: BookOpenText,
    audience: "Todo el personal",
    sections: [
      "Comercial: partidas, APU, márgenes, flujo de aprobación y FCC",
      "Logística y Almacén: stock, SolPed, órdenes de compra, recepciones, despachos y Kardex",
      "Operaciones: orden de trabajo, parte diario, avance, horas hombre y cierre",
      "Accesos de cada rol y glosario",
    ],
    restricted: false,
  },
  {
    slug: "tecnico",
    file: "Manual_Tecnico_Administracion.docx",
    title: "Manual Técnico de Administración",
    icon: FileCog,
    audience: "Administradores del sistema",
    sections: [
      "Arquitectura, carpetas y comandos (D:\\Sat\\Sat)",
      "Base de datos PostgreSQL en db_data: tablas, migraciones y controles",
      "Respaldo y restauración de db_data y documentos",
      "Usuarios, roles y matriz de permisos vigente",
    ],
    restricted: true,
  },
] as const;

export default async function AyudaPage() {
  const user = await getCurrentUser();
  if (!user) notFound();
  const isAdmin = hasPermission(user, "settings", "VIEW");

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-10">
      <header>
        <h1 className="text-lg font-semibold">Ayuda y manuales</h1>
        <p className="text-sm text-muted-foreground">
          Los manuales se generan al descargarlos, con los roles, permisos y tablas vigentes del sistema (versión {MANUAL_VERSION}).
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        {MANUALS.map((m) => {
          const allowed = !m.restricted || isAdmin;
          const Icon = m.icon;
          return (
            <section key={m.slug} className="flex flex-col rounded-lg border bg-card p-4 shadow-sm">
              <div className="flex items-start gap-3">
                <span className="rounded-md bg-brand-navy p-2 text-white">
                  <Icon className="size-5" aria-hidden />
                </span>
                <div className="min-w-0">
                  <h2 className="font-semibold">{m.title}</h2>
                  <p className="text-xs text-muted-foreground">{m.audience}</p>
                </div>
              </div>
              <ul className="mt-3 flex-1 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                {m.sections.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                <span className="truncate font-mono text-xs text-muted-foreground">{m.file}</span>
                {allowed ? (
                  <Button asChild variant="brand" size="sm">
                    <a href={`/api/manuales/${m.slug}`} download={m.file}>
                      <Download /> Descargar Word
                    </a>
                  </Button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <Lock className="size-3.5" aria-hidden /> Solo administradores
                  </span>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <section className="rounded-lg border bg-muted/40 p-4 text-sm">
        <h2 className="font-semibold">¿Algo no funciona como espera?</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
          <li>Si le asignaron un rol nuevo, cierre sesión y vuelva a ingresar para que se apliquen los permisos.</li>
          <li>Las cotizaciones aprobadas quedan bloqueadas: para cambiarlas se crea una nueva revisión.</li>
          <li>Los movimientos de almacén no se editan ni se borran; se corrigen con una devolución o un ajuste.</li>
        </ul>
      </section>
    </div>
  );
}
