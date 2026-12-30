# Auditoría de seguridad — Agente 1: autenticación, sesiones y autorización

Proyecto: ERP-SAT (Next.js 15.5.29 App Router + Server Actions, Prisma, PostgreSQL, Auth.js 5.0.0-beta.32)
Fecha: 2026-11-11
Tipo de revisión: estática, solo lectura. No se ejecutó la aplicación, no se consultó la base de datos y no se hicieron peticiones de red. Toda afirmación sobre comportamiento en ejecución está deducida del código y lleva su nivel de confianza.

Criterio de severidad (el del plugin claude-security): se valora quién puede explotar y qué obtiene. Ante la duda entre dos niveles se eligió el inferior.

---

## 1. Alcance revisado

### Leído de extremo a extremo

- Autenticación y sesión: `src/auth.ts`, `src/server/auth/rbac.ts`, `src/server/auth/password.ts`, `src/app/(auth)/login/page.tsx`, `src/app/api/auth/[...nextauth]/route.ts`, `src/app/(erp)/layout.tsx`, `src/server/nav.ts`, `src/server/masters/tabs.ts`, `next.config.ts`.
- Gestión de usuarios: `src/server/admin/users.service.ts`, `src/server/admin/users.queries.ts`, `src/app/(erp)/administracion/usuarios/{actions.ts,page.tsx}`, `src/lib/validation/users.ts`.
- Todas las Server Actions (21 archivos `actions.ts` / `delete-actions.ts` bajo `src/app/(erp)/**`): se comprobó la guarda de cada función exportada.
- Todos los route handlers de `src/app/api/**` (18, incluido el de Auth.js) y `src/server/documents/http.ts`.
- Guarda de cada `page.tsx` / `layout.tsx` bajo `src/app/(erp)/**` (71 archivos): se comprobó qué guarda llama cada uno antes de consultar; se leyeron completos los layouts y las páginas que dependen solo del layout (RR. HH., SSOMA, Biblioteca).
- Aprobaciones y firmas: `src/server/quotes/approval.service.ts`, `approval.queries.ts`, `signature.ts`, `src/lib/engine/revision.ts`, `src/server/documents/fcc.service.ts` (verificación de firmas), `src/server/quotes/terms.service.ts`, migraciones de triggers de bloqueo (`20261108121439`, `20261108170000`, `20261108210000`, `20261108230000`) y `prisma/sql/quote_lock_triggers.sql`.
- Servicios de escritura leídos completos o en sus partes de autorización: `logistics/requisition.service.ts`, `operations/daily-log.service.ts`, `ssoma/records.service.ts` (PETAR, difusión), `ssoma/signature.ts`, `ssoma/safety-file.export.ts`, `lib/ssoma/access.ts`, `lib/operations/scope.ts`.
- Semillas y scripts: `prisma/seed-rbac.ts`, `prisma/seed.ts` (parte de usuarios), `scripts/users.ts`, `scripts/permissions.ts`, `scripts/seed-accesos.ts`, `.env.example`. De `.env` solo se comprobó qué claves existen, su longitud y si son marcadores de ejemplo; no se copia ningún valor.
- Código de Next.js instalado que decide el renderizado parcial: `node_modules/next/dist/server/app-render/walk-tree-with-flight-router-state.js`, `parse-and-validate-flight-router-state.js`, `app-render.js` (necesario para el hallazgo A1-01).

### Revisado solo por muestreo (búsqueda de comprobaciones de estado/propiedad, no lectura completa)

`quotes/budget.service.ts`, `quotes/tdr.service.ts`, `quotes/field-visit.service.ts`, `quotes/delete-project.service.ts`, `purchasing/purchase-order.service.ts`, `operations/work-order.service.ts`, `hr/hr.service.ts`, `masters/parties.service.ts`, `hr/hr.queries.ts`, `ssoma/ssoma.queries.ts`, `operations/*.queries.ts` (solo el uso del alcance del supervisor).

### No revisado

Ver la sección 6.

---

## 2. Tabla resumen

| ID | Severidad | Título | Archivo:línea |
|---|---|---|---|
| A1-01 | Media | La autorización de lectura de RR. HH. y SSOMA vive solo en el layout y se evade con una petición RSC parcial | `src/app/(erp)/rrhh/layout.tsx:7`, `src/app/(erp)/ssoma/layout.tsx:7` |
| A1-02 | Media | Inicio de sesión sin límite de intentos ni registro de fallos | `src/auth.ts:35` |
| A1-03 | Media | Cuentas demo con contraseña compartida cubren toda la cadena de aprobación y se pueden sembrar en producción | `prisma/seed-rbac.ts:105`, `scripts/seed-accesos.ts:22` |
| A1-04 | Media | Compras sin segregación de funciones: un mismo usuario genera, aprueba, emite y recibe; `purchase_order:APPROVE` no se aplica en ningún sitio | `src/server/logistics/requisition.service.ts:93`, `prisma/seed-rbac.ts:35` |
| A1-05 | Baja | La firma HMAC de aprobación se puede degradar a SHA-256 sin clave poniendo `contentHash` en NULL | `src/server/quotes/signature.ts:77`, `src/server/documents/fcc.service.ts:70` |
| A1-06 | Baja | Eliminar un usuario «forzando» reescribe el firmante de las aprobaciones: firmas inválidas y autoría falsa | `src/server/admin/users.service.ts:200` |
| A1-07 | Baja | PETAR: la doble firma puede ponerla una sola cuenta y el nombre del firmante es texto libre | `src/server/ssoma/records.service.ts:139` |
| A1-08 | Baja | Enumeración de cuentas activas por tiempo de respuesta del login | `src/auth.ts:39` |
| A1-09 | Baja | `verifyPassword` acepta cualquier contraseña si el hash guardado no es hexadecimal | `src/auth.ts:22` |
| A1-10 | Baja | Sin cambio de contraseña por el propio usuario; el restablecimiento no cierra sesiones; el ADMIN conoce las contraseñas de los firmantes | `src/server/admin/users.service.ts:143` |
| A1-11 | Baja | Guardas incoherentes: anular SolPed (UPDATE frente a DELETE), borrar cliente/proveedor con CREATE, Biblioteca sin `library:VIEW`, verificación SSOMA sin alcance | `src/app/(erp)/cotizaciones/[quoteId]/insumos/actions.ts:37` |

