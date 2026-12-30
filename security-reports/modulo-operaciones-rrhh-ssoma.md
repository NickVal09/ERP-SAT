# Auditoría QA + seguridad — Módulo Operaciones, RR. HH. y SSOMA

Fecha: 2026-11-11 · Revisión de solo lectura (sin tocar la base de datos, sin levantar el servidor, sin red).
Complementa a `agente-1-autenticacion-autorizacion.md` (A1-xx) y `agente-2-datos-archivos-configuracion.md` (H-xx); lo ya reportado allí no se repite, solo se referencia.

Matriz de roles usada para valorar el impacto: `prisma/seed-rbac.ts:13-63`.

---

## 1. Alcance

### Leído de extremo a extremo

- Acciones: `src/app/(erp)/operaciones/actions.ts`, `rrhh/actions.ts`, `rrhh/personal/importar/actions.ts`, `ssoma/actions.ts`.
- Servicios: `src/server/operations/` (`daily-log.service.ts`, `work-order.service.ts`, `schedule.service.ts`, `actuals.ts`, `daily-log-resources.ts`, `evidence.ts`, `daily-report.service.ts`, `requirements.ts`, `daily-log.queries.ts`, `schedule.queries.ts`, `operations.queries.ts`), `src/server/hr/` (`hr.service.ts`, `hr.queries.ts`, `payroll-import.service.ts`), `src/server/ssoma/` (`records.service.ts`, `gate.service.ts`, `signature.ts`, `safety-file.service.ts`, `safety-file.export.ts`).
- Librerías puras: `src/lib/operations/` (`scope.ts`, `work-order-status.ts`, `daily-log-fields.ts`, `progress.ts`, `earned-value.ts`), `src/lib/hr/` (`tareo.ts`, `payroll-import.ts`, `payroll-rules.ts`, `payroll-cost.ts`), `src/lib/ssoma/` (`access.ts`, `gate.ts`), `src/lib/engine/calendar.ts` y `schedule.ts` (motor de fechas del cronograma), validaciones `operations.ts`, `hr.ts`, `ssoma.ts`, `calendar.ts`.
- Route handlers: `api/evidencias/[photoId]`, `api/partes/[dailyLogId]/informe`, `api/export/cronograma/[workOrderId]`, `api/rrhh/tareo`, `api/rrhh/personal/plantilla`, `api/ssoma/legajo/[workOrderId]`.
- Modelos y restricciones de `prisma/schema.prisma` de estos módulos; `CHECK` / índices únicos / triggers de las migraciones `field_schedule_hr`, `ssoma_module`, `hr_payroll_import`.
- Pruebas existentes del área ejecutadas: `npx vitest run src/lib/operations src/lib/hr src/lib/ssoma` → 6 archivos, 66 pruebas, todas pasan.
- Comprobación puntual con Node: `new Date("2026-02-31T00:00:00Z")` → `2026-03-03`; `new Date("2026-13-01T00:00:00Z")` → `Invalid Date` (base de OPE-10).

### Leído solo en parte (comprobaciones de permiso / alcance, no línea a línea)

- Páginas y layouts de `operaciones/**`, `rrhh/**`, `ssoma/**` (solo guardas de permiso, parámetros de búsqueda y qué datos se pintan).
- `src/server/ssoma/ssoma.queries.ts` (firmas de funciones, filtros de alcance; `permitDetail` y `dateRange` completos).
- `src/server/operations/schedule-export.service.ts` (primeras 120 líneas), `src/lib/hr/payroll-parse.ts` (desde la línea 60).
- `src/lib/engine/labor.ts` (solo `laborCostForHours`).

### No leído

Ver sección 5.

---

## 2. Tabla resumen

