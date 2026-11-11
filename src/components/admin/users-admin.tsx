"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, Copy, KeyRound, Loader2, Pencil, Power, PowerOff, Search, Trash2, UserPlus, Wand2 } from "lucide-react";
import { createUserAction, deleteUserAction, setUserActiveAction, updateUserAction, userDependenciesAction } from "@/app/(erp)/administracion/usuarios/actions";
import { EmptyRow, TABLE_HEAD, TD, TH } from "@/components/erp/page-parts";
import { ActionMessage, useAction } from "@/components/erp/use-action";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Toast } from "@/components/ui/toast";
import { Hint } from "@/components/ui/tooltip";
import { ROLE_LABEL } from "@/lib/labels";
import { cn, fmt } from "@/lib/utils";
import { generatePassword, MIN_PASSWORD, passwordProblem } from "@/lib/validation/users";
import type { AdminUserRow, RoleOption } from "@/server/admin/users.queries";
import type { UserDependency } from "@/server/admin/users.service";

const RESOURCE_LABEL: Record<string, string> = {
  quote: "cotizaciones",
  apu: "APU",
  resource: "recursos",
  requisition: "SolPed",
  purchase_order: "compras",
  inventory: "almacén",
  work_order: "OT",
  daily_log: "partes",
  report: "reportes",
  user: "usuarios",
  settings: "configuración",
  billing: "facturación",
  hr: "RR. HH.",
  library: "biblioteca",
  ssoma: "SSOMA",
};

const roleName = (code: string, roles: RoleOption[]) => ROLE_LABEL[code] ?? roles.find((r) => r.code === code)?.name ?? code;
const newPassword = () => generatePassword((n) => crypto.getRandomValues(new Uint8Array(n)));

type Dialog = { kind: "create" } | { kind: "edit"; user: AdminUserRow } | { kind: "delete"; user: AdminUserRow } | null;