No se encontró ningún hallazgo Crítico ni Alto. En particular: no hay ruta que entregue datos sin sesión, y no hay forma de que un usuario no administrador se otorgue roles, edite a un administrador o restablezca contraseñas.

---

## 3. Hallazgos

### A1-01 — La autorización de lectura de RR. HH. y SSOMA vive solo en el layout (Media)

**Descripción.** Trece páginas no comprueban ningún permiso propio: confían en que el layout del módulo ya lo hizo. En Next.js App Router eso no es una barrera: en una petición RSC el cliente envía la cabecera `Next-Router-State-Tree` y el servidor solo renderiza a partir del primer segmento que difiere del árbol declarado por el cliente. Los layouts de los segmentos que «coinciden» no se ejecutan, y con ellos tampoco su guarda. La cabecera la controla el cliente y no va firmada.

**Evidencia.**

Guarda solo en el layout:

```ts
// src/app/(erp)/rrhh/layout.tsx:6-7
const user = await getCurrentUser();
if (!user || !hasPermission(user, "hr", "VIEW")) notFound();

// src/app/(erp)/ssoma/layout.tsx:6-7
if (!user || !hasPermission(user, "ssoma", "VIEW")) notFound();
```

Páginas sin comprobación propia de VIEW (todas hacen `const user = (await getCurrentUser())!;` y consultan):

- `src/app/(erp)/rrhh/personal/page.tsx:28` → `loadEmployees` (DNI, régimen, tarifa hora y día: `src/server/hr/hr.queries.ts:34-35`)
- `src/app/(erp)/rrhh/tareo/page.tsx:22` → `loadTareo` (DNI, horas, tarifa: `hr.queries.ts:192`)
- `src/app/(erp)/rrhh/cargos/page.tsx:10` → `loadEmployeeForm` (cargos y tarifas de mano de obra)
- `src/app/(erp)/ssoma/page.tsx:17`, `ssoma/ats/page.tsx:17`, `ssoma/ats/[id]/page.tsx:17`, `ssoma/charlas/page.tsx:14`, `ssoma/epp/page.tsx:13`, `ssoma/inducciones/page.tsx:12`, `ssoma/inspecciones/page.tsx:16`, `ssoma/legajo/[workOrderId]/page.tsx:21`, `ssoma/petar/page.tsx:20`, `ssoma/petar/[id]/page.tsx:22` → registros SSOMA; EPP e inducciones incluyen DNI y la imagen de la firma manuscrita (`src/server/ssoma/ssoma.queries.ts:484-496`).

Las tres páginas de detalle con parámetro (`ats/[id]`, `legajo/[workOrderId]`, `petar/[id]`) sí aplican `canAccessWorkOrder`, pero esa función solo restringe al supervisor de campo, no exige `ssoma:VIEW`.

Comportamiento del servidor (Next 15.5.29 instalado):

```js
// node_modules/next/dist/server/app-render/walk-tree-with-flight-router-state.js:41-45
const renderComponentsOnThisLevel =
  !flightRouterState ||
  !matchSegment(actualSegment, flightRouterState[0]) ||
  parallelRoutesKeys.length === 0 ||
  flightRouterState[3] === 'refetch';
```

Si el segmento coincide, la función baja al hijo sin renderizar ese nivel (líneas 150-166). El árbol sale de la cabecera del cliente (`app-render.js:105`) y solo se valida su forma (`parse-and-validate-flight-router-state.js`).

**Escenario de explotación.** Un usuario con sesión válida y rol COMERCIAL (sin `hr:VIEW` ni `ssoma:VIEW`) envía, con su cookie de sesión:

```
GET /rrhh/personal
RSC: 1
Next-Router-State-Tree: ["",{"children":["(erp)",{"children":["rrhh",{"children":["cargos",{"children":["__PAGE__",{}]}]}]}]}]   (codificado con encodeURIComponent)
```

El servidor ve que `""`, `(erp)` y `rrhh` coinciden y renderiza desde `personal`: `RrhhLayout` no se ejecuta. La página carga `loadEmployees` y devuelve en el payload RSC la lista de trabajadores con DNI y tarifas. Lo mismo vale para `/rrhh/tareo`, `/rrhh/cargos` y las diez páginas de SSOMA (para COMERCIAL, RRHH y FINANZAS, que no tienen `ssoma:VIEW`), y para LOGISTICA y SUPERVISOR respecto de RR. HH.