| ID | Tipo | Severidad | Título | Archivo:línea |
|---|---|---|---|---|
| OPE-01 | Seguridad | Alta | Sin alcance por OT fuera del «supervisor puro»: cualquier RESIDENTE aprueba partes, cambia el estado, reprograma y se autoasigna en cualquier OT; un segundo rol anula el alcance del supervisor | `src/lib/operations/scope.ts:8-20`, `src/server/operations/daily-log.service.ts:348-366`, `work-order.service.ts:175`, `:262-278` |
| OPE-02 | Seguridad | Media | El residente puede reescribir un parte ENVIADO por el supervisor y aprobarlo él mismo (la regla «lo revisa otra persona» solo mira `reportedById`) | `src/lib/operations/daily-log-fields.ts:59-66`, `daily-log.service.ts:121`, `:366` |
| OPE-03 | Seguridad | Media | Borrado físico de partes ajenos no aprobados (incluidos ENVIADOS y sus fotos) con solo `daily_log:UPDATE`; `daily_log:DELETE` no se usa | `src/app/(erp)/operaciones/actions.ts:147`, `daily-log.service.ts:444-463` |
| OPE-04 | Seguridad | Media | RR. HH. sin separación por campo: `hr:VIEW` muestra sueldo, cuenta bancaria y CUSPP; `hr:UPDATE` (RESIDENTE, SSOMA, GERENTE_TECNICO) permite cambiar cuenta bancaria, sueldo y tarifa | `src/server/hr/hr.queries.ts:119-149`, `src/server/hr/hr.service.ts:28-99` |
| OPE-05 | QA / Seguridad | Media | Asistencia manual sin topes: hasta 72 h por día, fecha futura, colaborador cesado, se suma a las horas del parte y no tiene unicidad | `src/lib/validation/hr.ts:79-88`, `src/server/hr/hr.service.ts:187-216` |
| OPE-06 | Seguridad | Media | Controles SSOMA regularizables a posteriori: PETAR, charla, ATS e inspección aceptan cualquier fecha pasada y la verificación del parte solo compara la fecha | `src/lib/validation/ssoma.ts:29`, `:71`, `:84`; `src/server/ssoma/gate.service.ts:31-41`; `src/lib/ssoma/gate.ts:56` |
| OPE-07 | Seguridad | Media | Firmas de trabajadores (EPP, difusión de PETS) y del ATS: imagen arbitraria aportada por quien registra, sin comprobar trazo ni reutilización | `src/server/ssoma/signature.ts:12-18`, `records.service.ts:222`, `:340`, `:408` |
| OPE-08 | QA | Media | La verificación SSOMA al aprobar usa el estado ACTUAL del trabajador: un cese posterior bloquea para siempre la aprobación de partes anteriores | `src/server/ssoma/gate.service.ts:36-50`, `src/lib/ssoma/gate.ts:72`, `daily-log.service.ts:169`, `:378-379` |
| OPE-09 | QA | Media | «Concluir» la OT deja varados los partes en BORRADOR / OBSERVADO; no hay reapertura ni anulación de OT (SUSPENDIDA / ANULADA / LIBERADA son inalcanzables) | `work-order.service.ts:190-195`, `src/server/inventory/stock.service.ts:41`, `daily-log.service.ts:103` |
| OPE-10 | QA | Media | Fechas validadas solo con expresión regular: «2026-02-31» se guarda como 3 de marzo y elude la regla de «sin fecha futura»; mes 13 o filtros libres → error 500 | `src/lib/validation/operations.ts:7`, `daily-log.service.ts:52`, `:80`; `operaciones/actions.ts:48`; `ssoma.queries.ts:285-290` |
| OPE-11 | QA | Media | Un parte APROBADO no tiene reversa y RR. HH. remite a «corregir el parte»: las horas mal aprobadas quedan en el tareo sin vía de corrección | `daily-log.service.ts:120`, `:454`; `hr.service.ts:202-203`, `:222` |
| OPE-12 | QA | Media | El cese programado no se aplica solo: pasada la fecha de cese el colaborador sigue activo, asignable y «habilitado» | `hr.service.ts:36-42`, `src/lib/hr/tareo.ts:63-78` |
| OPE-13 | QA | Media | Horas sin reglas de consistencia: 48 h por trabajador entre turno día y noche, 48 h por equipo, horas normales sin tope de jornada; el costo real de la OT ignora el recargo dominical que sí paga el tareo | `daily-log.service.ts:181-187`, `:215-218`; `src/lib/validation/operations.ts:9`; `src/lib/hr/tareo.ts:26-29` |
| OPE-14 | QA | Baja | Parte sin fecha mínima: el envío fija `actualStart` con cualquier fecha pasada y, si el parte se borra, la OT sigue «En ejecución» | `daily-log.service.ts:80`, `:323`; `work-order.service.ts:165-170` |
| OPE-15 | QA | Baja | El tareo valoriza semanas pasadas con la tarifa vigente hoy (la importación de planilla la reescribe) | `src/server/hr/hr.queries.ts:192-205`, `src/lib/hr/tareo.ts:148` |
| OPE-16 | QA | Baja | `rebaseline` e `initScheduleForExisting` no comprueban que la OT esté abierta (solo lo hace la pantalla); `replan` acepta partidas repetidas | `src/server/operations/schedule.service.ts:182`, `:211-223`, `:226-245` |
| OPE-17 | QA | Baja | Carreras sin bloqueo: borrar un parte mientras se aprueba; asignaciones duplicadas a la cuadrilla | `daily-log.service.ts:447-457`, `hr.service.ts:130-162` |
| OPE-18 | Seguridad | Baja | El permiso EXPORT no se aplica en las exportaciones; DNI y aptitud médica visibles sin `hr:VIEW` | `src/app/api/rrhh/tareo/route.ts:18`, `api/ssoma/legajo/[workOrderId]/route.ts:12`, `api/partes/[dailyLogId]/informe/route.ts:13`, `operations.queries.ts:391-422` |
| OPE-19 | Seguridad | Baja | `ssoma:CREATE` es una sola llave: Logística puede emitir y anular PETAR o registrar charlas; una inspección «No apto» retira un equipo de cualquier OT sin alcance | `records.service.ts:46-48`, `:166-183`, `:297-299` |
| OPE-20 | QA | Baja | Menores: correlativo PD/OT con año UTC, partida repetida en el avance → 500, JSON inválido → 500, validación antes de autenticar | `src/server/sequence.ts:10`, `daily-log.service.ts:284`, `operaciones/actions.ts:103-104` |

Sin hallazgos de severidad Crítica.

---

## 3. Hallazgos

### OPE-01 — Sin alcance por OT fuera del «supervisor puro» (Seguridad, Alta)

**Descripción.** La única restricción por orden de trabajo es `isFieldSupervisorOnly`: se aplica solo cuando TODOS los roles del usuario son `SUPERVISOR`. Ningún servicio compara al usuario con `workOrder.residentId`. Con la matriz por defecto, cualquier RESIDENTE (`work_order:UPDATE`, `daily_log:APPROVE`) actúa sobre cualquier OT.

**Evidencia.**

```ts
// src/lib/operations/scope.ts:8-10, 18-20
export function isFieldSupervisorOnly(roles) { return roles.length > 0 && roles.every((r) => r === FIELD_SUPERVISOR_ROLE); }
export function canAccessWorkOrder(user, wo) { return !isFieldSupervisorOnly(user.roles) || wo.supervisorId === user.id; }
```