export function UsersAdmin({ users, roles, currentUserId }: { users: AdminUserRow[]; roles: RoleOption[]; currentUserId: string }) {
  const router = useRouter();
  const { run, pending, message, clear } = useAction();
  const [dialog, setDialog] = React.useState<Dialog>(null);
  const [query, setQuery] = React.useState("");
  const [toast, setToast] = React.useState<{ n: number; title: string; text?: string } | null>(null);
  const done = (title: string, text?: string) => {
    setDialog(null);
    setToast({ n: Date.now(), title, text });
    router.refresh();
  };

  const q = query.trim().toLowerCase();
  const shown = q ? users.filter((u) => `${u.name} ${u.email} ${u.roles.map((r) => roleName(r, roles)).join(" ")}`.toLowerCase().includes(q)) : users;
  const active = users.filter((u) => u.isActive).length;

  const toggle = (u: AdminUserRow) => {
    if (u.isActive && !window.confirm(`¿Desactivar a ${u.name} (${u.email})?\n\nSu sesión abierta se corta de inmediato y no podrá volver a ingresar. Su historial se conserva.`)) return;
    run(() => setUserActiveAction(u.id, !u.isActive), { onOk: (r) => done(u.isActive ? "Usuario desactivado" : "Usuario activado", r.message) });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[14rem] flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por nombre, correo o rol" className="pl-8" aria-label="Buscar usuarios" />
        </div>
        <p className="text-sm text-muted-foreground">
          {active} activo(s) de {users.length}
        </p>
        <Button variant="brand" className="ml-auto" onClick={() => setDialog({ kind: "create" })}>
          <UserPlus /> Nuevo usuario
        </Button>
      </div>

      <ActionMessage message={message?.kind === "error" ? message : null} onClose={clear} />

      <div className="overflow-x-auto rounded-md border">
        <table className="w-full min-w-[52rem] text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th className={TH}>Nombre</th>
              <th className={TH}>Correo</th>
              <th className={TH}>Roles asignados</th>
              <th className={TH}>Estado</th>
              <th className={TH}>Último ingreso</th>
              <th className={cn(TH, "text-right")}>Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {shown.length === 0 && <EmptyRow colSpan={6}>{q ? "Ningún usuario coincide con la búsqueda." : "Aún no hay usuarios."}</EmptyRow>}
            {shown.map((u) => {
              const self = u.id === currentUserId;
              return (
                <tr key={u.id} className={cn("align-top", !u.isActive && "bg-muted/40 text-muted-foreground")}>
                  <td className={TD}>
                    <p className="font-medium text-foreground">
                      {u.name} {self && <span className="text-xs font-normal text-muted-foreground">(usted)</span>}
                    </p>
                    {(u.jobTitle || u.employee) && <p className="text-xs text-muted-foreground">{[u.jobTitle, u.employee && `Ficha: ${u.employee}`].filter(Boolean).join(" · ")}</p>}
                  </td>
                  <td className={cn(TD, "font-mono text-xs")}>{u.email}</td>
                  <td className={TD}>
                    <div className="flex flex-wrap gap-1">
                      {u.roles.length === 0 && <span className="text-xs italic">Sin roles</span>}
                      {u.roles.map((r) => (
                        <Badge key={r} variant={r === "ADMIN" ? "default" : "outline"}>
                          {roleName(r, roles)}
                        </Badge>
                      ))}
                    </div>
                  </td>
                  <td className={TD}>
                    <Badge variant={u.isActive ? "success" : "secondary"}>{u.isActive ? "Activo" : "Inactivo"}</Badge>
                  </td>
                  <td className={cn(TD, "whitespace-nowrap text-xs")}>{u.lastLoginAt ? fmt.dateTime(u.lastLoginAt) : "Nunca"}</td>
                  <td className={cn(TD, "text-right")}>
                    <div className="flex justify-end gap-1">
                      <Hint help={{ text: "Editar nombre, cargo, roles o asignar una nueva contraseña." }} asChild>
                        <Button size="icon" variant="ghost" aria-label={`Editar ${u.email}`} onClick={() => setDialog({ kind: "edit", user: u })}>
                          <Pencil />
                        </Button>
                      </Hint>
                      <Hint
                        help={
                          self
                            ? { text: "No puede desactivar su propio usuario." }
                            : u.isActive
                              ? { title: "Desactivar", text: "Corta su sesión abierta de inmediato y bloquea nuevos ingresos. No altera su historial." }
                              : { title: "Activar", text: "Vuelve a permitir el ingreso con su contraseña actual." }
                        }
                        asChild={!self}
                        className={self ? "cursor-not-allowed" : undefined}
                      >
                        <Button size="icon" variant="ghost" disabled={self || pending} aria-label={`${u.isActive ? "Desactivar" : "Activar"} ${u.email}`} onClick={() => toggle(u)}>
                          {u.isActive ? <PowerOff /> : <Power className="text-emerald-600" />}
                        </Button>
                      </Hint>
                      <Hint help={self ? { text: "No puede eliminar su propio usuario." } : { title: "Eliminar usuario", text: "Borrado físico. Si tiene registros a su nombre, se puede forzar reasignándolos a usted." }} asChild={!self} className={self ? "cursor-not-allowed" : undefined}>
                        <Button size="icon" variant="ghost" className="text-destructive hover:text-destructive" disabled={self} aria-label={`Eliminar ${u.email}`} onClick={() => setDialog({ kind: "delete", user: u })}>
                          <Trash2 />
                        </Button>
                      </Hint>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <UserFormModal
        key={dialog?.kind === "edit" ? dialog.user.id : dialog?.kind ?? "none"}
        open={dialog?.kind === "create" || dialog?.kind === "edit"}
        user={dialog?.kind === "edit" ? dialog.user : null}
        roles={roles}
        onClose={() => setDialog(null)}
        onSaved={done}
      />
      <DeleteUserModal key={dialog?.kind === "delete" ? dialog.user.id : "none-delete"} user={dialog?.kind === "delete" ? dialog.user : null} onClose={() => setDialog(null)} onDeleted={done} />
      {toast && <Toast key={toast.n} title={toast.title} description={toast.text} />}
    </div>
  );
}

function UserFormModal({ open, user, roles, onClose, onSaved }: { open: boolean; user: AdminUserRow | null; roles: RoleOption[]; onClose: () => void; onSaved: (title: string, text?: string) => void }) {
  const { run, pending, message, clear } = useAction();
  const editing = !!user;
  const [name, setName] = React.useState(user?.name ?? "");
  const [email, setEmail] = React.useState(user?.email ?? "");
  const [jobTitle, setJobTitle] = React.useState(user?.jobTitle ?? "");
  const [selected, setSelected] = React.useState<string[]>(user?.roles ?? []);
  const [changePassword, setChangePassword] = React.useState(!editing);
  const [password, setPassword] = React.useState("");
  const [copied, setCopied] = React.useState(false);

  const pwProblem = changePassword ? (password ? passwordProblem(password, editing ? undefined : email) : `Mínimo ${MIN_PASSWORD} caracteres, con letras y números.`) : null;
  const emailOk = editing || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const valid = name.trim().length >= 3 && emailOk && selected.length > 0 && !pwProblem;
  const toggleRole = (code: string) => setSelected((s) => (s.includes(code) ? s.filter((c) => c !== code) : [...s, code]));

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={pending}
      title={editing ? `Editar usuario · ${user.email}` : "Nuevo usuario"}
      description={editing ? "Los cambios de roles aplican de inmediato en su sesión abierta." : "El usuario ingresa con su correo y la contraseña inicial que usted le entregue."}
      className="w-[min(40rem,calc(100vw-1.5rem))]"
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          const pw = changePassword ? password : null;
          if (editing) {
            run(() => updateUserAction({ id: user.id, name, jobTitle: jobTitle || null, roles: selected, password: pw }), { onOk: (r) => onSaved("Usuario actualizado", r.message) });
          } else {
            run(() => createUserAction({ name, email, jobTitle: jobTitle || null, roles: selected, password }), { onOk: (r) => onSaved("Usuario creado", r.message) });
          }
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium sm:col-span-2">
            Nombre completo
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus required />
          </label>
          <label className="space-y-1 text-sm font-medium">
            Correo
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} disabled={editing} required autoComplete="off" />
          </label>
          <label className="space-y-1 text-sm font-medium">
            Cargo <span className="font-normal text-muted-foreground">(opcional)</span>
            <Input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} maxLength={80} placeholder="Ingeniero residente" />
          </label>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Roles</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {roles.map((r) => {
              const on = selected.includes(r.code);
              return (
                <label key={r.code} className={cn("flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm", on ? "border-brand-blue bg-brand-blue/5" : "hover:bg-muted/50")}>
                  <input type="checkbox" className="mt-0.5 size-4 accent-[hsl(var(--primary))]" checked={on} onChange={() => toggleRole(r.code)} />
                  <span className="min-w-0">
                    <span className="block font-medium">{ROLE_LABEL[r.code] ?? r.name}</span>
                    <span className="block text-xs text-muted-foreground">{r.code === "ADMIN" ? "Acceso total, incluida esta pantalla" : r.resources.map((x) => RESOURCE_LABEL[x] ?? x).join(", ") || "Sin permisos"}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="space-y-2 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">{editing ? "Contraseña" : "Contraseña inicial"}</legend>
          {editing && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" checked={changePassword} onChange={(e) => setChangePassword(e.target.checked)} /> Asignar una nueva contraseña
            </label>
          )}
          {changePassword && (
            <>
              <div className="flex gap-2">
                <Input value={password} onChange={(e) => (setPassword(e.target.value), setCopied(false))} className="font-mono" autoComplete="new-password" aria-invalid={!!password && !!pwProblem} placeholder={`Mínimo ${MIN_PASSWORD} caracteres`} />
                <Button type="button" variant="outline" onClick={() => (setPassword(newPassword()), setCopied(false))}>
                  <Wand2 /> Generar
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Copiar contraseña"
                  disabled={!password}
                  onClick={() => navigator.clipboard?.writeText(password).then(() => setCopied(true), () => setCopied(false))}
                >
                  {copied ? <Check className="text-emerald-600" /> : <Copy />}
                </Button>
              </div>
              <p className={cn("flex items-center gap-1.5 text-xs", password && pwProblem ? "text-destructive" : "text-muted-foreground")}>
                <KeyRound className="size-3.5" aria-hidden /> {password && pwProblem ? pwProblem : "Entréguela por un canal seguro: no se vuelve a mostrar. El usuario podrá ingresar en cuanto la guarde."}
              </p>
            </>
          )}
        </fieldset>

        <ActionMessage message={message?.kind === "error" ? message : null} onClose={clear} />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button type="submit" variant="brand" disabled={pending || !valid}>
            {pending ? <Loader2 className="animate-spin" /> : editing ? <Check /> : <UserPlus />} {editing ? "Guardar cambios" : "Crear usuario"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function DeleteUserModal({ user, onClose, onDeleted }: { user: AdminUserRow | null; onClose: () => void; onDeleted: (title: string, text?: string) => void }) {
  const { run, pending, message, clear } = useAction();
  const [deps, setDeps] = React.useState<UserDependency[] | null>(null);
  const [force, setForce] = React.useState(false);
  const [confirmText, setConfirmText] = React.useState("");

  React.useEffect(() => {
    if (!user) return;
    let alive = true;
    userDependenciesAction(user.id).then((r) => alive && setDeps(r.ok ? r.dependencies : []));
    return () => {
      alive = false;
    };
  }, [user]);

  if (!user) return null;
  const total = deps?.reduce((s, d) => s + d.count, 0) ?? 0;
  const confirmed = confirmText.trim().toLowerCase() === user.email.toLowerCase();
  const canDelete = deps !== null && confirmed && (total === 0 || force);

  return (
    <Modal open onClose={onClose} busy={pending} title={`Eliminar usuario · ${user.name}`} description="Borrado físico e irreversible. Para conservar el historial a su nombre, desactívelo en lugar de eliminarlo.">
      <div className="space-y-4">
        {deps === null ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Revisando registros a su nombre…
          </p>
        ) : total === 0 ? (
          <p className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-sm">No tiene registros a su nombre: se puede eliminar directamente.</p>
        ) : (
          <div className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            <p className="flex gap-2 font-medium text-amber-900 dark:text-amber-100">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> Tiene {total} registro(s) a su nombre:
            </p>
            <ul className="ml-6 list-disc text-xs">
              {deps.map((d) => (
                <li key={`${d.table}.${d.column}`}>
                  {d.count} {d.label}
                </li>
              ))}
            </ul>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-4" checked={force} onChange={(e) => setForce(e.target.checked)} />
              <span>
                Forzar el borrado: esos registros pasan a <strong>su nombre</strong> (usted, administrador). Úselo solo con registros de prueba; las firmas de aprobación reasignadas dejarán de verificarse.
              </span>
            </label>
          </div>
        )}

        <label className="block space-y-1 text-sm font-medium">
          Para confirmar, escriba el correo <span className="font-mono">{user.email}</span>
          <Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" className="font-mono" />
        </label>

        <ActionMessage message={message?.kind === "error" ? message : null} onClose={clear} />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button type="button" variant="destructive" disabled={pending || !canDelete} onClick={() => run(() => deleteUserAction(user.id, force && total > 0), { onOk: (r) => onDeleted("Usuario eliminado", r.message) })}>
            {pending ? <Loader2 className="animate-spin" /> : <Trash2 />} Eliminar definitivamente
          </Button>
        </div>
      </div>
    </Modal>
  );
}