Sin sesión no funciona: `user` es `null`, y todas estas páginas terminan desreferenciando `user.roles` (vía `hasPermission`, `workOrderScope` o `canAccessWorkOrder`), lo que lanza una excepción antes de devolver datos. Es un cierre por accidente, no por diseño.

**Impacto.** Cualquier usuario autenticado lee datos personales y salariales del personal (DNI, tarifas, asistencia) y los registros SSOMA con firmas manuscritas, sin tener el permiso VIEW correspondiente. No permite escribir: las Server Actions validan su propio permiso.

**Corrección recomendada.** Poner la comprobación en cada página (o en la función de consulta), igual que ya hacen `rrhh/personal/[employeeId]/page.tsx:20` o `almacen/page.tsx:22`: `if (!user || !hasPermission(user, "hr", "VIEW")) notFound();`. Quitar los `!` sobre `getCurrentUser()`. Los layouts pueden conservar su comprobación para la navegación, pero no como única barrera.

**Confianza.** Media-alta. La ausencia de guarda en las páginas y la lógica de Next están leídas en el código; no se ejecutó la petición, así que el formato exacto de la cabecera podría requerir ajuste.

---

### A1-02 — Inicio de sesión sin límite de intentos ni registro de fallos (Media)

**Descripción.** Verificado de forma independiente: no existe ningún mecanismo de limitación, bloqueo ni retardo. No hay `middleware.ts`, Auth.js no trae limitación para Credentials, y la búsqueda de `rate.?limit|lockout|failedAttempts|throttle|captcha` en `src/`, `scripts/` y `prisma/schema.prisma` no devuelve nada. Además solo se audita el inicio correcto, así que un ataque de fuerza bruta no deja rastro.

**Evidencia.**

```ts
// src/auth.ts:35-42
async authorize(raw) {
  const parsed = credentialsSchema.safeParse(raw);
  if (!parsed.success) return null;
  const user = await prisma.user.findUnique({ where: { email: parsed.data.email.toLowerCase() } });
  if (!user?.isActive || !user.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) return null;
  await prisma.auditLog.create({ data: { userId: user.id, action: "LOGIN", entity: "User", entityId: user.id } });
```

El modelo `User` (`prisma/schema.prisma:377-387`) no tiene contador de fallos ni fecha de bloqueo.

**Escenario de explotación.** Un atacante con acceso de red al ERP prueba contraseñas contra `admin@sat.local` (valor por defecto de `SEED_ADMIN_EMAIL` en `.env.example:19`) o contra las cuentas demo `comercial@`, `gerencia@`, `finanzas@sat.local` (nombres fijos en `prisma/seed-rbac.ts:66-74`), sin límite y sin que quede registro. El coste por intento es un scrypt con parámetros por defecto, que no frena un ataque en línea. A1-08 le permite confirmar antes qué cuentas existen.

**Impacto.** Toma de una cuenta; si es la de administrador, control total del ERP. La política de 12 caracteres para contraseñas puestas por el administrador reduce la probabilidad, pero no hay segunda barrera.

**Corrección recomendada.** Limitar por cuenta y por IP (por ejemplo 5 fallos → retardo creciente o bloqueo temporal, con contador en la tabla `users` o en una tabla aparte), y registrar en `audit_logs` los intentos fallidos con IP y agente de usuario (las columnas `ip` y `userAgent` ya existen y no se rellenan).

**Confianza.** Alta.

---

### A1-03 — Cuentas demo con contraseña compartida cubren toda la cadena de aprobación (Media)

**Descripción.** Las semillas crean siete cuentas con correo fijo y una única contraseña (`SEED_DEMO_PASSWORD`). Entre ellas están los tres roles que firman una cotización: COMERCIAL, GERENTE_TECNICO y FINANZAS. Quien conozca esa contraseña puede enviar, firmar las tres etapas y adjudicar, y la segregación de funciones no lo detecta porque son tres cuentas distintas. `scripts/seed-accesos.ts` está pensado expresamente para ejecutarse sobre una instalación con datos reales.

**Evidencia.**

```ts
// prisma/seed-rbac.ts:66-74
export const DEMO_USERS = [
  ["comercial@sat.local", "Usuario Comercial (demo)", "COMERCIAL", ...],
  ["gerencia@sat.local", "Gerente Técnico (demo)", "GERENTE_TECNICO", ...],
  ["finanzas@sat.local", "Usuario Finanzas (demo)", "FINANZAS", ...],
  ["almacen@sat.local", ..., "LOGISTICA", ...],
  ["residente@sat.local", ..., "RESIDENTE", ...],
  ["supervisor@sat.local", ..., "SUPERVISOR", ...],
  ["rrhh@sat.local", ..., "RRHH", ...],
];

// prisma/seed-rbac.ts:110 — misma contraseña para todas
const u = existing ?? (await prisma.user.create({ data: { email, name, jobTitle, passwordHash: hashPassword(demoPassword) } }));
```

```ts
// scripts/seed-accesos.ts:2 y 7
// Carga SOLO roles, permisos y usuarios demo en una instalación con datos reales.
//   - crea los usuarios demo que falten (p. ej. rrhh@sat.local), activos, con la contraseña de SEED_DEMO_PASSWORD
```