- `reviewDailyLog` (`daily-log.service.ts:348-366`): solo comprueba `isFieldSupervisorOnly`, estado ENVIADO y que no sea el autor. No mira `wo.residentId`.
- `changeWorkOrderStatus` (`work-order.service.ts:175-207`): sin ninguna comprobación de pertenencia.
- `assignWorkOrderTeam` (`work-order.service.ts:262-290`): con `work_order:UPDATE` se cambia residente y supervisor de cualquier OT abierta; el residente puede ponerse a sí mismo.
- `replanSchedule` (`schedule.service.ts:173-208`), `assignEmployees` / `releaseAssignment` (`hr.service.ts:126`, `:170`): igual.
- Los usuarios admiten varios roles (`src/lib/validation/users.ts:18`, hasta 10): un supervisor con un segundo rol cualquiera (p. ej. SUPERVISOR + SSOMA) deja de estar acotado en listas, partes, evidencias e informes.

**Escenario.** Residente A (OT-0001) abre `/operaciones/<id de OT-0002>` (el panel solo exige `work_order:VIEW`), aprueba los partes enviados de OT-0002 —lo que genera tareo y mueve costo y Curva S—, pulsa «Concluir» y se asigna como residente.

**Impacto.** Aprobaciones con efecto en planilla y costo hechas por quien no dirige la obra; conclusión de OT ajenas (irreversible, ver OPE-09); el alcance del supervisor se pierde con una asignación de roles inocente.

**Corrección recomendada.** Función única `canManageWorkOrder(user, wo)` (ADMIN, GERENTE_TECNICO, o `residentId === user.id`) aplicada en `reviewDailyLog`, `changeWorkOrderStatus`, `replanSchedule`, crew y SSOMA. Reservar `assignWorkOrderTeam` a gerencia (`work_order:APPROVE`). Definir el alcance del supervisor por «tiene el rol SUPERVISOR y ningún rol de gestión», no por «todos sus roles».

**Confianza.** Alta (camino leído completo). La severidad depende de si la empresa quiere residentes acotados; el propio comentario del servicio habla de «el residente de la OT».

---

### OPE-02 — El residente reescribe un parte enviado y lo aprueba él mismo (Seguridad, Media)

**Descripción.** `canEditDailyLog` permite modificar el parte al residente o supervisor asignados. La edición reemplaza todo el contenido (avance, horas, materiales) pero conserva `reportedById`. La regla de segregación de `reviewDailyLog` solo compara con `reportedById`.

**Evidencia.**

```ts
// daily-log-fields.ts:65
return user.roles.includes("ADMIN") || log.reportedById === user.id || wo.supervisorId === user.id || wo.residentId === user.id;
// daily-log.service.ts:366
if (log.reportedById === user.id && !user.roles.includes("ADMIN")) throw new BusinessError("Un parte lo revisa una persona distinta de quien lo registró.");
```

En la rama de actualización (`daily-log.service.ts:292-309`) no se toca `reportedById`.

**Escenario.** El supervisor envía PD-26-0040. El residente lo abre en «Modificar», cambia horas extra y metrado, lo envía (`submit: true`, sigue ENVIADO) y lo aprueba. El informe Word/PDF muestra «Registrado por: supervisor / Aprobado por: residente» con datos que el supervisor nunca declaró. Combinado con OPE-01, un residente no asignado puede autoasignarse antes.

**Impacto.** La aprobación de dos personas es evadible; el contenido aprobado alimenta tareo (pago de horas) y valor ganado. Solo el AuditLog registra un UPDATE con contadores, no el contenido anterior.

**Corrección recomendada.** Guardar `lastEditedById` y exigir aprobador distinto de autor Y de último editor; o que el revisor solo pueda «Observar» y no editar un parte ENVIADO.

**Confianza.** Alta.

---

### OPE-03 — Borrado físico de partes ajenos con `daily_log:UPDATE` (Seguridad, Media)

**Descripción.** `deleteDailyLogAction` pide `daily_log:UPDATE` (el permiso `DELETE` existe y nadie lo usa). El servicio solo limita al supervisor puro a sus propios partes; cualquier otro rol con UPDATE borra partes de otros, incluso ENVIADOS, y sus fotos se eliminan del disco.

**Evidencia.**

```ts
// operaciones/actions.ts:147
const user = await requirePermission("daily_log", "UPDATE");
// daily-log.service.ts:454-457
if (log.status === "APROBADO") throw ...
if (isFieldSupervisorOnly(user.roles) && log.reportedById !== user.id) throw new BusinessError("Solo puede eliminar sus propios partes.");
await tx.dailyWorkLog.delete({ where: { id: dailyLogId } });
```

El rol SSOMA tiene `daily_log: VIEW,UPDATE` (`seed-rbac.ts:55`): no puede editar un parte ajeno (`canEditDailyLog`) pero sí borrarlo. La auditoría guarda solo número, fecha y estado (`:459`); las evidencias se borran (`:463`).

**Escenario.** Usuario SSOMA o residente no asignado ejecuta la acción sobre un parte ENVIADO pendiente de revisión: desaparecen avance, horas, materiales y fotografías sin posibilidad de recuperación.

**Impacto.** Pérdida irreversible de evidencia de campo y de horas aún no pasadas al tareo; borrar es más permisivo que editar.

**Corrección recomendada.** Exigir `daily_log:DELETE`; aplicar la misma regla que `canEditDailyLog`; permitir borrar solo BORRADOR (un ENVIADO se «observa»); borrado lógico o conservar el contenido en el AuditLog.

**Confianza.** Alta.

---

### OPE-04 — RR. HH. sin separación por campo (Seguridad, Media)

**Descripción.** El recurso `hr` cubre a la vez habilitaciones de campo (SCTR, EMO, cuadrilla) y datos de planilla. No hay control por campo ni al leer ni al escribir.

**Evidencia.**

