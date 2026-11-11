import { notFound } from "next/navigation";
import { PageHeader } from "@/components/erp/page-parts";
import { UsersAdmin } from "@/components/admin/users-admin";
import { getCurrentUser } from "@/server/auth/rbac";
import { loadUsersAdmin } from "@/server/admin/users.queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Usuarios" };

/** Administración › Usuarios: exclusivo del rol Administrador. */
export default async function UsersAdminPage() {
  const user = await getCurrentUser();
  if (!user?.roles.includes("ADMIN")) notFound();
  const data = await loadUsersAdmin();
  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-10">
      <PageHeader title="Usuarios" subtitle="Altas, roles, contraseñas y acceso al ERP. Exclusivo del Administrador; cada cambio queda en la auditoría." />
      <UsersAdmin users={data.users} roles={data.roles} currentUserId={user.id} />
    </div>
  );
}