El `.env` del proyecto tiene `SEED_DEMO_PASSWORD` y `SEED_ADMIN_PASSWORD` definidos (no vacíos), es decir, ambas contraseñas quedan en texto plano en el servidor después de sembrar. No hay cambio de contraseña obligatorio en el primer inicio (ver A1-10).

**Escenario de explotación.** Una persona que conoció la contraseña demo (quien instaló, quien probó el sistema, quien lee el `.env`) entra como `comercial@sat.local`, envía una cotización a aprobación y firma; entra como `gerencia@` y firma; entra como `finanzas@` y firma. La cotización queda APROBADA con tres firmas HMAC válidas, puede emitirse el FCC oficial y adjudicarse (lo que genera la orden de trabajo, reservas y SolPed).

**Impacto.** Anula el control de tres firmas y la trazabilidad de quién aprobó. Además expone los módulos de almacén, RR. HH. y operaciones a través de las otras cuatro cuentas.

**Corrección recomendada.** No sembrar cuentas demo en producción: hacer que `seed-accesos.ts` solo aplique roles y permisos, o exigir una variable explícita distinta. Si ya existen, desactivarlas o restablecer cada contraseña por separado (`npm run users -- reset-password`). Retirar `SEED_ADMIN_PASSWORD` y `SEED_DEMO_PASSWORD` del `.env` una vez sembrado.

**Confianza.** Alta sobre el código. **Sospecha** (no verificado, no se consultó la base de datos): que esas cuentas existan y estén activas en la instalación real.

---

### A1-04 — Compras sin segregación de funciones (Media)

**Descripción.** El flujo de compras no exige que quien aprueba una solicitud de pedido sea distinto de quien la generó, y la matriz de roles da a LOGISTICA todos los permisos de la cadena. El permiso `purchase_order:APPROVE`, que la matriz asigna a FINANZAS, no se comprueba en ningún punto del código: las órdenes de compra nacen directamente como EMITIDA.

**Evidencia.**

```ts
// prisma/seed-rbac.ts:35 — rol LOGISTICA
requisition: ALL, purchase_order: "VIEW,CREATE,UPDATE,EXPORT", inventory: ALL

// src/server/logistics/requisition.service.ts:93-110 — approveRequisition
const r = await tx.purchaseRequisition.findUniqueOrThrow({ where: { id: requisitionId }, select: { number: true, status: true } });
const { count } = await tx.purchaseRequisition.updateMany({
  where: { id: requisitionId, status: { in: ["BORRADOR", "PENDIENTE_APROBACION"] } },
  data: { status: "APROBADA" },
});
```

No se lee `requestedById` ni se compara con `user.id`. Contraste: los partes diarios sí lo hacen (`daily-log.service.ts:366`: «Un parte lo revisa una persona distinta de quien lo registró») y las cotizaciones también (`revision.ts:157`).

Búsqueda de `"APPROVE"` en `src/`: `purchase_order` solo aparece con VIEW, CREATE y UPDATE. La OC se crea con `status: "EMITIDA"` (`purchase-order.service.ts:97`).

**Escenario de explotación.** Un usuario con rol LOGISTICA: (1) genera la SolPed (`requisition:CREATE`), (2) la aprueba él mismo (`requisition:APPROVE`), (3) emite la orden de compra al proveedor y precio que elija (`purchase_order:CREATE`; también puede crear o editar el proveedor, que se guarda con permisos de `purchase_order`), y (4) registra la recepción de la mercadería (`inventory:CREATE`). Nadie más interviene.

**Impacto.** Riesgo de fraude interno en compras: compromiso de gasto y entrada de stock sin segundo control. Acotado a usuarios con ese rol.

**Corrección recomendada.** En `approveRequisition`, rechazar si `requestedById === user.id` (salvo quizá ADMIN). Decidir si LOGISTICA debe conservar `requisition:APPROVE`. Aplicar `purchase_order:APPROVE` (estado intermedio «por aprobar» antes de EMITIDA) o retirarlo de la matriz para que no aparente un control inexistente.

**Confianza.** Alta.

---

### A1-05 — La firma HMAC se degrada a SHA-256 sin clave (Baja)

**Descripción.** `signature.ts` declara que, gracias al HMAC con `SIGNATURE_SECRET`, quien edite la base de datos no puede rehacer una firma válida. Sin embargo, la verificación conserva una rama para «firmas antiguas» sin `contentHash` que usa SHA-256 simple, sin clave. Quien pueda escribir en `quote_approvals` fabrica una firma que el sistema da por buena. La columna `contentHash` se añadió en una migración creada minutos después de la inicial (`20261108123550`), por lo que no es de esperar que existan firmas antiguas reales.

**Evidencia.**

```ts
// src/server/quotes/signature.ts:77
if (!a.contentHash) return sha256(approvalSignaturePayload(input)) === a.signatureHash; // formato anterior

// src/server/documents/fcc.service.ts:69-70 — verificación previa al FCC oficial
if (!verifyApproval(a, q)) return { ok: false, ... };
if (a.contentHash && a.contentHash !== hash) return { ok: false, ... };   // se omite si contentHash es NULL

// src/server/quotes/approval.service.ts:144 — control de deriva al firmar
const drift = q.approvals.find((a) => a.decision === "APROBADO" && a.contentHash && a.contentHash !== contentHash);
```