- Lectura: `loadEmployee` devuelve `baseSalary`, `bankName`, `bankAccount`, `cuspp`, `pensionSystem` (`hr.queries.ts:119-149`) y la página los entrega al formulario cliente con solo `hr:VIEW` (`rrhh/personal/[employeeId]/page.tsx:20`, `:43`). `hr:VIEW` lo tienen GERENTE_TECNICO, RESIDENTE, SSOMA, FINANZAS y RRHH.
- Escritura: `saveEmployeeAction` exige `hr:UPDATE` y `saveEmployee` reemplaza toda la ficha (`hr.service.ts:44-72`), incluidas `bankAccount`, `baseSalary`, `hourlyRate`. `hr:UPDATE` lo tienen RESIDENTE, GERENTE_TECNICO y SSOMA (este último pensado para SCTR / EMO).
- El AuditLog guarda la ficha completa antes y después (`hr.service.ts:89-90`, `payroll-import.service.ts:316`, `:326`): cuenta bancaria y sueldo quedan copiados en cada edición.

**Escenario.** Un usuario SSOMA abre la ficha de un técnico para actualizar el EMO y ve su sueldo y cuenta de abono; con la misma acción puede cambiar la cuenta bancaria o la tarifa horaria que valoriza el tareo.

**Impacto.** Exposición de datos personales y salariales (Ley 29733) a roles operativos; posibilidad de desviar un abono o inflar una tarifa sin un permiso específico.

**Corrección recomendada.** Separar un recurso `payroll` (o `hr:APPROVE`) para sueldo, pensiones y banco; en `loadEmployee` omitir esos campos si falta; en `saveEmployee` ignorar esos campos si el usuario no lo tiene (conservar los valores previos). En el AuditLog registrar solo los campos cambiados y enmascarar la cuenta.

**Confianza.** Alta.

---

### OPE-05 — Asistencia manual sin topes ni conciliación (QA / Seguridad, Media)

**Descripción.** `recordAttendance` alimenta directamente el importe del tareo y valida muy poco.

**Evidencia.**

```ts
// validation/hr.ts:79-88 — cada tipo de hora hasta 24, sin suma máxima
normalHours: z.number().finite().min(0).max(24).default(0),
overtime25Hours: ...max(24), overtime35Hours: ...max(24),
```

- En domingo o feriado `attendanceHours` suma las tres (`tareo.ts:27`): hasta 72 h a factor 2.
- `hr.service.ts:199`: solo comprueba que el colaborador exista (no que esté activo ni la fecha frente a ingreso / cese); la fecha puede ser futura.
- `hr.service.ts:201-204`: el cruce con horas de parte solo se hace para ausencias; un PRESENTE manual se suma a las horas del parte aprobado del mismo día.
- `hr.service.ts:205`: «buscar y luego crear» sin índice único (`attendance_records` solo tiene índices no únicos); dos envíos simultáneos crean dos registros. Con `workOrderId` distinto se pueden apilar registros el mismo día.
- La restricción `CHECK` de la migración solo impide negativos (`field_schedule_hr/migration.sql:388`).

**Escenario.** Con `hr:UPDATE` (RESIDENTE, SSOMA, GERENTE_TECNICO, RRHH): registrar PRESENTE un domingo con 24 + 24 + 24 h para un colaborador que ya tiene 10 h por parte → 82 h ese día en el tareo y en el Excel de pago.

**Impacto.** Importe del tareo inflable o erróneo sin alarma; horas a colaboradores cesados o en fechas futuras.

**Corrección recomendada.** Refinar el esquema (suma ≤ 24, fecha ≤ hoy); validar activo e intervalo ingreso–cese; sumar con los registros existentes del día y rechazar > 24 h; índice único `(employeeId, date, source, workOrderId)` con `upsert`.

**Confianza.** Alta.

---

### OPE-06 — Controles SSOMA regularizables a posteriori (Seguridad, Media)

**Descripción.** PETAR, charla de 5 minutos, ATS e inspección pre-uso aceptan cualquier fecha (solo formato). La verificación que bloquea el envío y la aprobación del parte busca registros con `workDate` / `talkDate` igual a la fecha del parte, sin mirar cuándo se crearon o firmaron.

**Evidencia.**

- `validation/ssoma.ts:29` (`workDate: isoDate`), `:71` (`talkDate`), `:84` (`inspectedOn`); en `createPermit`, `saveTalk`, `createAts`, `createInspection` no hay comparación con `todayInLima()`.
- `gate.service.ts:31-41`: charla por `(workOrderId, talkDate, shift)`, permisos por `workDate: day(a.logDate)`; `gate.ts:56`: vale AUTORIZADO o CERRADO. `authorizedAt` no interviene.
- `saveTalk` (`records.service.ts:240-252`) actualiza tema y asistentes de una charla existente aunque el parte de ese día ya esté APROBADO (la sincronización `:254-257` excluye los aprobados, así que charla y parte quedan distintos).

**Escenario.** El lunes se quiere enviar el parte del jueves anterior con una partida de trabajo en altura. Se emite hoy un PETAR con fecha del jueves, se firma hoy y el parte pasa la verificación; lo mismo con la charla.

**Impacto.** El control deja de probar que el permiso existía antes del trabajo, que es su único fin; el registro queda con apariencia de cumplimiento.

**Corrección recomendada.** PETAR: `workDate ≥ hoy` al emitir y exigir en la verificación `authorizedAt` ≤ fin del día del trabajo. Charla / ATS: ventana corta (hoy o ayer) o marca visible «registro extemporáneo» que requiera `ssoma:APPROVE`. Bloquear `saveTalk` si ya hay parte APROBADO de esa fecha y turno.

**Confianza.** Alta.

---

### OPE-07 — Firmas de trabajadores y de ATS sin vínculo con quien firma (Seguridad, Media)

Complementa A1-07 (doble firma del PETAR), que no se repite.

**Descripción.** La «firma» es un PNG enviado por el usuario que registra. El servidor solo valida la cabecera PNG y el tamaño.

**Evidencia.**

```ts
// signature.ts:12-18
const png = Buffer.from(b64, "base64");
if (png.length < 300 || !png.subarray(0, 8).equals(PNG_MAGIC)) throw ...
if (png.length > MAX_BYTES) throw ...
```

