# Auditoría QA + seguridad — Administración, Maestros, Biblioteca, Dashboard, exportadores y scripts

Proyecto: ERP-SAT (Next.js 15 App Router + Server Actions, Prisma, PostgreSQL, Auth.js v5)
Fecha: 2026-11-11
Tipo de revisión: estática, de solo lectura. No se modificó el código, no se tocó la base de datos, no se arrancó la aplicación, no se ejecutó ningún script de `scripts/` ni de `prisma/` y no se hicieron peticiones de red. Se ejecutaron las pruebas unitarias existentes del área (15 archivos, 124 pruebas, todas en verde) y un script aislado en la carpeta temporal para comprobar cómo serializan `docx` y `exceljs` los caracteres de control y los nombres de hoja.

No se repiten los hallazgos de `agente-1-autenticacion-autorizacion.md` (A1-xx) ni de `agente-2-datos-archivos-configuracion.md` (H-xx); solo se citan sus identificadores cuando un hallazgo de aquí los complementa.

Severidad: se valora quién puede provocar el defecto y qué se pierde. Ante la duda entre dos niveles se eligió el inferior. No hay hallazgos Críticos ni Altos.

---

## 1. Alcance

### Leído completo

- Usuarios: `src/server/admin/users.service.ts`, `users.queries.ts`, `src/lib/validation/users.ts`, `src/app/(erp)/administracion/usuarios/{actions.ts,page.tsx}`, `src/components/admin/users-admin.tsx` (líneas 1-140), `scripts/users.ts`, `scripts/permissions.ts`.
- Maestros: `src/app/(erp)/maestros/actions.ts`, `layout.tsx`, `page.tsx`; `src/server/masters/` completo (`parties.service.ts`, `parties.queries.ts`, `parties.data.ts`, `resources.service.ts`, `resources.queries.ts`, `resources.data.ts`, `margins.service.ts`, `calendar.service.ts`, `calendar.queries.ts`, `pricing-context.ts`, `tabs.ts`); `src/lib/masters/{ruc.ts,pricing.ts,holidays-pe.ts}`; `src/lib/validation/{parties.ts,resources.ts,calendar.ts}`.
- Biblioteca y documentos: `src/server/library/library.service.ts`, `src/app/(erp)/biblioteca/actions.ts`, `src/server/documents/{http.ts,storage.ts,company.service.ts,logo.service.ts,manual.service.ts,word.service.ts}`.
- Route handlers: `api/biblioteca/[code]`, `api/biblioteca/archivos/[id]`, `api/manuales/[slug]`, `api/company/logo`, `api/documents/[documentId]`, `api/export/docx/[quoteId]`, `api/export/xlsx/[quoteId]`.
- Dashboard y navegación: `src/server/dashboard.queries.ts`, `src/app/(erp)/dashboard/page.tsx`, `src/server/nav.ts`, `src/lib/nav.ts`, `src/app/(erp)/layout.tsx`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/(auth)/login/page.tsx`, `src/components/layout/{app-nav.tsx,company-logo.tsx}`, `src/lib/operations/scope.ts`.
- Exportadores: `src/lib/export/formula-eval.ts`, `src/lib/export/word-generator.ts`.
- UI compartida: `src/components/erp/use-action.tsx`, `src/components/ui/{modal.tsx,toast.tsx}`.
- Scripts y semillas: `scripts/limpiar-pruebas.ts`, `scripts/import-apu.ts`, `scripts/seed-accesos.ts`, `scripts/seed-field.ts`, `scripts/backup.mjs`, `scripts/db.mjs`, `prisma/seed.ts`, `prisma/seed-rbac.ts`, `prisma/seed-field.ts`.
- Configuración: `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/server/action-error.ts`, `src/server/db.ts`, `src/server/auth/rbac.ts`.

### Leído parcialmente (búsqueda dirigida y fragmentos)

- `src/lib/export/sat-workbook.ts`: todas las fórmulas construidas por interpolación, el bloque APU (líneas 554-690), condiciones comerciales (955-1000) y la verificación final (1160-1209).
- `src/server/documents/excel.service.ts` (líneas 56-100).
- Páginas de Maestros (`calendario`, `margenes`, `clientes/**`, `proveedores/**`, `recursos/**`), `biblioteca/page.tsx`, `biblioteca/[code]/page.tsx`, `ayuda/page.tsx`: guarda de permiso y parámetros, no el JSX completo.
- `prisma/schema.prisma`: modelos, `onDelete`, restricciones únicas y `@@map`; migraciones: definición de triggers.
- `src/server/hr/hr.service.ts`, `hr.queries.ts`, `src/server/operations/schedule.service.ts`: solo el uso del calendario (para ADM-08).
- Búsqueda en `src`, `scripts` y `prisma` de `any`, `@ts-ignore`, `@ts-expect-error`, `eslint-disable`, y de `error.tsx` / `not-found.tsx` / `loading.tsx` / configuración de ESLint.

### No leído

Ver la sección 6.

---

## 2. Tabla resumen

| ID | Tipo | Severidad | Título | Archivo:línea |
|---|---|---|---|---|
| ADM-01 | QA | Media | Tras iniciar sesión, los roles sin `quote:VIEW` (Supervisor, SSOMA, RR. HH.) caen en un 404 | `src/app/(auth)/login/page.tsx:13`, `src/app/page.tsx:4` |
| ADM-02 | Seguridad | Media | `limpiar-pruebas.ts` borra todas las cotizaciones, OT y su auditoría con un solo argumento, sin identificar la base ni exigir respaldo | `scripts/limpiar-pruebas.ts:59-60`, `:220` |
| ADM-03 | QA | Media | `npm run db:seed` no es seguro sobre una instalación con datos: reinicia la matriz de permisos, pisa precios de recursos sin historial y recrea datos demo | `prisma/seed.ts:30`, `:78-84`, `:104` |
| ADM-04 | QA | Media | Libro Excel SAT: el «Plazo de entrega» escrito por el usuario va dentro de un literal de fórmula; con más de ~235 caracteres supera el límite de Excel | `src/lib/export/sat-workbook.ts:988` |
| ADM-05 | QA | Baja | El libro SAT se entrega aunque sus controles no cuadren con el motor (solo `console.warn`); la unicidad de nombres no coincide con la de `MATCH` | `src/server/documents/excel.service.ts:82-86`, `src/lib/export/sat-workbook.ts:554`, `:645-646` |
| ADM-06 | Seguridad | Baja | Biblioteca: con `library:CREATE` se reemplaza y reactiva un documento existente; el archivo anterior se borra y no se exige versión nueva | `src/server/library/library.service.ts:74`, `:93-96`, `:110` |
| ADM-07 | Seguridad | Baja | Dashboard «Actividad reciente» ignora el alcance del supervisor de campo y muestra el número de factura sin `billing:VIEW` | `src/server/dashboard.queries.ts:145-184` |
| ADM-08 | QA | Baja | Editar el calendario avisa solo del impacto en borradores; los cronogramas de OT y el tareo usan el calendario vivo | `src/server/masters/calendar.service.ts:30-40`, `src/server/operations/schedule.service.ts:36-41` |
| ADM-09 | QA | Baja | Protección del último administrador: carrera entre dos peticiones y ausente en `users.ts roles` | `src/server/admin/users.service.ts:97-102`, `scripts/users.ts:80-90` |
| ADM-10 | QA | Baja | Entradas que terminan en error 500 en lugar de un mensaje (archivo de 1-3 bytes, `%` mal formado, FK inexistente, tramo fuera de rango) | `src/server/library/library.service.ts:56`, `src/app/api/biblioteca/[code]/route.ts:13`, `src/server/masters/resources.service.ts:221`, `src/lib/validation/resources.ts:114-115` |
| ADM-11 | QA | Baja | No existe ningún `error.tsx`, `not-found.tsx` ni `loading.tsx` | `src/app/**` |
| ADM-12 | QA | Baja | `npm run lint` no tiene configuración de ESLint; la compilación depende de Google Fonts; servicios y scripts sin pruebas | `package.json:11`, `src/app/layout.tsx:3-6` |
| ADM-13 | QA | Baja | Respaldo y restauración: no se verifica la copia, el estado de PostgreSQL se deduce de un texto y la restauración no valida el manifiesto | `scripts/backup.mjs:42`, `:89-104`, `:146-153` |
| ADM-14 | QA | Baja | `import-apu.ts` no es atómico y atribuye la importación al primer administrador; `seed-field` asigna el supervisor demo a una OT real | `scripts/import-apu.ts:125-131`, `:277`, `:305-323`; `prisma/seed-field.ts:124-131` |
| ADM-15 | QA | Baja | `formula-eval.ts`: divergencias latentes con Excel y bucle infinito ante una comilla sin cerrar | `src/lib/export/formula-eval.ts:69-71`, `:191` |
| ADM-16 | QA | Baja | Validaciones laxas en maestros (RUC con texto alrededor, proveedor inactivo o inexistente en un recurso, control de concurrencia opcional) | `src/lib/masters/ruc.ts:10`, `src/server/masters/resources.service.ts:41-46`, `:65` |

---

## 3. Hallazgos

### ADM-01 — Tras iniciar sesión, los roles sin `quote:VIEW` caen en un 404 (QA, Media)

**Descripción.** El destino por defecto después del login y la raíz del sitio están fijados en `/cotizaciones`. Esa página exige `quote:VIEW` y responde `notFound()`. Tres roles de la matriz no tienen ese permiso: SUPERVISOR, SSOMA y RRHH (`prisma/seed-rbac.ts:51-58`). El layout del ERP redirige a `/login` sin `callbackUrl`, así que el valor por defecto se usa siempre.

**Evidencia.**

```ts
// src/app/(auth)/login/page.tsx:12-14
function safeCallback(value: unknown): string {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : "/cotizaciones";
}
// src/app/page.tsx:3-5
export default function Home() { redirect("/cotizaciones"); }
// src/app/(erp)/cotizaciones/page.tsx:21
if (!user || !hasPermission(user, "quote", "VIEW")) notFound();
// src/app/(erp)/layout.tsx:28
if (!user) redirect("/login");
```

No hay `not-found.tsx` en el proyecto (ADM-11), de modo que se muestra la página 404 por defecto de Next.

**Escenario.** El usuario `supervisor@…` (rol SUPERVISOR) o cualquier usuario de RR. HH. inicia sesión con credenciales correctas. La primera pantalla que ve es «404 – This page could not be found». Tiene que conocer y escribir a mano `/dashboard` o `/rrhh/personal`. Lo mismo ocurre al abrir la dirección raíz del ERP con la sesión ya iniciada.

**Impacto.** Tres de los nueve roles no pueden entrar al sistema por el camino normal; parece una avería o una cuenta sin acceso.

**Corrección recomendada.** Redirigir a `/dashboard` (visible para todos los roles: `navKeys` siempre lo incluye) tanto en `safeCallback` como en `src/app/page.tsx`, o calcular la primera entrada de `navKeys(user)`. Pasar `callbackUrl` desde el layout al redirigir a `/login`.

**Confianza.** Alta en la ruta de código. No verificado en ejecución si la barra lateral se conserva alrededor del 404.

---

### ADM-02 — `limpiar-pruebas.ts` borra todo con un solo argumento (Seguridad, Media)

**Descripción.** El script elimina todas las cotizaciones, órdenes de trabajo, partes, compras, tareo, firmas SSOMA y la auditoría de esas entidades. La única barrera es la palabra `confirmar` en la línea de órdenes. No muestra a qué base de datos está conectado, no pide una confirmación interactiva, no comprueba que exista un respaldo reciente y no distingue producción de pruebas. La entrada de auditoría que deja no identifica a quien lo ejecutó.

**Evidencia.**

```ts
// scripts/limpiar-pruebas.ts:59-60
const args = process.argv.slice(2).map((a) => a.replace(/^-+/, "").toLowerCase());
const CONFIRM = args.includes("confirmar");
// :164-167 — registros reales, no solo demo
await del("firmas SSOMA", `DELETE FROM safety_signatures`);
await del("tareo (asistencia)", `DELETE FROM attendance_records`);
// :205
await del("cotizaciones", `DELETE FROM project_quotes`);
// :220 — la auditoría de lo borrado también se elimina
await del("auditoría de registros borrados", `DELETE FROM audit_logs WHERE entity = ANY($1::text[]) OR "entityId" = ANY($2::text[])`, AUDIT_WIPED_ENTITIES, demoIds);
// :240-247 — la entrada resumen se crea sin userId
await tx.auditLog.create({ data: { action: "DELETE", entity: "LimpiezaPruebas", ... } });
```

Está expuesto como `npm run db:limpiar-pruebas` (`package.json:32`). Los triggers de bloqueo de cotizaciones y de inmutabilidad del kardex se desactivan dentro de la transacción (`:161`).

**Escenario.** Meses después de la puesta en marcha, alguien con acceso a la consola del servidor ejecuta `npm run db:limpiar-pruebas -- confirmar` creyendo estar en el entorno de pruebas, o para «limpiar unas cotizaciones de ensayo». Se borran todas las cotizaciones aprobadas, sus firmas, las OT en ejecución, el tareo del personal y los PDF de FCC y fotos de partes del disco (`:315-320`). La auditoría que permitiría reconstruir lo ocurrido también desaparece. Solo queda el respaldo, si se hizo, y este además puede no incluir los archivos (H-05).

**Impacto.** Pérdida total e irreversible de los datos operativos y de su rastro, con una sola orden. Requiere acceso a la consola del servidor, por eso Media.

**Corrección recomendada.** Antes de borrar: mostrar servidor, base y conteos y exigir escribir el nombre de la base o un código mostrado en pantalla; negarse si existe alguna cotización APROBADA / ADJUDICADA o una OT en ejecución, salvo con un segundo indicador explícito; exigir la ruta de un respaldo reciente y comprobar su `manifest.json`; registrar el usuario del sistema operativo en la entrada de auditoría y no borrar la auditoría histórica (o exportarla antes a un archivo). Quitar el alias `db:limpiar-pruebas` de `package.json` una vez en producción.

**Observaciones del mismo script (sin severidad propia).**
- No borra los archivos de TDR (`storage/tdr`) ni las fotos de visitas técnicas (`storage/visitas`), cuyas filas sí desaparecen en cascada al borrar las cotizaciones: quedan huérfanos en disco.
- La comprobación de `:231-235` exige que cada saldo conservado coincida con el último movimiento de importación. Si durante las pruebas se despachó o recibió algo sobre stock importado, el script aborta siempre («saldos no coinciden con su kardex») hasta que se ajuste a mano el saldo al valor importado. Falla en el lado seguro, pero el mensaje no dice cómo resolverlo.
- Los archivos se borran después de confirmar la transacción: si esa parte falla (archivo en uso en Windows), la base ya está limpia y el disco a medias.

**Confianza.** Alta (script leído completo; no ejecutado).

---

### ADM-03 — `npm run db:seed` no es seguro sobre una instalación con datos (QA, Media)

**Descripción.** La semilla se declara «Idempotente (upsert)», pero al volver a ejecutarla sobre una base con datos reales cambia información existente y no tiene ninguna guarda.

**Evidencia.**

```ts
// prisma/seed.ts:30 — cada rol vuelve exactamente a la matriz del código
await seedRbac(prisma, "reset");
// prisma/seed.ts:78-84 — pisa nombre, costo y precio de los códigos MO-0001…, MT-0001…, EQ-0001…, SC-0001
return prisma.resource.upsert({ where: { code }, create: {...}, update: { name, baseCost: dec(baseCost), unitPrice: dec(unitPrice) } });
// prisma/seed.ts:104 — pisa el sueldo y los costos calculados de la ficha de mano de obra
update: { monthlySalary: dec(salary), cacheMonthlyCost: dec(c.monthlyCost), cacheHourlyCost: dec(c.hourlyCost) },
// prisma/seed.ts:185-200 — crea stock «Inventario inicial» en ALM-CEN si ese material no tiene saldo
// prisma/seed.ts:213-294 — recrea «Cliente Demo S.A.C.» y las cotizaciones SAT-26-PE-0001/0002 Rev A si no existen
```

Los doce códigos sembrados pertenecen a la misma serie que usa la aplicación para los recursos nuevos (`nextResourceCode`, `src/server/masters/resources.data.ts:16-24`), y `limpiar-pruebas.ts` los conserva expresamente (tabla `resources` en `KEPT_TABLES`). La actualización no pasa por `saveResource`: no crea `ResourcePriceHistory` ni entrada de auditoría.

**Escenario.** Tras la limpieza de datos de prueba, la empresa sigue usando `MO-0001 Operario electricista` con su sueldo real y `MT-0001` con el precio vigente. Más adelante alguien ejecuta `npm run db:seed` (por ejemplo, para crear el usuario administrador en una reinstalación o porque `prisma migrate reset`/`dev` lo lanza a través de `package.json › prisma.seed`). Los doce recursos vuelven a nombre y costo de demostración, sin rastro en el historial de precios; las cotizaciones nuevas toman esos precios. Además reaparecen el cliente y las cotizaciones demo, se añade stock ficticio y se revierten los ajustes hechos a la matriz de permisos. El propio `scripts/seed-accesos.ts:3-4` advierte de que `db:seed` «deshace la limpieza», pero nada lo impide.

**Impacto.** Precios de catálogo alterados en silencio y datos demo mezclados con datos reales.

**Corrección recomendada.** En `resource()` usar `update: {}` (como ya hacen `equipment`, `material` y `subcontract`); no tocar `laborRate` existente; usar `seedRbac(prisma, "add")` salvo instalación vacía; abortar si ya existen cotizaciones o recursos que no sean los de la semilla, salvo con una variable explícita (`SEED_FORCE=1`).

**Confianza.** Alta (código leído; no ejecutado).

---

### ADM-04 — Libro Excel SAT: texto del usuario dentro de un literal de fórmula (QA, Media)

**Descripción.** El «Plazo de entrega» (`deliveryTerms`, hasta 1000 caracteres, `src/lib/validation/documents.ts:11`) se incrusta dentro de una cadena literal de una fórmula. Las comillas se sustituyen, así que no hay inyección de fórmulas, pero Excel limita a 255 caracteres las constantes de texto dentro de una fórmula.

**Evidencia.**

```ts
// src/lib/export/sat-workbook.ts:988
cond("Plazo de ejecución", { f: `${q(S.gg)}$C$7&" días calendario${t.deliveryTerms?.trim() ? `. ${t.deliveryTerms.replace(/"/g, "'")}` : ", contados desde la recepción de la orden de compra."}"` });
```

El prefijo fijo ocupa 19 caracteres, por lo que cualquier `deliveryTerms` de más de ~235 caracteres produce un literal de más de 255. El evaluador propio (`formula-eval.ts`) no tiene ese límite, de modo que el resultado en caché se calcula bien y las pruebas no lo detectan (ninguna prueba usa un texto largo).

**Escenario.** Una cotización con método SAT_APU cuyo plazo de entrega describe hitos en varias líneas (300-400 caracteres, habitual en propuestas con suministro importado). El usuario exporta el presupuesto a Excel. Al abrirlo, Excel informa de un problema con el contenido y ofrece repararlo; la reparación descarta esa fórmula. En visores que no validan (LibreOffice, vista previa) el archivo abre normalmente, lo que dificulta el diagnóstico.

**Impacto.** El archivo que se envía al cliente o a gerencia aparece como dañado y pierde una condición comercial.

**Corrección recomendada.** Escribir el texto del usuario como valor de una celda aparte y concatenar por referencia (`'GG'!$C$7&" días calendario. "&Listas!$Q$5`), o partir el literal en trozos de ≤ 255 caracteres unidos con `&`. Añadir una prueba con `deliveryTerms` de 1000 caracteres y saltos de línea.

**Confianza.** Media. La interpolación y las longitudes están leídas en el código; el límite de 255 caracteres es el documentado por Excel, pero el archivo no se abrió en Excel durante esta revisión.

---

### ADM-05 — El libro SAT se entrega aunque sus controles no cuadren (QA, Baja)

**Descripción.** Después de generar el libro, el servidor recalcula sus fórmulas y las compara con el motor. Si alguna no coincide, solo escribe un aviso en la consola y un contador en la auditoría: el usuario descarga el archivo sin ninguna advertencia. Hay al menos una forma verificada de provocar la discrepancia: la comprobación de «nombres únicos» que decide usar `MATCH` por nombre distingue mayúsculas, y `MATCH` no.

**Evidencia.**

```ts
// src/server/documents/excel.service.ts:82-86
failedChecks = sat.checks.filter((c) => !c.ok).length;
if (failedChecks) {
  console.warn(`[excel] ${quote.code} Rev ${quote.revision}: ${failedChecks} control(es) del libro no coinciden con el motor`, ...);
}
// src/lib/export/sat-workbook.ts:554
const uniqueNames = (rows: { name: string }[]) => new Set(rows.map((r) => r.name)).size === rows.length;
// :645-646 — código del recurso obtenido buscando el nombre
if (cat && sec.unique && cat.name === line.name) {
  put(apu, `A${r}`, { f: `IFERROR(INDEX(${range(sec.codeCol)},MATCH(B${r},${range("B")},0)),"⚠")` }, { bold: true });
```

El maestro de recursos no impide nombres repetidos ni que difieran solo en mayúsculas (`resources.service.ts` no compara nombres).

**Escenario.** Existen dos materiales «Cable NYY 3x10 mm2» y «CABLE NYY 3X10 MM2» con precios distintos, y una partida usa el segundo. `uniqueNames` los da por distintos; `MATCH` devuelve la fila del primero, el código y el precio enlazado salen del material equivocado y el total del libro difiere del total del ERP. El servidor lo detecta (`failedChecks > 0`) y aun así entrega el archivo.

**Sospecha (no verificada en Excel).** Un nombre con `*`, `?` o `~` también se comporta distinto: `MATCH` con tipo 0 los trata como comodines; el evaluador propio los compara literalmente, así que en ese caso ni siquiera el control lo detectaría.

**Impacto.** Un Excel con totales distintos a los del ERP puede llegar al cliente sin que nadie lo note.

**Corrección recomendada.** Si `failedChecks > 0`, no entregar el libro con fórmulas enlazadas: responder con error visible o regenerar con precios y códigos fijos. Comparar nombres con la misma regla que Excel (sin distinguir mayúsculas) y desactivar el modo por nombre si alguno contiene `*`, `?` o `~`. Considerar impedir nombres de recurso duplicados dentro de una categoría.

**Confianza.** Alta en el flujo del aviso y en la diferencia de criterio; media en el efecto exacto dentro de Excel.

---

### ADM-06 — Biblioteca: `library:CREATE` basta para reemplazar un documento (Seguridad, Baja)

**Descripción.** La acción de carga exige `library:CREATE`. Si el código ya existe, el servicio actualiza el registro, lo marca vigente y elimina del disco el archivo anterior. No se exige `library:UPDATE`, no se comprueba que la versión cambie y no se conserva el archivo sustituido (solo su huella en la auditoría). Complementa A1-11, punto 3.

**Evidencia.**

```ts
// src/app/(erp)/biblioteca/actions.ts:13
const user = await requirePermission("library", "CREATE");
// src/server/library/library.service.ts:74, 93-96, 110
const existing = await prisma.libraryDocument.findUnique({ where: { code } });
...  isActive: true, uploadedById: user.id,
const doc = existing ? await tx.libraryDocument.update({ where: { id: existing.id }, data }) : await tx.libraryDocument.create(...);
if (existing) await removeStoredFile(existing.fileKey).catch(() => undefined);
```

En la matriz, RESIDENTE tiene `library: "VIEW,CREATE"` (sin UPDATE) y solo quien tiene UPDATE puede marcar un documento como obsoleto.

**Escenario.** Un residente carga un PDF con el código de un PETS del cliente que SSOMA había aprobado y cargado (o que había marcado como obsoleto). El documento vigente pasa a ser el suyo, con la misma versión «1» si quiere, vuelve a estar activo y el PDF original ya no existe en el servidor. Quien consulte la biblioteca ve el nuevo contenido bajo el código y versión de siempre.

**Impacto.** Sustitución no autorizada y sin historial de documentos de seguridad; la restauración depende del respaldo.

**Corrección recomendada.** Exigir `library:UPDATE` cuando el código ya existe; rechazar la carga si la versión no cambia; conservar el archivo anterior (mover a `biblioteca/<código>/historial/`) en lugar de borrarlo; no reactivar un documento obsoleto de forma implícita.

**Confianza.** Alta.

---

### ADM-07 — Dashboard: la actividad reciente ignora el alcance del supervisor (Seguridad, Baja)

**Descripción.** El panel de alertas de costo recibe el alcance del supervisor de campo (`workOrderScope`), pero la lista «Actividad reciente» consulta la auditoría de todas las órdenes de trabajo. Además muestra el número de factura registrado en una OT a cualquier usuario con `work_order:VIEW`, tenga o no `billing:VIEW`.

**Evidencia.**

```ts
// src/server/dashboard.queries.ts:191-195
canWorkOrders ? loadCostAlerts(scope) : Promise.resolve(null),
loadActivity(can),                       // sin scope
// :148-157 — sin filtro por OT
const logs = await prisma.auditLog.findMany({ where: { OR: [ { entity: { in: entities }, action: { in: ["STATUS_CHANGE", "APPROVE"] } }, ...[{ entity: "WorkOrder", action: { in: ["CREATE", "UPDATE"] } }] ] }, take: 15, ... });
// :180-181
else text = typeof after.invoiceRef === "string" ? `Factura ${after.invoiceRef} registrada` : "Actualizada";
if (typeof after.note === "string" && after.note) text += ` · ${after.note}`;
```

**Escenario.** Un usuario con rol SUPERVISOR, que en Operaciones solo ve sus OT, abre el Dashboard y ve los números, cambios de estado, notas y facturas de las OT de otros supervisores, con el nombre de quien hizo cada cambio. Los enlaces llevan a páginas que sí aplican el alcance, así que no accede al detalle.

**Impacto.** Fuga menor de información entre obras y de datos de facturación.

**Corrección recomendada.** Pasar `scope` a `loadActivity` y filtrar `entityId` por las OT del alcance; mostrar el texto de factura solo con `billing:VIEW`.

**Confianza.** Alta.

---

### ADM-08 — El calendario avisa solo del impacto en borradores (QA, Baja)

**Descripción.** El servicio del calendario afirma que «editar aquí nunca altera lo firmado» y calcula el impacto únicamente sobre cotizaciones en borrador. Pero el cronograma de las órdenes de trabajo y el tareo leen el calendario vigente, no el congelado en la cotización.

**Evidencia.**

```ts
// src/server/masters/calendar.service.ts:30-33 — solo cotizaciones no bloqueadas
const quotes = await tx.projectQuote.findMany({ where: { calendarId, isLocked: false, startDate: { not: null }, endDate: { not: null } }, ... });
// src/server/operations/schedule.service.ts:36-41 — la OT usa el calendario vivo
const id = wo?.calendarId ?? wo?.quote?.calendarId ?? null;
const cal = (id ? await db.workCalendar.findUnique({ where: { id }, include: { holidays: ... } }) : null) ?? (await db.workCalendar.findFirst({ where: { isDefault: true }, ... }));
// src/server/hr/hr.service.ts:190-192 — el tareo clasifica horas de feriado con el calendario de la OT o el predeterminado
```

**Escenario.** Con una OT en ejecución, alguien agrega un feriado o cambia los días no laborables del calendario «Obra Lun–Sáb». El mensaje dice que no cambia ningún borrador. La siguiente reprogramación de la OT desplaza fechas de fin y, desde ese día, las horas registradas en esa fecha pasan a «feriado» en el tareo. Si se cambia el calendario predeterminado, cambia también la base del tareo sin OT.

**Impacto.** Cambios de fechas y de clasificación de horas no anunciados a quien edita el maestro.

**Corrección recomendada.** Incluir en `draftImpact` las OT abiertas que usan el calendario y mencionarlas en el mensaje; corregir el comentario del servicio; valorar congelar el calendario en la OT al fijar la línea base.

**Confianza.** Alta en que el aviso omite las OT; media en el efecto concreto sobre cada pantalla (no se leyó completo `schedule.service.ts`).

---

### ADM-09 — Protección del último administrador: carrera y hueco en el script (QA, Baja)

**Descripción.** (a) En la web, la comprobación «¿es el último administrador activo?» cuenta filas dentro de una transacción con el aislamiento por defecto, sin bloquear. (b) En la consola, `users.ts roles` reemplaza los roles sin esa comprobación, y su mensaje final es incorrecto.

**Evidencia.**

```ts
// src/server/admin/users.service.ts:97-102
const isAdmin = await tx.userRole.count({ where: { userId, role: { code: "ADMIN" }, user: { isActive: true } } });
const others = await tx.user.count({ where: { isActive: true, id: { not: userId }, roles: { some: { role: { code: "ADMIN" } } } } });
return others === 0;
// scripts/users.ts:80-88
case "roles": { ... prisma.userRole.deleteMany({ where: { userId: user.id } }), prisma.userRole.createMany(...)
  console.log(`... Aplican desde su próximo inicio de sesión.`);
```

`getCurrentUser` lee los roles en cada petición (`rbac.ts:28-43`), así que aplican de inmediato, no «desde su próximo inicio de sesión».

**Escenario.** (a) Con exactamente dos administradores, cada uno desactiva al otro (o le quita el rol) a la vez; ambas transacciones ven «queda otro» y confirman: el sistema queda sin administrador activo. (b) `npm run users -- roles admin@empresa COMERCIAL` sobre el único administrador deja el ERP sin administrador sin ningún aviso.

**Impacto.** Bloqueo de la administración, recuperable desde la consola con `users.ts`.

**Corrección recomendada.** Tomar un bloqueo antes de contar (`SELECT … FOR UPDATE` sobre los usuarios con rol ADMIN, o `pg_advisory_xact_lock`); replicar la comprobación en el comando `roles`; corregir el mensaje.

**Confianza.** Alta para (b); media para (a) (no reproducido con concurrencia real).

---

### ADM-10 — Entradas que terminan en error 500 (QA, Baja)

**Descripción.** Varias entradas previsibles no se convierten en un mensaje de negocio: la excepción se relanza y el usuario recibe el aviso genérico de `useAction` o una página de error.

**Evidencia y escenario.**

1. Biblioteca, archivo de 1 a 3 bytes con extensión `.doc`, `.xls` o `.png`: `head.readUInt32BE(0)` lanza `RangeError` (`library.service.ts:56` y `:58`); `toFailure` y `actionError` lo relanzan.
2. `GET /api/biblioteca/%25E0`: Next ya entrega el parámetro decodificado (`%E0`) y `decodeURIComponent(code)` lanza `URIError` (`api/biblioteca/[code]/route.ts:13`; el mismo patrón en `biblioteca/[code]/page.tsx:26`).
3. Guardar un recurso con `unitId`, `suggestedSupplierId` o `supplierId` que no existen (borrados por otro usuario entre abrir y guardar): la violación de llave foránea es `P2003` y el `catch` solo trata `P2002` (`resources.service.ts:221-224`).
4. Márgenes: el esquema no acota el máximo de `minCost` / `maxCost` (`validation/resources.ts:114-115`) y la columna es `Decimal(18,4)` (`schema.prisma:851-852`); un tope de 1e15 provoca desbordamiento numérico en PostgreSQL dentro de `saveMarginTiers`.
5. Altas simultáneas con el mismo código de biblioteca o nombre de calendario: la comprobación previa pasa en ambas y la segunda falla con `P2002` sin tratar (`library.service.ts:74` fuera de la transacción; `calendar.service.ts:76-85`).

**Impacto.** Mensajes genéricos y ruido en el registro del servidor; ninguno pierde datos (las transacciones se deshacen y el archivo subido se limpia).

**Corrección recomendada.** Comprobar `bytes.length >= 8` antes de leer la firma; quitar el `decodeURIComponent` redundante o envolverlo; tratar `P2003` y `P2002` como errores de negocio; poner `.max(1e12)` a los importes de tramo.

**Confianza.** Alta (rutas leídas; no ejecutadas).

---

### ADM-11 — Sin `error.tsx`, `not-found.tsx` ni `loading.tsx` (QA, Baja)

**Descripción.** La búsqueda en `src/app` de `error.tsx`, `global-error.tsx`, `not-found.tsx` y `loading.tsx` no devuelve ningún archivo. Todas las páginas del ERP son `force-dynamic` y casi todas responden `notFound()` cuando falta un permiso.

**Escenario.** (a) Un usuario sin permiso, o con un identificador mal copiado, ve la página 404 por defecto de Next, en inglés y sin indicar que es un problema de permisos. (b) Cualquier excepción no controlada en una página (por ejemplo, las de ADM-10 o una caída de la base) muestra la pantalla de error por defecto, sin botón de reintento ni vuelta al menú. (c) Páginas con consultas pesadas (listado de recursos, dashboard) no muestran ningún indicador mientras cargan.

**Corrección recomendada.** Añadir `src/app/(erp)/not-found.tsx` (mensaje «no existe o no tiene permiso» y enlace al Dashboard), `src/app/(erp)/error.tsx` con reintento, `src/app/global-error.tsx` y un `loading.tsx` genérico en `(erp)`.

**Confianza.** Alta.

---

### ADM-12 — Herramientas de calidad: lint sin configuración, compilación con dependencia de red, áreas sin pruebas (QA, Baja)

**Evidencia.**

- `package.json:11` define `"lint": "next lint"`, pero en la raíz no hay `.eslintrc*` ni `eslint.config.*` y `package.json` no tiene `eslintConfig`. Sin configuración, `next lint` pide elegirla de forma interactiva, así que no sirve como control automático. Los 17 comentarios `eslint-disable` del código hacen referencia a reglas que nadie evalúa.
- `src/app/layout.tsx:3-6` usa `next/font/google` (`Inter`). `next build` descarga la fuente de Google en el momento de compilar; en el servidor autocontenido que describen los scripts (`D:\Sat\Sat`, PostgreSQL local, sin dependencia externa) una compilación sin salida a internet falla.
- `vitest.config.ts` solo incluye `src/**/*.test.ts`. No hay ninguna prueba para `users.service.ts`, `parties.service.ts`, `resources.service.ts`, `margins.service.ts`, `calendar.service.ts`, `library.service.ts`, `dashboard.queries.ts` ni para los scripts. Las ramas de más riesgo sin cobertura: borrado forzado de usuario, último administrador, reprecio masivo por cambio de márgenes y REMYPE, reemplazo de documentos de biblioteca.

**Aspecto positivo.** `tsconfig.json` tiene `strict` y `noUncheckedIndexedAccess`; no hay ningún `any` explícito, `@ts-ignore` ni `@ts-expect-error` en `src`, `scripts` ni `prisma`.

**Corrección recomendada.** Añadir `eslint.config.mjs` con `next/core-web-vitals`; usar `next/font/local` con la fuente dentro del repositorio; pruebas de integración de los servicios contra una base desechable.

**Confianza.** Alta en la ausencia de archivos; media en el fallo de compilación sin red (no se compiló).

---

### ADM-13 — Respaldo y restauración sin verificación (QA, Baja)

Complementa H-05 (que cubre la omisión de `storage`).

**Evidencia.**

```js
// scripts/backup.mjs:42 — «está en marcha» se deduce de un texto de la salida de db.mjs
const isRunning = () => /En marcha/.test(db("status").stdout ?? "");
// :89-96 — copia; :98-104 — el manifiesto cuenta lo copiado, no lo compara con el origen
// :146-153 — la restauración copia sin leer manifest.json
```

**Escenarios.**

1. Si `db.mjs status` falla (por ejemplo, `ERP_PG_BIN` no apunta a `pg_ctl` o PostgreSQL corre como servicio de Windows fuera de este script), `db.mjs` termina con error y sin el texto «En marcha»; `backup.mjs` interpreta «detenido» y copia `db_data` con el servidor escribiendo. El resultado es una copia en caliente inconsistente que el script declara «Listo».
2. El manifiesto registra archivos y bytes del destino, pero nunca se comparan con el origen; una copia truncada (disco lleno a mitad) lanza excepción, pero una carpeta de respaldo manipulada o incompleta después se restaura sin aviso porque `restore` solo comprueba que exista `db_data/PG_VERSION`.
3. Ninguno de los dos comandos comprueba que la aplicación esté detenida; solo lo pide el comentario de cabecera.

**Corrección recomendada.** Comprobar el estado con el código de salida de `pg_ctl status` y abortar si no se puede determinar; comparar conteo y tamaño (o huellas) origen-destino al respaldar; en `restore`, validar contra `manifest.json` antes de renombrar nada; tras restaurar, arrancar y ejecutar una consulta de comprobación.

**Confianza.** Media (lógica leída; no ejecutado).

---

### ADM-14 — Scripts de carga: atomicidad, autoría y datos demo sobre registros reales (QA, Baja)

**Evidencia y escenario.**

1. `scripts/import-apu.ts:305-323`: con `--aplicar` crea unidades, cambia el margen de materiales a FACTOR_UNICO y los parámetros REMYPE (lo que reprecia todo el catálogo) y después guarda los recursos uno a uno, cada paso en su propia transacción. Si falla a mitad, la base queda con parámetros nuevos y catálogo a medias. Volver a ejecutarlo lo completa, pero mientras tanto los precios vigentes son una mezcla.
2. `:277`: `resourceInputSchema.parse(...)` se aplica a todas las filas antes de la vista previa; una sola fila fuera de rango (precio negativo, nombre de más de 200 caracteres) aborta con el volcado JSON de zod, sin decir qué fila ni qué código.
3. `:125-131`: la bitácora atribuye la importación al primer administrador activo por fecha de alta, aunque no sea quien ejecuta el script, y sin marca de origen (`scripts/users.ts` sí añade `via`).
4. `prisma/seed-field.ts:124-131` (lo usan `db:seed` y `db:seed-campo`, este último descrito como «para una instalación existente»): asigna `supervisor@sat.local` a la primera OT real abierta sin supervisor y le crea una cuadrilla con personal demo. Combinado con A1-03 (cuentas demo con contraseña compartida), da a esa cuenta acceso de escritura a los partes de una obra real.

**Corrección recomendada.** Envolver la importación en una sola transacción o, al menos, validar todo antes y aplicar parámetros al final; informar código y campo de la fila inválida; registrar `via: "scripts/import-apu.ts"` y el usuario del sistema; en `seed-field`, no tocar OT que no sean demo.

**Confianza.** Alta (código leído; no ejecutado).

---

### ADM-15 — `formula-eval.ts`: divergencias latentes con Excel (QA, Baja)

**Descripción.** El evaluador escribe el resultado en caché de cada fórmula del libro SAT (`fillResults`) y sirve de control frente al motor. Con las fórmulas que hoy generan los libros funciona (las pruebas lo confirman), pero tiene comportamientos que no son los de Excel y que una fórmula nueva podría activar sin que ninguna prueba falle, porque generador y auditor comparten el mismo evaluador.

**Evidencia.**

1. Comilla sin cerrar: bucle infinito.
   ```ts
   // src/lib/export/formula-eval.ts:68-72
   if (ch === '"') {
     const end = src.indexOf('"', i + 1);      // -1 si no hay cierre
     out.push({ k: "str", v: src.slice(i + 1, end) });
     i = end + 1;                               // vuelve a 0: el while no termina y `out` crece sin límite
   ```
   Hoy no es alcanzable con datos de usuario: el único texto libre incrustado (ADM-04) sustituye las comillas. Tampoco admite la comilla doble escapada (`""`) dentro de un literal.
2. Texto vacío en aritmética: `num("")` devuelve 0 (`:191`); en Excel `""+1` es `#VALUE!`. Los libros actuales lo evitan con `N(...)` e `IF(...="","",...)`.
3. Criterios de `SUMIFS` / `COUNTIFS` y `MATCH` sin comodines (`*`, `?`, `~`) (`matcher`, `:111-133`; `MATCH`, `:294-309`), a diferencia de Excel (ver ADM-05).
4. `compareValues` trata los booleanos como números (`:105-106`); en Excel un booleano es mayor que cualquier número o texto.
5. `IF` evalúa las dos ramas antes de elegir (`:266-270`, argumentos ya calculados): una referencia circular en la rama no tomada lanza excepción donde Excel no la tendría.

**Impacto.** Ninguno con los libros actuales. Riesgo de que un cambio futuro produzca resultados en caché distintos de los que Excel recalcula, o de que el servidor se quede bloqueado en la exportación.

**Corrección recomendada.** Lanzar error si `end < 0` y aceptar `""`; devolver `#VALUE!` para texto vacío en aritmética; implementar comodines o rechazar criterios que los contengan; añadir a las pruebas una comparación contra un libro recalculado por Excel o LibreOffice.

**Confianza.** Alta (lectura completa del archivo).

---

### ADM-16 — Validaciones laxas en maestros (QA, Baja)

**Evidencia.**

1. `src/lib/masters/ruc.ts:10`: `normalizeRuc` elimina todo lo que no sea dígito, y el esquema valida después del filtro (`validation/parties.ts:23-26`). `"Tel. 2060 0000 005 anexo"` se acepta como RUC `20600000005` si el dígito verificador cuadra. Para un campo que identifica legalmente al cliente conviene rechazar letras.
2. `src/server/masters/resources.service.ts:41-46` y fichas de material / subcontrato: el identificador de proveedor se guarda sin comprobar que exista ni que esté activo (el listado de la ficha sí filtra activos, `resources.queries.ts:175`, pero el servidor no). Un proveedor desactivado mientras la ficha estaba abierta queda como proveedor sugerido.
3. Concurrencia optimista opcional: `if (input.expectedUpdatedAt && ...)` (`resources.service.ts:65`, `parties.service.ts:49` y `:188`). Si el cliente envía `null`, la comprobación se omite y se sobrescribe el cambio de otro usuario. Los contactos, calendarios y feriados no tienen comprobación alguna.
4. `setClientActiveAction`, `setSupplierActiveAction`, `setResourceActiveAction` usan `input.active === true` (`maestros/actions.ts:53`, `:189`, `:226`): cualquier valor que no sea el booleano `true` desactiva el registro en lugar de rechazarse.
5. No se impide crear dos recursos con el mismo nombre en una categoría (ver efecto en ADM-05), ni se avisa al desactivar un recurso con stock o reservas activas (`setResourceActive`, `resources.service.ts:229-243`).

**Dígito verificador del RUC.** Comprobado: `(11 - suma % 11) % 10` reproduce la regla de SUNAT (resto 10 → 0, resto 11 → 1) y los prefijos 10, 15, 16, 17 y 20 son los correctos. El RUC duplicado se controla con consulta previa y con la restricción única.

**Corrección recomendada.** Aceptar solo dígitos, espacios y guiones en el RUC; validar proveedor existente y activo al guardar; hacer obligatorio `expectedUpdatedAt` al editar; validar `active` con `z.boolean()`.

**Confianza.** Alta.

---

## 4. Respuesta a los puntos pedidos expresamente

| Punto | Resultado |
|---|---|
| Permisos incorrectos además de A1-11 | ADM-06 (reemplazo en biblioteca con CREATE) y ADM-07 (actividad del dashboard). La exportación Word (`api/export/docx`) pide `quote:VIEW` y la Excel `quote:EXPORT`; es coherente con que el Word lleva solo precios de venta, igual que la vista del FCC. |
| Dashboard o navegación que filtren cifras o enlaces | Ver ADM-07. Los indicadores, el embudo y las alertas se arman solo con el permiso correspondiente; el menú se filtra en el servidor (`navKeys`). |
| Último administrador y autodesactivación | Protegido en la web para quitar rol, desactivar y eliminar, y para la propia cuenta. Huecos: ADM-09. |
| Duplicados de correo por mayúsculas | Sin hallazgo: alta web, script, semilla y login normalizan a minúsculas (y la web recorta espacios). |
| Aleatoriedad de contraseñas | Sin `Math.random`: `crypto.getRandomValues` en el navegador y `randomBytes` en el script. Observación menor: `all[b % all.length]` con 56 símbolos tiene un sesgo de módulo (32 símbolos salen con probabilidad 5/256 y 24 con 4/256); la pérdida de entropía en 16 caracteres es despreciable. |
| Borrado de maestros referenciados | Sin hallazgo: recursos no se borran (solo se desactivan); cliente, contacto, proveedor y calendario comprueban uso antes de borrar y las llaves foráneas relevantes son `Restrict` o `SetNull`. El único borrado físico con reasignación es el de usuarios (ya en A1-06 y H-08). |
| Inyección XML o de fórmulas en DOCX / XLSX | Sin hallazgo de inyección. Comprobado con un script aislado: `docx` 9.15 y `exceljs` 4.4 eliminan los caracteres de control y escapan `<>&`; las cadenas que empiezan por `=` o `@` se guardan como texto (`t="s"`); los nombres de hoja son constantes. El único texto de usuario dentro de una fórmula es ADM-04 (rompe el archivo, no inyecta). |
| Scripts destructivos sin confirmación | ADM-02, ADM-03, ADM-14. La restauración sí exige `--confirmar` y no borra (renombra). |
| Secretos en registros | Sin hallazgo: los scripts filtran la cadena de conexión de los mensajes; las contraseñas temporales se muestran una vez por diseño; no se imprime `.env`. |
| Fuga de errores detallados | Sin hallazgo: `actionError` / `toFailure` solo devuelven errores de negocio, permiso y validación. |
| RUC / duplicados | Ver ADM-16 (dígito verificador correcto; normalización demasiado permisiva). El DNI pertenece a RR. HH., fuera de este grupo. |
| Tramos de margen | Sin hallazgo en la lógica: `validateTiers` exige inicio en 0, contigüidad exacta, último tramo abierto y factor entre 1 y 5; 22 pruebas en verde. Falta la cota superior de importes (ADM-10, punto 4). |
| Calendario y feriados | Restricción única por calendario y fecha, validación de fecha real y rango de años; feriados de Perú correctos para la normativa vigente (16 por año). Ver ADM-08. |
| Paginación y filtros | Los listados de maestros no paginan: cargan la tabla completa, filtran en memoria y recursos corta a 300 con aviso (`resources.queries.ts:24-53`). Aceptable con el volumen actual; no escala. No hay tabla de datos genérica compartida (TanStack Table solo se usa en el editor de presupuesto, fuera de este grupo). |
| Estados de carga y error | ADM-11. |
| Totales de documentos | Word: usa los totales del motor, muestra el descuento en negativo y no falla con presupuesto vacío (lectura de `word-generator.ts`). Los saltos de línea de las condiciones comerciales se pierden en la tabla del Word (un `TextRun` no convierte `\n` en salto): defecto cosmético. Excel SAT: ADM-04 y ADM-05. |

---

## 5. Revisado sin hallazgos

- **Acciones de usuarios.** Las cinco exigen `requireRole("ADMIN")`; esquemas zod cerrados; roles resueltos contra la tabla; la política de contraseñas se aplica en servidor en alta y restablecimiento.
- **Acciones de Maestros.** Cada una exige permiso antes de escribir: recursos (`resource` CREATE / UPDATE), calendario, márgenes y REMYPE (`settings:UPDATE`), clientes (`quote`), proveedores (`purchase_order`). Lo incoherente de eliminar con CREATE ya está en A1-11.
- **Precio de recursos.** El costo base y el precio APU los calcula el servidor con el mismo motor que la ficha; nunca se aceptan del cliente; cada cambio deja historial de precios y auditoría; el código y la categoría son inmutables; la unidad no cambia si el recurso está en uso.
- **Reprecio masivo** (`margins.service.ts`): una transacción por operación, con historial por recurso y auditoría; los materiales con factor propio y los subcontratos se excluyen correctamente.
- **Cambio de RUC.** Bloqueado para clientes con cotizaciones emitidas y proveedores con compras.
- **Almacenamiento de biblioteca y logo.** Clave generada en servidor, extensión por lista blanca, firma comprobada, huella verificada al servir, limpieza del archivo si la transacción falla.
- **Route handlers del grupo.** Todos exigen sesión; logo, documentos y Word exigen `quote:VIEW`; Excel `quote:EXPORT`; manual técnico `settings:VIEW`; documentos obsoletos de biblioteca solo con `library:UPDATE`. Cabeceras de descarga correctas (ya revisadas en el informe 2).
- **Página de usuarios y layout de Maestros.** Guardas propias en cada página (no dependen solo del layout).
- **`scripts/db.mjs`.** `spawnSync` sin shell, PostgreSQL solo en `localhost`.
- **`scripts/permissions.ts` y `seed-accesos.ts`.** Hacen lo que documentan; `seed-accesos` usa el modo `add` y no imprime contraseñas (el riesgo de las cuentas demo es A1-03).
- **Triggers frente a `limpiar-pruebas.ts`.** Los nombres de tabla usados por el script coinciden con los `@@map` del esquema; los triggers de línea base solo actúan en `UPDATE`, así que el borrado no los necesita desactivados.
- **UI compartida leída.** `Modal` usa `<dialog>` nativo con `aria-labelledby`, Esc controlado y bloqueo mientras guarda; `Toast` y `ActionMessage` usan `role="status"` / `role="alert"`; los botones de icono de la tabla de usuarios llevan `aria-label`; la navegación marca `aria-current`.
- **Pruebas del área.** 15 archivos, 124 pruebas, todas pasan (`npx vitest run src/lib/masters src/lib/validation src/lib/export src/lib/library src/lib/ui src/components/masters src/server/documents`).

---

## 6. No cubierto

- **Ejecución real.** Ningún hallazgo se reprodujo contra la aplicación, la base de datos ni Excel. ADM-04 y la sospecha de ADM-05 son los que más ganarían con abrir el archivo en Excel; ADM-09 (a) con una prueba de concurrencia.
- **Exportadores no leídos línea a línea:** `excel-generator.ts` (formato S10), `sat-workbook-data.ts`, `schedule-xlsx.ts`, `tareo-xlsx.ts`, `xlsx-chart.ts` (ya leído por el informe 2), `manual-generator.ts`, `procedure-docx.ts`, `safety-file-docx.ts`, `daily-report-docx.ts`, y de `sat-workbook.ts` todo lo que no son fórmulas, bloque APU, condiciones y verificación. Solo se comprobó que sus pruebas pasan y que no interpolan texto de usuario en fórmulas ni en nombres de hoja. No se evaluó el comportamiento con presupuestos vacíos o muy largos en estos generadores.
- **PDF:** `src/server/documents/fcc-pdf.ts`, `daily-report-pdf.ts`, `fcc.data.ts`, `fcc.queries.ts`, `pdf/**` (fuera del encargo o ya cubiertos por el informe 2).
- **Contenido estático:** `src/lib/manuals/**`, `src/lib/library/procedures.ts`, `src/lib/ui/help-texts.ts` (textos; no se revisó su exactitud).
- **Componentes cliente no leídos:** `src/components/masters/**` (`resource-editor.tsx`, `client-editor.tsx`, `supplier-editor.tsx`, `calendar-workspace.tsx`, `margins-editor.tsx`, `pricing-settings.tsx`, `number-field.tsx`, `form-parts.tsx`), `library-upload.tsx`, `pipeline-board.tsx`, el resto de `src/components/ui/**` y `users-admin.tsx` a partir de la línea 140. No se evaluó la pérdida de datos del formulario tras un error, la accesibilidad de cada formulario ni la conversión porcentaje ↔ factor en pantalla.
- **JSX completo** de las páginas de Maestros, Biblioteca, Ayuda y Dashboard: solo guardas y parámetros.
- **`src/server/ssoma/ssoma.queries.ts` (`ssomaDashboardCard`)** y `operations.queries.ts` (`workOrderSummaries`): no se comprobó su alcance por supervisor.
- **`prisma/sql/quote_lock_triggers.sql` y el cuerpo de las migraciones:** solo inventario de triggers y llaves foráneas.
- **Typecheck y lint:** no se ejecutó `tsc` (escribe `tsconfig.tsbuildinfo` en el proyecto) ni `next lint`.
- **Estado real de la base y de `.env`:** no consultados.