Todos los campos del payload (`quoteId`, `code`, `revision`, `stage`, `decision`, `userId`, `total`, `decidedAt`) son conocidos o elegibles por el atacante. La tabla `quote_approvals` no tiene trigger de bloqueo (los triggers cubren `project_quotes`, `wbs_items`, `overhead_items`, `quote_markups`, `apu_headers`, `apu_details`).

**Escenario de explotación.** Alguien con acceso de escritura a la base (administrador de base de datos, script, Prisma Studio) y una cotización EN_REVISION: actualiza las filas COMERCIAL y GERENCIA_TECNICA con `decision='APROBADO'`, `approverId` de un usuario real, `decidedAt`, `signedTotal`, `contentHash=NULL` y `signatureHash = sha256(payload)`. El usuario de Finanzas, legítimo, ve dos etapas firmadas y firma la suya; el control de deriva ignora las filas sin `contentHash`. La cotización pasa a APROBADA, `verifyApprovedContent` da las tres firmas por válidas, la pantalla de aprobaciones las muestra como «firma válida» y se emite el FCC oficial.

**Impacto.** Se pierde la garantía de integridad frente a manipulación de la base que el propio diseño anuncia. Requiere un privilegio alto (escritura directa en la base), por eso Baja.

**Corrección recomendada.** Eliminar la rama sin clave: si `contentHash` es nulo, la firma no verifica. Si hubiera firmas antiguas reales, migrarlas una vez con un script controlado. Hacer `contentHash` obligatorio en la verificación del FCC. Opcionalmente, añadir un trigger que impida modificar `quote_approvals` de una cotización bloqueada.

**Confianza.** Alta.

---

### A1-06 — Eliminar un usuario «forzando» reescribe el firmante de las aprobaciones (Baja)

**Descripción.** `deleteUser` con `force` reasigna al administrador todas las columnas con llave foránea restrictiva hacia `users`. Una de ellas es `quote_approvals.approverId` (ON DELETE RESTRICT, `migration.sql:1241` de la migración inicial; el propio servicio la etiqueta en la línea 26). Como el `userId` del firmante forma parte del payload firmado, las firmas del usuario eliminado dejan de verificar, y el registro pasa a decir que firmó el administrador.

**Evidencia.**

```ts
// src/server/admin/users.service.ts:197-203
for (const table of [...new Set(deps.map((d) => d.table))]) {
  await tx.$executeRawUnsafe(`ALTER TABLE ${ident(table)} DISABLE TRIGGER USER`);
  for (const d of deps.filter((x) => x.table === table)) {
    reassigned[...] = await tx.$executeRawUnsafe(`UPDATE ${ident(d.table)} SET ${ident(d.column)} = $1 WHERE ${ident(d.column)} = $2`, admin.id, userId);
  }
  await tx.$executeRawUnsafe(`ALTER TABLE ${ident(table)} ENABLE TRIGGER USER`);
}
```

`verifyApproval` recalcula con `userId: a.approverId` (`signature.ts:72`).

**Escenario de explotación.** Un administrador elimina, forzando, la cuenta de un gerente técnico que firmó cotizaciones ya aprobadas. Consecuencias: (a) en esas cotizaciones la firma de Gerencia Técnica aparece como no válida y `verifyApprovedContent` bloquea la emisión del FCC oficial («La firma de … no verifica»); (b) la pantalla de aprobaciones muestra al administrador como aprobador de esa etapa; si el administrador ya había firmado otra etapa de la misma cotización, figura firmando dos, lo que la regla de segregación prohíbe. No es una escalada (solo ADMIN llega aquí), pero falsea el registro de quién aprobó.

**Impacto.** Integridad del historial de aprobaciones y disponibilidad del FCC oficial de las cotizaciones afectadas. La auditoría conserva el detalle de la reasignación.

**Corrección recomendada.** Excluir `quote_approvals` (y en general las tablas de firmas) de la reasignación: impedir el borrado forzado de quien tiene firmas y ofrecer solo desactivar, o conservar un identificador inmutable del firmante.

**Confianza.** Alta en el código; el efecto sobre el FCC está deducido, no ejecutado.

---

### A1-07 — PETAR: la doble firma puede ponerla una sola cuenta (Baja)

**Descripción.** Un permiso de trabajo de alto riesgo queda AUTORIZADO con dos firmas (supervisor SSOMA y residente). El servicio comprueba que cada casillero se firme una vez y que el usuario tenga el rol del casillero, pero no que los dos casilleros los firmen usuarios distintos. El nombre del firmante es un texto enviado por el cliente.

**Evidencia.**

```ts
// src/lib/ssoma/access.ts:31-35
export function canSignAs(user, role) {
  if (user.roles.includes("ADMIN")) return true;
  if (role === "SUPERVISOR_SSOMA") return user.roles.includes("SSOMA");
  if (role === "RESIDENTE") return user.roles.includes("RESIDENTE") || user.roles.includes("GERENTE_TECNICO");

// src/server/ssoma/records.service.ts:150-152
const already = await tx.safetySignature.findFirst({ where: { entity: "WorkPermit", entityId: p.id, role: input.role }, ... });
if (already) throw new BusinessError(...);
await saveSignature(tx, { ..., role: input.role, signerName: input.signature.signerName, userId: user.id, png });
```

No hay comparación con el `userId` de la otra firma. Contraste: `canSignStage` de cotizaciones (`revision.ts:157`) lo impide «ni siquiera ADMIN».