- No se decodifica la imagen: un lienzo en blanco de más de 300 bytes pasa, pese al comentario «valida que sea un PNG con trazo».
- Se guarda `sha256` (`signature.ts:35`) pero nunca se compara: la misma imagen sirve para los 60 trabajadores de una difusión (`records.service.ts:398-409`) o para cualquier entrega de EPP (`:340`).
- En EPP y difusión el firmante se fija por `employeeId` elegido por el registrador; en el ATS `signerName` es texto libre con rol SUPERVISOR (`:222`) y solo `userId` indica quién lo envió.

**Escenario.** Un usuario con `ssoma:CREATE` (o solo `library:CREATE` en la difusión, `records.service.ts:380`) llama a `createAcksAction` con 60 `employeeId` y el mismo PNG: quedan 60 «firmas de conocimiento» del PETS que el legajo presenta como cumplimiento.

**Impacto.** Registros de EPP y difusión de procedimientos sin valor probatorio ante una inspección o un accidente.

**Corrección recomendada.** Rechazar imágenes sin trazo (decodificar y contar píxeles no transparentes) y hashes repetidos dentro del mismo registro y por instructor; mostrar en el registro «capturada por <usuario> el <fecha>»; a medio plazo, confirmación del propio trabajador (PIN o DNI).

**Confianza.** Alta sobre el código; el nivel de exigencia es decisión del negocio.

---

### OPE-08 — La verificación SSOMA usa el estado actual del trabajador (QA, Media)

**Descripción.** Al aprobar se repite la verificación con la ficha de hoy, incluido `isActive`, aunque el parte sea de una fecha en que el trabajador estaba activo.

**Evidencia.**

```ts
// gate.service.ts:45-50
workers: employees.map((e) => ({ ..., isActive: e.isActive, sctrExpiry: ..., emoExpiry: ..., emoResult: e.emoResult })),
// gate.ts:72 → fieldFitness(...isActive...) → tareo.ts:66: if (e.isActive === false) blocks.push("Colaborador cesado");
// daily-log.service.ts:378-379
if (gate && !gate.ok) throw new BusinessError(`No se puede aprobar el parte — verificación SSOMA: ...`);
```

`saveDailyLog` también rechaza al cesado al editar (`:169`).

**Escenario.** El viernes un técnico cesa (ficha o importación de planilla, que además libera sus asignaciones). El lunes el residente intenta aprobar los partes de la semana anterior: «SCTR y EMO del personal: …: Colaborador cesado». Para aprobar hay que quitar al trabajador del parte (sus horas no llegan al tareo) o reactivarlo. Si además la OT ya se concluyó, el parte no se puede editar (OPE-09) y queda bloqueado. Lo mismo ocurre si su EMO pasa hoy a «No apto».

**Impacto.** Horas trabajadas que no se pueden formalizar; presión para falsear la ficha.

**Corrección recomendada.** En la verificación de un parte, evaluar el cese con `terminationDate` frente a `logDate` (no `isActive`), y conservar en el parte la habilitación comprobada al enviar.

**Confianza.** Alta.

---

### OPE-09 — «Concluir» deja partes varados; no hay reapertura ni anulación (QA, Media)

**Evidencia.**

- `changeWorkOrderStatus` CONCLUIR (`work-order.service.ts:190-195`) solo exige estado EN_EJECUCION y fecha ≥ inicio real. No cuenta partes pendientes ni valida que la fecha no sea futura ni anterior al último parte.
- `saveDailyLog` rechaza toda OT fuera de `OPEN_WORK_ORDER = ["PLANIFICADA","LIBERADA","EN_EJECUCION"]` (`stock.service.ts:41`, `daily-log.service.ts:103`); `reviewDailyLog` solo admite ENVIADO (`:365`).
- No existe ninguna transición de TERMINADA a EN_EJECUCION, ni código que ponga una OT en SUSPENDIDA, ANULADA o LIBERADA (búsqueda en `src/server`: solo aparecen en listas de estados).

**Escenario.** Con un parte OBSERVADO pendiente de corrección, alguien pulsa «Concluir». El supervisor ya no puede corregirlo ni reenviarlo, el residente no puede aprobarlo: solo cabe borrarlo. El avance y las horas de ese día se pierden. Una OT generada por error no se puede anular y sus reservas de stock solo se liberan pasando por Iniciar → Concluir → Cerrar.

**Impacto.** Pérdida de avance y tareo por un clic sin retorno; estados del enum sin uso que la interfaz y RR. HH. (`hr.service.ts:22`) sí contemplan.

**Corrección recomendada.** Bloquear (o advertir con confirmación) CONCLUIR si hay partes en BORRADOR, OBSERVADO o ENVIADO; permitir corregir y reenviar partes OBSERVADOS en TERMINADA; añadir «Reabrir» (APPROVE) y «Anular» con liberación de reservas; acotar la fecha de término a [último parte, hoy].

**Confianza.** Alta.

---

### OPE-10 — Fechas validadas solo con expresión regular (QA, Media)

**Evidencia.** `isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)` en `validation/operations.ts:7`, `hr.ts` (línea 8), `ssoma.ts` (línea 7) y en los esquemas locales de `operaciones/actions.ts:48`, `:177`. Solo `validation/calendar.ts:5-12` valida fecha real. Después se convierte con `new Date(`${iso}T00:00:00Z`)`.

Comprobado con Node: `"2026-02-31"` → 2026-03-03; `"2026-13-01"` → `Invalid Date`.