**Escenario de explotación.** Un administrador, o un usuario al que se dieron los roles SSOMA y RESIDENTE, emite un PETAR y firma los dos casilleros escribiendo en cada uno un nombre distinto. El permiso queda AUTORIZADO y desbloquea el envío del parte diario (la verificación SSOMA del parte exige PETAR autorizado). El `userId` real queda en `safety_signatures` y en la auditoría, pero el documento impreso muestra dos nombres.

**Impacto.** Se anula el control de dos personas en trabajos de alto riesgo. Con roles únicos, como en la matriz por defecto, un usuario no administrador no puede hacerlo.

**Observación relacionada (no es de seguridad).** La acción exige `ssoma:CREATE` (`ssoma/actions.ts:103`) y el servicio `ssoma:APPROVE` (`records.service.ts:137`). GERENTE_TECNICO tiene APPROVE pero no CREATE, así que no puede firmar aunque `canSignAs` y la página se lo ofrezcan.

**Corrección recomendada.** Rechazar la segunda firma si su `userId` coincide con el de la primera. Tomar el nombre del firmante de la cuenta (`user.name`) en lugar del formulario. Unificar la guarda de la acción en `ssoma:APPROVE`.

**Confianza.** Alta.

---

### A1-08 — Enumeración de cuentas activas por tiempo de respuesta (Baja)

**Descripción.** El mensaje de error es genérico, pero el tiempo no: si el correo no existe o el usuario está inactivo, `authorize` devuelve `null` sin calcular scrypt; si existe y está activo, calcula scrypt (decenas de milisegundos).

**Evidencia.**

```ts
// src/auth.ts:39
if (!user?.isActive || !user.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) return null;
```

**Escenario de explotación.** Un atacante sin cuenta mide el tiempo de respuesta del formulario de login con una lista de correos y distingue los que corresponden a cuentas activas. Usa esa lista para A1-02.

**Impacto.** Divulgación de qué correos tienen cuenta activa.

**Corrección recomendada.** Calcular siempre un scrypt (contra un hash ficticio fijo cuando no hay usuario) antes de responder.

**Confianza.** Media: la diferencia de trabajo está en el código; no se midió.

---

### A1-09 — `verifyPassword` acepta cualquier contraseña si el hash guardado no es hexadecimal (Baja)

**Descripción.** Si el tercer segmento del hash guardado no es hexadecimal válido, `Buffer.from(hash, "hex")` produce un búfer vacío; `scryptSync(password, salt, 0)` devuelve otro búfer vacío y `timingSafeEqual` de dos búferes vacíos es `true`.

**Evidencia.**

```ts
// src/auth.ts:19-25
const [scheme, salt, hash] = stored.split("$");
if (scheme !== "scrypt" || !salt || !hash) return false;
const expected = Buffer.from(hash, "hex");
const actual = scryptSync(password, salt, expected.length);
return timingSafeEqual(expected, actual);
```

Se comprobó de forma aislada con Node (sin tocar la aplicación) que `scryptSync("p","s",0)` devuelve longitud 0 y que la comparación da `true`.

**Escenario de explotación.** No es alcanzable desde la aplicación: los tres sitios que escriben `passwordHash` (`users.service.ts:115` y `:143`, las semillas y `scripts/users.ts`) usan `hashPassword`, que siempre genera 128 caracteres hexadecimales. Haría falta que un script, una importación o una edición manual dejara un valor como `scrypt$x$pendiente` para «bloquear» una cuenta: esa cuenta aceptaría cualquier contraseña de 8 o más caracteres.

**Impacto.** Omisión total de autenticación para la cuenta afectada, condicionada a un dato mal formado en la base.

**Corrección recomendada.** Exigir `expected.length === 64` (y que `hash` cumpla `/^[0-9a-f]{128}$/`) antes de comparar.

**Confianza.** Alta sobre el comportamiento; la explotabilidad depende de un dato que hoy el código no produce.

---

### A1-10 — Sin cambio de contraseña propio; el restablecimiento no cierra sesiones (Baja)

**Descripción.** Tres carencias relacionadas, verificadas buscando todas las escrituras de `passwordHash` en `src/`:

1. Solo el administrador puede poner una contraseña (`users.service.ts:115` y `:143`). No hay pantalla ni acción para que el usuario cambie la suya, ni cambio obligatorio en el primer inicio. La contraseña inicial que el administrador comunica es la definitiva.
2. Restablecer la contraseña no invalida la sesión abierta: la sesión es un JWT de 8 horas y `loadLiveUser` (`rbac.ts:28-43`) solo comprueba `isActive` y roles. Una sesión robada sigue valiendo hasta 8 horas después del restablecimiento.
3. Como consecuencia de (1), el administrador conoce o puede fijar la contraseña de cualquier firmante. La regla «nadie firma dos etapas, ni siquiera ADMIN» (`revision.ts:141-159`) se evita entrando con las cuentas de los firmantes.

**Evidencia.**

```ts
// src/server/admin/users.service.ts:141-144
await tx.user.update({
  where: { id: input.id },
  data: { name: input.name, jobTitle: input.jobTitle || null, ...(input.password ? { passwordHash: hashPassword(input.password) } : {}) },
});
```