- Parte diario: la regla de fecha futura compara cadenas (`daily-log.service.ts:80`: `input.logDate > todayInLima()`). El 1 de marzo, `"2026-02-31"` < `"2026-03-01"` pasa, y se guarda `day("2026-02-31")` = 3 de marzo: un parte con fecha futura, que además activa `startWorkOrderTx` con esa fecha (`:323`). La carpeta de evidencias se crea con el texto «2026-02-31» (`evidence.ts`, `evidenceKey`).
- Mes o día imposibles (`2026-13-01`, `2026-00-10`): `Invalid Date` llega a Prisma y la acción lanza una excepción no controlada (500) en vez de un mensaje.
- Mismo patrón en PETAR, charla, ATS, asistencia, asignaciones, fecha de término de la OT y factura.
- Filtros de lista: `permitList` / `atsList` pasan `desde`, `hasta` y `estado` de la URL sin validar a `day()` y al enum (`ssoma.queries.ts:285-297`, `ssoma/petar/page.tsx:21`, `ssoma/ats/page.tsx:18`) → 500 con `?desde=x`.

**Impacto.** Evasión puntual de la regla de fecha futura y errores 500 por entrada inválida.

**Corrección recomendada.** Un `isoDate` compartido con el `refine` de `calendar.ts` y un rango de años razonable; validar los parámetros de búsqueda igual que en `tareo/page.tsx:24`.

**Confianza.** Alta (rollover comprobado; el resto por lectura).

---

### OPE-11 — El parte aprobado no tiene reversa (QA, Media)

**Evidencia.** Ningún servicio cambia un parte desde APROBADO (`daily-log.service.ts:120`, `:454`; búsqueda de «APROBADO» en `src/server`). Las horas generadas tienen `source: "PARTE"` y `deleteAttendance` las rechaza (`hr.service.ts:222`). `recordAttendance` responde «corrija el parte en vez de registrar una ausencia» (`:203`), acción imposible.

**Escenario.** Se aprueba un parte con 12 h en vez de 2 h extra para un técnico. No hay forma de corregir el tareo: ni editar el parte, ni borrar el registro, ni registrar una ausencia; un registro manual solo puede sumar.

**Impacto.** Errores de pago y de costo real permanentes; el mensaje al usuario es engañoso.

**Corrección recomendada.** Acción «Anular aprobación» (gerencia, con motivo) que en una transacción borre la asistencia del parte, recalcule caches y lo devuelva a OBSERVADO; corregir el texto del mensaje.

**Confianza.** Alta.

---

### OPE-12 — El cese programado no se aplica solo (QA, Media)

**Evidencia.** `saveEmployee` solo pasa a cesado si la fecha de cese ya pasó en el momento de guardar (`hr.service.ts:36-42`). No hay tarea programada ni cálculo al leer (`terminationDate` no aparece en `src/server/operations`, `src/server/ssoma`, ni en `fieldFitness`, `tareo.ts:63-78`). La importación de planilla reconoce el caso «activo con cese pasado» (`payroll-import.ts:522`).

**Escenario.** Se registra cese programado para el día 15. El día 20 el colaborador sigue `isActive = true`: aparece en candidatos de cuadrilla, pasa la verificación de habilitación y puede figurar en partes y tareo; sus asignaciones no se liberan.

**Impacto.** Personal sin vínculo laboral (y posiblemente sin SCTR efectivo) admitido en campo por el sistema.

**Corrección recomendada.** Tratar como cesado a quien tenga `terminationDate` < fecha evaluada en `fieldFitness` y en los filtros de activos, o una tarea diaria que aplique el cese y libere asignaciones.

**Confianza.** Alta.

---

### OPE-13 — Horas sin reglas de consistencia y costo dominical incoherente (QA, Media)

**Evidencia.**

- El tope de 24 h por trabajador es por parte (`daily-log.service.ts:181-187`). La unicidad del parte es por `(OT, fecha, turno)`, así que el mismo trabajador puede sumar 24 h en DIA y 24 h en NOCHE de la misma fecha, y además en otra OT. Al aprobar se crea una asistencia por parte sin sumar con las existentes (`:420-429`).
- Equipos: `operatingHours` y `standbyHours` hasta 24 cada una, sin suma máxima (`validation/operations.ts:9`, `:87`; `daily-log.service.ts:215`).
- No se exige que las horas normales no superen la jornada antes de declarar extras (24 h «normales» se costean a tarifa simple).
- El tareo paga domingo / feriado a factor 2 (`tareo.ts:26-29`, `:148`), pero el costo real de la OT se calcula con `laborCostForHours` sin fecha (`daily-log.service.ts:201-203`; `src/lib/engine/labor.ts:163-189`): el trabajo dominical entra en el costo y el CPI a tarifa normal.
- Filas genéricas heredadas (sin ficha): `headcount` hasta 500 editable por el cliente (`:164`).

**Impacto.** Tareo con días de 48 h sin aviso; costo real y CPI subestimados cuando hay trabajo en domingo o feriado.

**Corrección recomendada.** Validar horas por trabajador y fecha contra partes y asistencias existentes (todas las OT); `operación + standby ≤ 24`; normales ≤ jornada del régimen; aplicar el recargo de descanso en `cacheCost` cuando la fecha es domingo o feriado del calendario de la OT.

**Confianza.** Alta en las validaciones; media en la parte de costo (es una decisión de modelo, pero hoy las dos cifras divergen).

---

### OPE-14 — Parte sin fecha mínima e inicio de OT por envío (QA, Baja)

**Evidencia.** `saveDailyLog` solo impide fecha futura (`daily-log.service.ts:80`). Al enviar, `startWorkOrderTx(tx, wo, day(input.logDate), user)` (`:323`) pasa la OT y la cotización a EN_EJECUCION con `actualStart = logDate` (`work-order.service.ts:165-170`). `deleteDailyLog` no revierte el estado.

**Escenario.** Un supervisor envía por error un parte con fecha de 2024 en una OT planificada: la OT queda en ejecución con inicio real en 2024 (la Curva S se extiende desde ahí, `earned-value.ts:79-83`); aunque borre el parte, el estado y la fecha permanecen. Un supervisor sin `work_order:UPDATE` cambia así el estado de la OT y de la cotización.

**Corrección recomendada.** Fecha mínima (creación de la OT o inicio planificado menos un margen); recalcular `actualStart` como la menor fecha de parte enviado; al borrar el único parte, volver a PLANIFICADA.

**Confianza.** Alta.

---

### OPE-15 — El tareo valoriza el pasado con la tarifa de hoy (QA, Baja)

**Evidencia.** `loadTareo` toma `employee.hourlyRate` actual (`hr.queries.ts:192`, `:204`) y `consolidateTareo` multiplica (`tareo.ts:148`). La asistencia no guarda tarifa. La importación de planilla reescribe `hourlyRate` de todos los existentes (`payroll-import.ts:560`).

**Escenario.** Se exporta el tareo de la semana 40; en la semana 44 se importa la planilla con aumento; al reexportar la semana 40 el importe cambia.

**Corrección recomendada.** Guardar la tarifa en `AttendanceRecord` al crearla o rotular el importe como estimación con tarifa vigente.

**Confianza.** Alta.

---

### OPE-16 — Cronograma: estado cerrado no comprobado en el servidor (QA, Baja)

**Evidencia.** `replanSchedule` comprueba `isWorkOrderClosed` (`schedule.service.ts:179`), pero `rebaseline` (`:211-223`) e `initScheduleForExisting` (`:226-245`) no; la pantalla sí lo oculta (`schedule.queries.ts`, `can.rebaseline`). Una llamada directa a `rebaselineAction` crea una nueva línea base en una OT CERRADA o FACTURADA; las líneas base son inmutables por trigger, así que no se puede deshacer y la Curva S pasa a medirse contra ella.

`replanSchedule` (`:182`) valida cantidad e ids pero no duplicados: con una partida repetida y otra omitida, la omitida conserva duración y pierde sus predecesoras (`:190`) sin error.

**Corrección recomendada.** Comprobar estado en ambos servicios; exigir ids únicos en el esquema de `replan`.

**Confianza.** Alta.

---

### OPE-17 — Carreras sin bloqueo (QA, Baja)

- `deleteDailyLog` (`daily-log.service.ts:447-457`) lee el estado sin `FOR UPDATE` sobre la OT, a diferencia de guardar y revisar. Si la aprobación confirma entre la lectura y el `delete`, se borra un parte ya APROBADO (y en cascada su asistencia). Ventana pequeña.
- `assignEmployees` (`hr.service.ts:130-162`) comprueba «ya asignado» y crea sin bloqueo ni índice único en `crew_assignments`: doble envío → dos asignaciones abiertas (duplican HH planificadas en `loadCrewPlan`).
- `releaseAssignment` (`hr.service.ts:170-181`): lectura y actualización fuera de transacción; si la asignación empieza en el futuro, `endDate` queda anterior a `startDate`.

**Corrección recomendada.** `lockWorkOrder` en el borrado o `deleteMany({ id, status: { not: "APROBADO" } })` comprobando el conteo; índice único parcial de asignación abierta por (colaborador, OT).

**Confianza.** Media (verificado por lectura; no reproducido).

---

### OPE-18 — EXPORT no se aplica; DNI y aptitud médica sin `hr:VIEW` (Seguridad, Baja)

- Tareo en Excel (DNI, tarifa, importe): `api/rrhh/tareo/route.ts:18` pide `hr:VIEW`; la página lo reconoce (`rrhh/tareo/page.tsx:40`: `EXPORT || VIEW`). SSOMA (sin `hr:EXPORT`) lo descarga.
- Legajo: `api/ssoma/legajo/[workOrderId]/route.ts:12` pide `ssoma:VIEW`; SUPERVISOR y LOGISTICA no tienen `ssoma:EXPORT`.
- Informe diario Word/PDF y evidencias: basta `work_order:VIEW` sin `daily_log:VIEW` (`api/partes/[dailyLogId]/informe/route.ts:13`, `api/evidencias/[photoId]/route.ts:15`); FINANZAS obtiene el informe con DNI de la cuadrilla (`daily-log.queries.ts:121`).
- Panel de la OT: `loadCrew` (`operations.queries.ts:391-422`) entrega DNI y bloqueos «EMO: no apto» a todo `work_order:VIEW`, y la sección se pinta siempre que haya cuadrilla (`operaciones/[workOrderId]/page.tsx:209`).

Con la matriz por defecto el efecto es limitado; es la misma clase de incoherencia que A1-11.

**Corrección recomendada.** Exigir EXPORT en los tres handlers; ocultar DNI y motivo médico a quien no tenga `hr:VIEW` (mostrar solo «habilitado / no habilitado»).

**Confianza.** Alta.

---

### OPE-19 — `ssoma:CREATE` como llave única y retiro de equipos sin alcance (Seguridad, Baja)

- LOGISTICA tiene `ssoma: VIEW,CREATE` (para inspecciones). Con ello también puede emitir PETAR, registrar charlas y ATS (que desbloquean el envío de partes) y **anular un PETAR ya AUTORIZADO** por SSOMA y residente (`closePermit`, `records.service.ts:166-183`, solo pide CREATE y un motivo de 5 caracteres). No es supervisor puro, así que no tiene alcance por OT.
- `createInspection` con resultado NO_APTO pone el equipo en mantenimiento y lo desvincula de su OT (`records.service.ts:297-299`) sin comprobar que el usuario tenga acceso a esa OT y con cualquier `inspectedOn`: un supervisor de otra obra puede retirar un equipo ajeno con una inspección fechada meses atrás.
- `closePermit` no bloquea la fila (`signPermit` sí, `:142`).