**Escenario de explotación.** Un administrador restablece la contraseña de `gerencia@` y de `finanzas@`, inicia sesión con cada una y firma. Queda una entrada `passwordReset: true` en la auditoría, pero las firmas son criptográficamente válidas y a nombre de los titulares.

**Impacto.** Las firmas de aprobación no garantizan no repudio frente al administrador. Una cuenta comprometida no se puede «expulsar» restableciendo su contraseña; hay que desactivarla.

**Corrección recomendada.** Añadir cambio de contraseña por el usuario, con cambio obligatorio tras un alta o restablecimiento. Guardar en `users` una marca de versión de credenciales (por ejemplo `passwordChangedAt`), incluirla en el JWT y compararla en `loadLiveUser`.

**Confianza.** Alta.

---

### A1-11 — Guardas incoherentes entre acciones equivalentes (Baja)

Cuatro casos verificados. Con la matriz de roles por defecto ninguno da hoy acceso indebido; se convierten en un problema en cuanto se ajuste un rol.

1. **Anular SolPed con dos permisos distintos.** La misma operación (`cancelRequisition`) se protege con `requisition:UPDATE` en `src/app/(erp)/cotizaciones/[quoteId]/insumos/actions.ts:37` y con `requisition:DELETE` en `src/app/(erp)/logistica/actions.ts:39`. La primera, además, admite un motivo vacío en el esquema (`z.string().max(500)`), aunque el servicio lo rechaza después. Un rol al que se dé UPDATE sin DELETE podrá anular por la primera vía.

2. **Clientes y proveedores sin recurso propio** (confirmado). `src/server/masters/parties.queries.ts:10-25`: clientes se rigen por `quote` y proveedores por `purchase_order`; **eliminar** exige solo CREATE (`remove: hasPermission(user, "quote", "CREATE")`). Así, COMERCIAL (sin `quote:DELETE`) puede borrar clientes, y LOGISTICA (sin `purchase_order:DELETE`) proveedores. Lo atenúa que el servicio solo borra registros sin uso (`parties.service.ts:273-283`). Ver un proveedor basta con `resource:VIEW`.

3. **Biblioteca sin `library:VIEW`.** `src/app/(erp)/biblioteca/page.tsx:30`, `biblioteca/[code]/page.tsx:29` y los dos handlers `src/app/api/biblioteca/**` solo exigen sesión. `biblioteca/[code]` muestra además a cualquier usuario la lista de trabajadores que firmaron la difusión, con DNI e imagen de la firma (`procedureAcks`, `ssoma.queries.ts:536-560`). Todos los roles por defecto tienen `library:VIEW`, así que hoy no hay diferencia práctica.

4. **Verificación SSOMA del parte sin alcance.** `checkDailyLogGateAction` (`src/app/(erp)/ssoma/actions.ts:234-240`) acepta cualquier `workOrderId` y lista de `employeeIds` con solo `daily_log:VIEW` o `ssoma:VIEW`, sin `canAccessWorkOrder`. Devuelve nombre y estado de habilitación (SCTR / examen médico) de esos trabajadores. Un supervisor de campo puede consultar órdenes que no son suyas; necesita conocer los identificadores.

**Corrección recomendada.** Un solo permiso por operación; recursos `client` y `supplier` propios o, como mínimo, DELETE para eliminar; comprobar `library:VIEW`; aplicar `canAccessWorkOrder` en la acción de verificación.

**Confianza.** Alta.

---

## 4. Verificación de lo señalado en la pasada anterior

| Nota previa | Resultado |
|---|---|
| Sin límite de intentos en el login | Confirmado y ampliado (A1-02): tampoco se registran los fallos. |
| No hay `middleware.ts` | Confirmado. Por sí solo no expone nada: todas las páginas, handlers y acciones llaman a `getCurrentUser`/`requirePermission`. El riesgo real que deja es A1-01 (guardas solo en layout) y la falta de un punto único para limitar el login. |
| Clientes y proveedores protegidos con el recurso `quote` | Confirmado con matiz (A1-11, punto 2): clientes usan `quote`, proveedores `purchase_order`/`resource`; lo relevante es que eliminar pide CREATE. |

---

## 5. Revisado sin hallazgos