**Corrección recomendada.** Anular un PETAR autorizado con `ssoma:APPROVE`; separar inspecciones (p. ej. `inventory`) del resto de registros; en `createInspection`, alcance por `currentWorkOrderId` y fecha acotada.

**Confianza.** Alta.

---

### OPE-20 — Menores (QA, Baja)

1. **Correlativo con año UTC.** `nextNumber` usa `date.getUTCFullYear()` con `new Date()` (`src/server/sequence.ts:10`): entre las 19:00 y las 24:00 del 31 de diciembre (hora de Lima) los partes y OT reciben numeración del año siguiente. El resto del módulo usa `todayInLima()`.
2. **Partida repetida en el avance.** `saveDailyLog` no agrupa `input.progress` por `wbsItemId` (`daily-log.service.ts:284`); el índice único `(dailyLogId, wbsItemId)` lanza P2002, que `toFailure` relanza → 500.
3. **JSON inválido.** `JSON.parse(raw)` en `saveDailyLogAction` (`operaciones/actions.ts:103`) lanza `SyntaxError`, que `actionError` no convierte → 500.
4. **Validación antes de autenticar.** `saveDailyLogAction` (`:103-104`) y `workOrderStatusAction` (`:59-61`) validan el cuerpo antes de `requirePermission`; un cliente sin sesión recibe mensajes de validación.
5. **Revalidación desigual.** `saveEmployeeAction` no revalida `/ssoma` (`rrhh/actions.ts:13-16`) aunque SCTR / EMO cambian el tablero SSOMA; la importación de planilla sí (`importar/actions.ts:59`).
6. **Feriados de distinto calendario.** La aprobación clasifica las horas con el calendario de la OT (`daily-log.service.ts:410-411`); la pantalla y el Excel del tareo marcan feriados con el calendario predeterminado (`hr.queries.ts:195-198`).

**Confianza.** Alta (1-5 por lectura; 6 solo afecta a la presentación).

---

## 4. Revisado sin hallazgos

- **Evidencias fotográficas** (`evidence.ts`, `api/evidencias`): tipo por firma de archivo, tamaño y dimensiones acotados, clave sin datos del cliente, `resolveKey` impide salir de la raíz, `writeFile` con `wx`, limpieza si falla la transacción, alcance del supervisor en la descarga, `nosniff`.
- **Unicidad del parte** por OT, fecha y turno: comprobación explícita más índice único, con la OT bloqueada (`daily-log.service.ts:57-62`, `:125-128`).
- **Recursos del parte**: partidas, cuadrilla, equipos y materiales se validan contra la OT en el servidor; el consumo de material no supera lo despachado al guardar ni al aprobar.
- **Mediciones**: el error porcentual se recalcula en el servidor.
- **Avance > 100 %**: permitido a propósito; el valor ganado y las HH ganadas se topan al metrado (`progress.ts:74-75`, con prueba). Solo queda como aviso «Metrado excedido».
- **Motor de cronograma** (`engine/calendar.ts`, `engine/schedule.ts`): fechas en UTC puro, sin dependencia de la zona del servidor; ciclos, autodependencias y predecesoras ajenas rechazados; pasada hacia atrás FS / SS revisada a mano y correcta. Línea base inmutable por trigger.
- **Zona horaria**: «hoy» siempre con `todayInLima()`; fechas `@db.Date` creadas a medianoche UTC; movimientos de kardex convertidos a día de Lima (salvo OPE-20.1).
- **Transiciones de la OT** INICIAR / CONCLUIR / CERRAR / facturar: con bloqueo de fila y estado origen comprobado.
- **Importación de planilla**: huella SHA-256 recalculada en el servidor, replanificación con datos frescos dentro de una transacción «todo o nada», serialización por correlativo, comparación con lo previsualizado, DNI repetidos marcados como error, permiso UPDATE exigido para actualizar. (H-02 y H-03 ya cubren el análisis del archivo.)
- **PETAR**: condiciones críticas revalidadas al firmar, casillero no reutilizable, fila bloqueada al firmar (lo demás, en A1-07).
- **Legajo / IPERC**: partidas y filas comprobadas contra la OT; OT cerrada no editable.
- **Informe diario y cronograma en Excel**: aplican el alcance del supervisor.

---

## 5. No cubierto

- Componentes cliente de los tres módulos (`src/components/operations`, `hr`, `ssoma`): no leídos; solo se confirmó qué datos reciben. No se revisó XSS ni validaciones del formulario.
- Generadores de documentos: `lib/export/daily-report-docx`, `server/documents/daily-report-pdf`, `lib/export/tareo-xlsx`, `lib/export/schedule-xlsx`, `lib/export/safety-file-docx` (inyección de fórmulas / contenido no revisada aquí; ver H-06 para el caso análogo).
- `src/lib/engine/scurve.ts` (distribución del valor planificado), `src/lib/ssoma/catalog.ts` y `safety-file.ts`, `src/lib/hr/payroll-template.ts`, `src/lib/operations/pipeline.ts` y `currency.ts`.
- `src/lib/hr/payroll-parse.ts` líneas 1-59 y el resto de `ssoma.queries.ts` y `schedule-export.service.ts`.
- Despacho de equipos y materiales a la OT (Almacén) y su relación con la inspección pre-uso: fuera de este grupo.
- Nada se ejecutó contra la base de datos: las carreras (OPE-17) y los errores 500 (OPE-10, OPE-20) se deducen de la lectura, no de una reproducción.
- **Ramas de riesgo sin pruebas automáticas**: no hay pruebas de ningún servicio (`daily-log.service`, `work-order.service`, `schedule.service`, `hr.service`, `records.service`, `gate.service`). Las 66 pruebas cubren solo funciones puras. En particular carecen de prueba: aprobación y generación de tareo, alcance por OT, transiciones de estado, asistencia manual y firma de PETAR.