- **Escalada de privilegios en gestión de usuarios.** Las cinco acciones de `administracion/usuarios/actions.ts` empiezan con `requireRole("ADMIN")`; la página exige el rol. `requireRole` y `hasPermission` leen roles vigentes de la base en cada petición, no del JWT. Un no administrador no puede crear usuarios, cambiar roles, restablecer contraseñas, activar ni eliminar. Hay protección del último administrador activo y contra desactivarse o eliminarse a uno mismo.
- **Asignación masiva en usuarios.** `createUserSchema` / `updateUserSchema` son objetos zod cerrados (sin `passthrough`); el servicio construye `data` campo a campo; los roles se resuelven contra la tabla `roles`. No hay `passthrough`, `z.any()` ni volcado directo de la entrada a Prisma en `src/lib/validation` ni en los servicios revisados (los `...data` encontrados parten de objetos ya construidos por el servidor).
- **SQL dinámico en `users.service.ts`.** Los identificadores salen de `pg_constraint`, pasan por una lista blanca (`ident`) y los valores van parametrizados.
- **Sesión.** JWT de 8 h; `getCurrentUser` relee estado y permisos en cada petición, así que desactivar o cambiar roles surte efecto de inmediato. `AUTH_SECRET` y `SIGNATURE_SECRET` son valores de 64 caracteres, distintos entre sí y no los de ejemplo.
- **Acceso sin sesión.** Las 17 rutas API propias devuelven 401 sin usuario. Todas las Server Actions exigen sesión y permiso. Todas las páginas llaman a `getCurrentUser` (las que usan `!` fallan con error antes de devolver datos, ver A1-01).
- **Guardas de escritura.** Cada acción usa el recurso y la acción que corresponden a lo que hace (salvo lo indicado en A1-07 y A1-11). Destacan como correctas: ajuste de stock con `inventory:UPDATE` y transferencia con CREATE; cerrar OT y nueva línea base con `work_order:APPROVE`; facturar con `billing:UPDATE`; logo y datos de empresa y borrado de proyecto solo ADMIN; márgenes y calendario con `settings:UPDATE`.
- **Propiedad y estado en partes diarios.** `daily-log.service.ts`: alcance del supervisor de campo en crear, editar y eliminar; solo edita quien registró, el supervisor o residente de la OT o un administrador; el parte aprobado no se modifica; quien registró no aprueba; el supervisor de campo no aprueba.
- **Alcance del supervisor de campo en lecturas.** `canAccessWorkOrder` / `workOrderScope` se aplican en panel de OT, cronograma, partes, evidencias, informe diario, exportación de cronograma, legajo y listas SSOMA.
- **Flujo de aprobación de cotizaciones (capa de aplicación).** Solo transiciones manuales permitidas; APROBADA y RECHAZADA solo por firma; orden secuencial de etapas; rol por etapa; nadie firma dos etapas; actualización condicional contra firmas simultáneas; detección de cambio de contenido entre firmas; nueva ronda borra las firmas anteriores (no hay reutilización); el presupuesto y las condiciones comerciales no se editan en EN_REVISION ni bloqueada; el FCC oficial reverifica contenido y las tres firmas. No se encontró forma de forjar, repetir u omitir una aprobación desde la aplicación; las vías existentes pasan por la base de datos (A1-05), por el administrador (A1-06, A1-10) o por las cuentas demo (A1-03).
- **Triggers de bloqueo.** La última definición de `erp_guard_project_quote` (migración `20261108230000`) coincide con `prisma/sql/quote_lock_triggers.sql` (26 columnas protegidas, incluidos `frozenCalendar` y `executionDays`).
- **CSRF.** No hay handlers POST/PUT/DELETE propios; las mutaciones son Server Actions (Next valida Origin frente a Host) y el endpoint de Auth.js trae su propio token. Los GET no cambian estado salvo escribir auditoría de exportación.
- **Redirección abierta en login.** `safeCallback` solo admite rutas internas y Auth.js antepone la URL base.
- **Política de contraseñas.** Mínimo 12, letras y números, sin el usuario del correo; contraseñas generadas con `crypto.getRandomValues` / `randomBytes`; scrypt con sal aleatoria de 16 bytes.
- **`scripts/users.ts` y `scripts/permissions.ts`.** Contraseñas temporales aleatorias, mostradas una vez; protección del último administrador; sin valores por defecto débiles.

---

## 6. No cubierto

- **Ejecución real.** Ningún hallazgo se probó contra la aplicación en marcha. A1-01 y A1-08 son los que más se beneficiarían de una prueba.
- **Estado de la base de datos.** No se comprobó qué usuarios existen, si las cuentas demo están activas ni si los triggers están realmente aplicados.
- **Lectura completa de servicios de escritura** fuera de autorización: `inventory/stock.service.ts`, `inventory/import.service.ts`, `inventory/equipment.service.ts`, `hr/payroll-import.service.ts`, `operations/schedule.service.ts`, `masters/resources.service.ts`, `masters/margins.service.ts`, `masters/calendar.service.ts`, `library/library.service.ts`, `documents/logo.service.ts`, `quote-create.service.ts`. Solo se verificó que la acción que los llama tiene guarda.
- **Consultas `*.queries.ts`** no leídas línea a línea: `dashboard.queries.ts`, `inventory.queries.ts`, `purchasing.queries.ts`, `resources.queries.ts`, `budget.queries.ts`, `requirement.queries.ts`, `antecedents.queries.ts`. Se comprobó la guarda de la página que las llama, no si alguna devuelve campos (costos, márgenes) más allá de lo que el permiso de esa página debería mostrar.
- **Esquemas zod** de `src/lib/validation` distintos de `users.ts`: solo se buscaron patrones de asignación masiva, no se revisó cada campo.
- **Subida y lectura de archivos, rutas en disco, generación de Office/PDF, inyección de fórmulas**: fuera de este alcance.
- **Configuración de despliegue.** `AUTH_URL` del `.env` es `http://`: si producción se sirve sin HTTPS, la cookie de sesión no llevará el atributo Secure. No se evaluaron cabeceras de seguridad, proxy inverso ni copias de seguridad (`scripts/backup.mjs`, `scripts/db.mjs`).
- **Dependencias.** No se revisaron vulnerabilidades conocidas de `next`, `next-auth` (beta) ni del resto de paquetes.
- **Componentes cliente** (`src/components/**`): solo `users-admin.tsx` en lo relativo a generación de contraseñas.
- **`scripts/limpiar-pruebas.ts`, `scripts/import-apu.ts`, `prisma/seed-field.ts`**: no leídos.
