# Auditoría QA + seguridad — Módulo Cotizaciones

Fecha: 2026-11-11. Revisión de solo lectura (no se modificó código, no se tocó la base de datos, no se levantó el servidor).
Verificación: lectura de extremo a extremo de cada ruta citada, las pruebas unitarias del área (`npx vitest run src/lib/engine src/lib/quotes src/server/quotes src/lib/fcc`: 10 archivos, 163 pruebas, todas pasan) y un script desechable sobre las funciones puras del motor (fuera del proyecto, en el directorio temporal de la sesión).

No se repiten los hallazgos de `agente-1-autenticacion-autorizacion.md` (A1-xx) ni de `agente-2-datos-archivos-configuracion.md` (H-xx); se citan solo donde tocan este módulo.

---

## 1. Alcance

### Leído completo
- `src/app/(erp)/cotizaciones/**`: `page.tsx`, `delete-actions.ts`, `nueva/{page,actions}`, `[quoteId]/{layout,page}`, y `actions.ts` + `page.tsx` de `presupuesto`, `aprobaciones`, `fcc`, `insumos`, `tdr`, `requerimiento`.
- `src/server/quotes/`: `budget.service.ts`, `budget.queries.ts`, `approval.service.ts`, `approval.queries.ts`, `signature.ts`, `frozen-calendar.ts`, `terms.service.ts`, `quote-create.service.ts`, `quote-create.queries.ts`, `delete-project.service.ts`, `tdr.service.ts`, `field-visit.service.ts`.
- `src/server/documents/`: `fcc.service.ts`, `fcc.queries.ts`, `fcc.data.ts`, `storage.ts`, `http.ts`. `src/server/sequence.ts`, `src/server/auth/rbac.ts`, `src/server/action-error.ts`.
- `src/lib/engine/`: `apu-engine.ts`, `decimal.ts`, `apu.ts`, `budget.ts`, `offer.ts`, `calendar.ts`, `revision.ts`.
- `src/lib/validation/`: `budget.ts`, `new-quote.ts`, `tdr.ts`, `documents.ts`. `src/lib/quotes/new-quote.ts`, `src/lib/fcc/amount-in-words.ts`.
- Rutas API del módulo: `api/export/{fcc,docx,xlsx}/[quoteId]`, `api/documents/[documentId]`, `api/tdr/[tdrId]`, `api/visitas/fotos/[photoId]`, `api/company/logo`.
- Migraciones: `quote_lock_triggers`, `approval_content_hash`, `fcc_terms_lock`, `frozen_calendar`, `direct_price_execution_days`, `sat_apu_method`. Modelos de `schema.prisma`: `ProjectQuote`, `WbsItem`, `ApuHeader`, `ApuDetail`, `OverheadItem`, `QuoteMarkup`, `QuoteApproval`, `DocumentSequence`, `GeneratedDocument`, `QuoteTdrDocument`, `FieldVisit`, `FieldVisitPhoto`, `WorkOrder`, `WbsItemProcedure`. Matriz de roles en `prisma/seed-rbac.ts`.

### Leído parcialmente (solo el tramo que toca a la cotización)
- `src/server/operations/work-order.service.ts` líneas 1-150 (creación de la OT al adjudicar).
- `src/server/logistics/requisition.service.ts` (generar / anular SolPed).
- `src/lib/engine/types.ts`, `src/lib/operations/currency.ts`, `src/components/budget/numeric-cell.tsx`, `calc-params-bar.tsx`, y búsquedas dirigidas en `new-quote-form.tsx`, `apu-panel.tsx`, `summary-panel.tsx`.

### No leído
Ver la sección 6.

---

## 2. Tabla resumen

| ID | Tipo | Severidad | Título | Archivo:línea |
|---|---|---|---|---|
| COT-01 | QA | Alta | Al adjudicar una cotización en dólares (método SAT_APU), el costo planificado de cada partida de la OT se multiplica dos veces por el tipo de cambio | `src/server/operations/work-order.service.ts:96` |
| COT-02 | QA | Media | Los totales en caché se calculan con los números de entrada, antes de que PostgreSQL los redondee: el total «aprobado» que se muestra difiere del total firmado | `src/server/quotes/budget.service.ts:96`, `:235`; `src/server/documents/fcc.queries.ts:37`; `src/server/quotes/approval.queries.ts:57` |
| COT-03 | QA | Media | Cambiar el plazo de ejecución desde el FCC no recalcula los totales ni la fecha de fin | `src/server/quotes/terms.service.ts:39` |
| COT-04 | QA | Media | Esquemas sin cotas superiores ni validación real de fechas: desbordes y fechas imposibles terminan en error 500; ids de línea duplicados pasan la validación | `src/lib/validation/budget.ts:10-59`; `src/lib/validation/new-quote.ts:11`, `:27-28` |
| COT-05 | QA | Baja | El control de concurrencia optimista de `saveBudget` no es atómico: dos guardados simultáneos se pisan sin aviso | `src/server/quotes/budget.service.ts:252-260` |
| COT-06 | Seguridad | Baja | El desglose de costos (APU y GG) sale por vista previa, Word y FCC emitido con solo `quote:VIEW`, mientras el Excel exige `quote:EXPORT` | `src/app/api/export/fcc/[quoteId]/route.ts:14-16`; `src/app/api/export/docx/[quoteId]/route.ts:13`; `src/app/api/documents/[documentId]/route.ts:13` |
| COT-07 | Seguridad | Baja | El trigger de bloqueo no vigila `calcMethod` ni el resto de cachés de una revisión aprobada | `prisma/migrations/20261108230000_direct_price_execution_days/migration.sql:21-48` |
| COT-08 | QA | Baja | El correlativo usa el año UTC: entre las 19:00 y las 23:59 del 31 de diciembre (hora de Lima) los documentos salen numerados con el año siguiente | `src/server/sequence.ts:10` |
| COT-09 | QA | Baja | «Eliminar proyecto» desactiva triggers con `ALTER TABLE` dentro de la transacción: bloquea las escrituras de todo el ERP en 9 tablas y exige que el usuario de la aplicación sea dueño de las tablas | `src/server/quotes/delete-project.service.ts:144`, `:198` |
| COT-10 | QA | Baja | Errores esperables sin tratar que acaban en 500 (cotización inexistente, carrera al crear revisión, `currentPricesAction` sin validar) | `src/server/quotes/budget.service.ts:30-37`; `src/app/(erp)/cotizaciones/[quoteId]/presupuesto/actions.ts:32-35` |
| COT-11 | QA | Baja | Observaciones menores: cabecera de la cotización no editable tras crearla, permiso tautológico `canCreateClient`, revalidación desigual | `src/app/(erp)/cotizaciones/nueva/actions.ts:12`; `presupuesto/actions.ts:12`, `:24` |

No hay hallazgos críticos. No encontré forma de editar por una vía alternativa una revisión aprobada, de aprobar saltándose etapas ni de que el servidor persista totales enviados por el navegador (ver sección 5).

---

## 3. Hallazgos

### COT-01 — OT de cotización en dólares: costo planificado por partida multiplicado dos veces por el tipo de cambio (QA, Alta)

**Descripción.** Con el método `SAT_APU` (el que usan todas las cotizaciones nuevas, `quote-create.service.ts:114`) los costos del presupuesto se guardan en soles y solo la oferta se convierte a dólares. Al adjudicar, `createWorkOrderForQuote` convierte a soles con el tipo de cambio tanto el costo directo total como el costo de cada partida. El total viene del resumen de la oferta (en dólares) y la conversión es correcta; el costo por partida (`r.total`) ya está en soles y se vuelve a multiplicar.

**Evidencia.**
```ts
// src/server/operations/work-order.service.ts
72  const fx = solesRate(q.currency, q.exchangeRate);            // USD → rate = TC
73  const pen = (n: number) => dec(toNum(roundTo(d(n).mul(fx.rate), 2)));
88      budgetDirectCost: pen(calc.summary.directCostBase),      // resumen en US$ × TC → correcto
96          plannedCost: pen(r.total),                           // r.total ya está en S/ → S/ × TC
```
`r.total` es soles: `computeWbs` hace `qty × unitCost` (`src/lib/engine/budget.ts:160-161`) con costos en soles (`src/lib/quotes/new-quote.ts:106-112`, «el precio directo es un costo en soles»), y `computeSatOffer` solo convierte `unitCostWithSupervision` / `totalWithSupervision`, dejando `row.total` intacto (`src/lib/engine/offer.ts:79-83`, donde se divide `row.total` entre el TC). En `src/server/operations` y `src/lib/operations` no hay ninguna referencia a `SAT_APU` ni a `calcMethod`.

Comprobado con el motor (script desechable): cotización USD, TC 3.75, una partida de 10 und a US$ 100:
```
directUnitPrice guardado: 375   row.total: 3750 (S/)   summary.directCostBase: 1000 (US$)
pen(row.total) = 14062.5        pen(directCostBase) = 3750
```

**Escenario.** Crear una cotización en dólares desde «Nueva cotización», aprobarla, enviarla y adjudicarla. La OT nace con `budgetDirectCost = 3 750` pero la suma de `plannedCost` de sus partidas es `14 062.50`.

**Impacto.** `plannedCost` es la base del valor ganado y del avance físico (`src/lib/operations/progress.ts:83-106`) y se muestra como «presupuestado» en Operaciones. Para toda OT de una cotización en dólares, el valor ganado queda inflado por el tipo de cambio (≈ 3.7×) frente a un costo real en soles: el CPI aparece muy por encima de 1 y oculta sobrecostos. No leí completo el consumo aguas abajo (curva S, exportación del cronograma), así que el alcance exacto en esas pantallas es **sospecha**; la doble conversión en sí está confirmada.

**Corrección recomendada.** Para `SAT_APU`, no convertir `r.total` (ya es soles): `plannedCost: method === "SAT_APU" ? dec(round2(r.total)) : pen(r.total)`. Añadir una prueba que verifique `Σ plannedCost ≈ budgetDirectCost` para PEN y USD en ambos métodos. Corregir las OT existentes de cotizaciones USD con un script de datos.

**Confianza.** Alta (lectura + ejecución del motor). Sin prueba unitaria que cubra esta rama.

---

### COT-02 — Totales en caché calculados antes del redondeo de la base de datos (QA, Media)

**Descripción.** `writeBudget` calcula con los números tal como llegan y guarda el resultado en `cacheTotal`, `cacheDirectCost`, etc. Los datos de entrada se guardan en columnas con menos decimales, que PostgreSQL redondea en silencio: `exchangeRate Decimal(10,4)`, `directUnitPrice Decimal(18,4)`, `crew Decimal(10,4)`, `quantity Decimal(18,6)`, `wastePct`/`percent Decimal(9,6)`, `dailyOutput Decimal(18,6)`. Todo cálculo posterior (snapshot que se firma, `lockedSnapshot`, PDF del FCC, Excel, OT) parte de los valores ya redondeados y puede dar otro total. Al aprobar no se refresca la caché, y el trigger impide corregirla después.

**Evidencia.**
```ts
// src/server/quotes/budget.service.ts
61   const exchangeRate = ... new Prisma.Decimal(p.exchangeRate.toString())   // se guarda a 4 decimales
65   quote = { ...current, ..., exchangeRate };                                // pero se calcula sin redondear
96   const calc = calculateQuote({ ...quoteCalcParams(quote), wbs: input.wbs, ... });
136  directUnitPrice: ... decOrNull(node.directUnitPrice)                      // 18,4
235  cacheTotal: dec(s.total),
```
El esquema no limita decimales (`src/lib/validation/budget.ts:10`, `:93`) y el editor envía lo que se teclea: `NumericCell` solo usa `decimals` para mostrar (`src/components/budget/numeric-cell.tsx:45-49`), así que un TC `3,75675` se ve como `3,757` y viaja completo.

El total firmado sale del recálculo desde la base (`approval.service.ts:142-149`), y las pantallas de una revisión bloqueada muestran la caché:
```ts
// src/server/documents/fcc.queries.ts:37  y  src/server/quotes/approval.queries.ts:57
const total = q.isLocked ? q.cacheTotal.toNumber() : (await budgetSnapshot(prisma, quoteId)).summary.total;
```

Comprobado con el motor: US$ 1 234,56 × 1 000 und, TC tecleado 3,75675 (guardado 3,7568):
```
total en caché: 1 456 780,80      total recalculado desde lo guardado: 1 456 757,20
```
Otro caso: P.U. US$ 12,345 × 10 000, TC 3,7531 → caché 145 730,00 frente a 145 612,00 (el precio unitario pasa de 12,35 a 12,34).

**Impacto.** La lista de cotizaciones, el dashboard, la cabecera de Aprobaciones y la pantalla FCC muestran un total distinto del que consta en las firmas (`signedTotal`) y del que imprime el PDF oficial. No altera lo firmado (la huella se calcula sobre lo guardado), pero deja dos «totales aprobados» para la misma revisión. `createRevision` copia además las cachés de origen sin recalcular (`budget.service.ts:311-314`), aunque la nueva revisión pasa de calendario congelado a calendario vigente.

**Corrección recomendada.** Normalizar la entrada a la escala de cada columna antes de calcular (en el esquema zod o al inicio de `writeBudget`), o calcular las cachés releyendo lo guardado (`loadCalcInput(tx, id)`) al final de la transacción. Además, recalcular y persistir las cachés al pasar a `EN_REVISION`, y recalcularlas en `createRevision`.

**Confianza.** Alta en el mecanismo (lectura + motor). No se ejecutó contra PostgreSQL; el redondeo a la escala declarada es el comportamiento estándar de `numeric(p,s)`.

---

### COT-03 — Cambiar el plazo desde el FCC no recalcula totales ni fecha de fin (QA, Media)

**Descripción.** `updateCommercialTerms` permite cambiar `executionDays` y solo actualiza ese campo. El plazo interviene en el cálculo: los gastos generales con base `DIAS_PLAZO` multiplican por él (`src/lib/engine/budget.ts:242`), y la plantilla de GG de SAT usa esa base para el personal (`src/lib/quotes/sat-overhead-template.ts:49-50`). Las cachés quedan con el plazo anterior. Tampoco se toca `endDate`, que se calculó una sola vez al crear la cotización (`quote-create.service.ts:96`); ninguna otra ruta del código la actualiza.

**Evidencia.**
```ts
// src/server/quotes/terms.service.ts
26  const next = { location: ..., validityDays: ..., executionDays: terms.executionDays, ... };
39  await tx.projectQuote.update({ where: { id: quoteId }, data: next });   // sin recálculo ni endDate
```
`writeBudget` (parámetros del editor, `budget.service.ts:66`) sí recalcula, pero tampoco ajusta `endDate`.

**Escenario.** Cotización en borrador con residente y supervisor en GG por día de plazo, plazo 30 días. En la pestaña FCC se cambia el plazo a 60 y se guarda. El presupuesto recalculado (y lo que se firmará) incluye 60 días de GG; la lista de cotizaciones y el dashboard siguen mostrando el total de 30 días. Si se envía a aprobación y se aprueba sin volver a guardar el presupuesto, la caché desfasada queda fijada. La fecha de fin, los días hábiles del FCC y el `plannedEnd` de la OT (`work-order.service.ts:86`) siguen respondiendo al plazo original.

**Impacto.** Totales inconsistentes entre pantallas y fechas de cronograma que no corresponden al plazo ofertado.

**Corrección recomendada.** En `updateCommercialTerms`, si cambia `executionDays`, recalcular cachés en la misma transacción (extraer de `writeBudget` la parte de totales) y recomputar `endDate = endDateFor(startDate, executionDays)` cuando haya fecha de inicio. Lo mismo en la rama `params` de `writeBudget`.

**Confianza.** Alta (lectura). Sin prueba que lo cubra.

---

### COT-04 — Esquemas sin cotas superiores, fechas sin validar e ids duplicados (QA, Media)

**Descripción.** Tres carencias de validación que el servidor no convierte en un mensaje útil:

1. **Sin máximo.** En `saveBudgetSchema`, `quantity`, `unitPrice`, `crew`, `dailyOutput`, `duration`, `unitCost` y `sortOrder` solo exigen ser finitos y no negativos (`src/lib/validation/budget.ts:10`, `:19-24`, `:34-35`, `:38-40`, `:56-59`). En la cotización rápida sí hay máximos, pero su producto excede la columna: `quantity ≤ 1e9`, `unitPrice ≤ 1e12`, TC ≤ 100 (`src/lib/validation/new-quote.ts:27-28`, `:57`) frente a `cacheTotal Decimal(18,4)` (máximo ≈ 1e14) y `directUnitPrice Decimal(18,4)`.
2. **Fechas.** `isoDate` es solo una expresión regular (`new-quote.ts:11`); igual `visitDate` (`src/lib/validation/tdr.ts:90`) y `requiredDate` (`insumos/actions.ts:13`). `2026-13-45` produce `Invalid Date`; `2026-02-31` se acepta y se guarda como 3 de marzo.
3. **Ids duplicados.** El `superRefine` comprueba ids y códigos de nodos WBS, pero no los ids de líneas de APU ni de gastos generales (`budget.ts:97-105`).

**Evidencia (script sobre los esquemas y el motor).**
```
quantity 1e300 → válido        sortOrder 1e15 → válido        unitPrice 1e300 / crew 1e9 → válido
líneas de APU con id duplicado → válido     gastos generales con id duplicado → válido
nueva cotización con fecha 2026-13-45, 1e9 × 1e12 × TC 100 → válida
new Date("2026-13-45T00:00:00Z") → Invalid Date      new Date("2026-02-31T00:00:00Z") → 2026-03-03
APU con dos líneas id=l1 (precios 10 y 99): unitCost = 99, parciales [99, 99]
```
En el último caso el motor indexa por id (`src/lib/engine/apu.ts:74`, `:94`): la segunda línea pisa a la primera en el cálculo, y luego la inserción falla por clave primaria (`budget.service.ts:165`).

Ninguno de estos errores pasa por `toFailure` (`budget.service.ts:30-37` solo reconoce errores de negocio y el texto «bloqueada»), así que la Server Action lanza y el usuario ve un error genérico. Con importes ≥ 1e12, `integerToWords` lanza `RangeError` (`src/lib/fcc/amount-in-words.ts:43`) y la vista previa del FCC devuelve 500.

**Impacto.** No hay corrupción (la transacción revierte), pero un dato fuera de rango —un cero de más en un precio, una fecha mal tecleada— se pierde con un 500 sin explicación, y el editor de presupuesto descarta todo el guardado.

**Corrección recomendada.** Máximos acordes a la precisión de cada columna en ambos esquemas (y comprobar el total calculado antes de persistir); validar fechas reales (`z.string().date()` o comprobación de ida y vuelta) con un rango de años razonable; añadir al `superRefine` la unicidad de ids de líneas y de GG; capturar `P2002` / errores de rango en `toFailure` con mensaje claro.

**Confianza.** Alta para la validación (ejecutado). La respuesta 500 por desborde numérico se deduce de la lectura; no se ejecutó contra la base.

---

### COT-05 — Control de concurrencia optimista no atómico en `saveBudget` (QA, Baja)

**Descripción.** El guardado compara `updatedAt` con el valor que cargó el editor, pero la lectura no bloquea la fila y la escritura posterior no repite la condición.

**Evidencia.**
```ts
// src/server/quotes/budget.service.ts
252  const quote = await tx.projectQuote.findUnique({ where: { id: input.quoteId }, ... });   // sin FOR UPDATE
257  assertQuoteEditable(quote);
258  if (quote.updatedAt.toISOString() !== input.expectedUpdatedAt) throw ...
262  await writeBudget(tx, quote, input);        // update({ where: { id } }) sin condición de versión
```
Otras rutas del módulo sí serializan con `SELECT … FOR UPDATE` (`fcc.service.ts:94`, `requisition.service.ts:26`, `delete-project.service.ts:114`).

**Escenario.** Dos usuarios con la misma revisión abierta guardan a la vez. Ambas transacciones leen el mismo `updatedAt` y pasan la comprobación. La segunda espera en el `UPDATE` de la cabecera (`budget.service.ts:66`), y al confirmarse la primera borra sus partidas y escribe las propias: el trabajo del primero desaparece sin el aviso «Otro usuario modificó esta cotización». La misma lectura sin bloqueo deja una ventana entre `assertQuoteEditable` y la escritura si en medio la cotización pasa a `EN_REVISION`; en ese caso la siguiente firma lo detecta por la huella (`approval.service.ts:144-147`) y, si ya está aprobada, el trigger rechaza la escritura, de modo que no hay evasión de la aprobación.

**Impacto.** Pérdida silenciosa de cambios en ediciones concurrentes. Ventana corta (la duración de una transacción de guardado).

**Corrección recomendada.** `SELECT … FOR UPDATE` de la cotización al inicio de `saveBudget`, `updateCommercialTerms`, `transitionQuoteStatus`, `decideApproval` y `createRevision`; o `updateMany({ where: { id, updatedAt: expected } })` y abortar si `count !== 1`.

**Confianza.** Alta en la lectura; el intercalado no se reprodujo contra la base.

---

### COT-06 — Desglose de costos accesible con solo `quote:VIEW` (Seguridad, Baja)

**Descripción.** El Excel del presupuesto exige `quote:EXPORT` con el comentario «Lleva costos y APU: solo roles que exportan cotizaciones» (`api/export/xlsx/[quoteId]/route.ts:14-15`). El mismo contenido sale por otras tres vías con solo `quote:VIEW`:

- Vista previa del FCC con `?desagregado=1` (`api/export/fcc/[quoteId]/route.ts:14-16`), que incluye líneas de APU con precio unitario de cada recurso y el detalle de gastos generales (`src/server/documents/fcc.data.ts:78-122`).
- Word de la cotización (`api/export/docx/[quoteId]/route.ts:13`).
- Descarga de un FCC oficial emitido en versión desagregada (`api/documents/[documentId]/route.ts:13`).

Ninguna comprueba `apu:VIEW`.

**Impacto.** Con la matriz por defecto no hay fuga: todo rol con `quote:VIEW` tiene también `apu:VIEW` (`prisma/seed-rbac.ts:32-61`). Se vuelve un problema si se crea un rol que vea cotizaciones sin ver costos, que es justo lo que el permiso `apu` sugiere poder hacer. Mismo patrón que A1-11.

**Corrección recomendada.** Exigir `apu:VIEW` (o `quote:EXPORT`) cuando se pide el desglose y para descargar documentos con `showCostBreakdown = true`.

**Confianza.** Alta.

---

### COT-07 — El trigger de bloqueo no cubre `calcMethod` ni el resto de cachés (Seguridad, Baja)

**Descripción.** La última versión de `erp_guard_project_quote` vigila 26 columnas de una revisión bloqueada. `calcMethod` se añadió después (`20261112000000_sat_apu_method/migration.sql:10`) y el trigger no se actualizó; tampoco están `cacheSubtotal`, `cacheTax`, `cacheOverhead`, `cacheUtility`, `cacheDiscount`, `revision`, `code` ni `lockedAt`. `prisma/sql/quote_lock_triggers.sql` tampoco menciona `calcMethod`.

**Evidencia.** `prisma/migrations/20261108230000_direct_price_execution_days/migration.sql:21-48` (lista de columnas); ninguna migración posterior redefine la función.

**Impacto.** Solo defensa en profundidad: la aplicación no ofrece ninguna ruta para cambiar esos campos en una revisión bloqueada (`writeBudget` exige `assertQuoteEditable`). Quien edite la base directamente —el caso para el que existe el trigger— puede cambiar el método de cálculo de una revisión aprobada. El efecto queda acotado porque `verifyApprovedContent` detectaría la diferencia de huella y se negaría a emitir el FCC (`fcc.service.ts:59-65`), pero las pantallas que recalculan mostrarían otros precios.

**Corrección recomendada.** Nueva migración que añada `calcMethod`, `code`, `revision`, `revisionNumber`, `lockedAt` y todas las columnas `cache*` a la comparación.

**Confianza.** Alta.

---

### COT-08 — Correlativo con año UTC (QA, Baja)

**Descripción.** `nextNumber` toma el año con `date.getUTCFullYear()` (`src/server/sequence.ts:10`). Lima es UTC−5: el 31 de diciembre desde las 19:00, los FCC (`fcc.service.ts:109`, y la carpeta `fcc/<año>/` en `:115`), las SolPed y las OT se numeran con el año siguiente y arrancan su correlativo en 0001, mientras el código de la cotización sí usa la fecha de Lima (`quote-create.queries.ts:14-16`, `todayInLima`).

**Impacto.** Documentos fechados el 31 de diciembre con número del año siguiente. Solo unas horas al año, pero afecta a la numeración oficial.

**Corrección recomendada.** Derivar el año de `todayInLima()`.

**Sospecha asociada (no verificada).** El `upsert` de Prisma sobre una clave única compuesta puede no traducirse a `INSERT … ON CONFLICT`; si no lo hace, dos primeras emisiones simultáneas del año con el mismo prefijo darían `P2002` en una de ellas (error, no número duplicado: la restricción `@@unique([prefix, year])` lo impide).

**Confianza.** Alta para el año UTC.

---

### COT-09 — «Eliminar proyecto» desactiva triggers con `ALTER TABLE` (QA, Baja)

**Descripción.** `deleteProject` ejecuta `ALTER TABLE … DISABLE TRIGGER USER` sobre 9 tablas dentro de la transacción y los reactiva al final (`src/server/quotes/delete-project.service.ts:34-44`, `:144`, `:198`).

**Impacto.**
- `ALTER TABLE` toma un bloqueo de tabla que impide escribir a cualquier otra sesión hasta el fin de la transacción (tiempo máximo configurado: 120 s, `:218`). Mientras se borra un proyecto, nadie puede guardar presupuestos, registrar movimientos de almacén ni tocar líneas base en todo el ERP; si otra sesión tiene escrituras abiertas, el borrado espera hasta el `lock_timeout` de 15 s (`:109`) y falla.
- Requiere que el usuario de base de datos de la aplicación sea dueño de las tablas, es decir, que la aplicación corra con un rol capaz de desactivar sus propias defensas.

La desactivación es transaccional (si la transacción falla, los triggers vuelven), y la acción está restringida a ADMIN con doble confirmación.

**Corrección recomendada.** Evitar el DDL: que los triggers respeten una variable de sesión (`SET LOCAL erp.allow_project_delete = 'on'`, consultada con `current_setting(..., true)`), de modo que solo esa transacción quede exenta, sin bloqueo de tabla ni privilegio de dueño.

**Confianza.** Alta en la lectura; el efecto de bloqueo es el documentado para PostgreSQL y no se midió.

---

### COT-10 — Errores esperables que acaban en 500 (QA, Baja)

Verificados por lectura; todos caen en el `throw e` final de `toFailure` (`budget.service.ts:36`) o no tienen `try`:

1. **Cotización inexistente.** `transitionQuoteStatus`, `decideApproval`, `updateCommercialTerms` y `generateOfficialFcc` usan `findUniqueOrThrow` (`approval.service.ts:104`, `:135`; `terms.service.ts:18`; `fcc.service.ts:95`). Si la cotización se eliminó en otra pestaña, `P2025` se relanza. Las páginas sí lo tratan (`notFound()`), las acciones no.
2. **Carrera al crear revisión.** Dos `createRevision` simultáneos pasan la comprobación `newer` (`budget.service.ts:299-300`); el segundo choca con `@@unique([code, revision])` y el `P2002` se relanza. La restricción impide el duplicado; falta el mensaje.
3. **`currentPricesAction`** no tiene `try/catch` ni valida `resourceIds` (`presupuesto/actions.ts:32-35`); el servicio hace `resourceIds.slice(0, 5000)` (`budget.service.ts:359`), que lanza si no es un arreglo. Un `ForbiddenError` (sesión expirada) llega al navegador como excepción en lugar de `{ ok: false }`.
4. **Ids de partida enviados por el navegador.** `writeBudget` inserta `id: node.id` y `id: l.id` tal cual (`budget.service.ts:126`, `:165`, `:191`). Si coinciden con filas de otra cotización, la inserción falla por clave primaria (no hay toma de control: el borrado previo y la conservación de campos filtran por `quoteId`, `:107-118`), pero de nuevo como 500. La creación rápida sí regenera los ids en el servidor (`quote-create.service.ts:52`).

**Corrección recomendada.** Tratar `P2025` y `P2002` en `toFailure`; envolver `currentPricesAction` y validar con zod; regenerar o validar el formato de los ids en `saveBudget`.

**Confianza.** Alta.

---

### COT-11 — Observaciones menores (QA, Baja)

1. **Cabecera no editable.** Tras crear la cotización no existe ninguna ruta que cambie título, cliente, contacto, responsable, moneda, fecha de emisión, jornada ni fechas de inicio/fin: las únicas escrituras sobre `projectQuote` son estado (`approval.service.ts:80`, `work-order.service.ts:51`), parámetros de cálculo (`budget.service.ts:66`), cachés (`:220`) y textos comerciales (`terms.service.ts:39`). Un error en el cliente o la moneda solo se corrige borrando el proyecto (ADMIN) y volviéndolo a crear.
2. **Permiso tautológico.** `createQuoteAction` exige `quote:CREATE` y a continuación calcula `canCreateClient: hasPermission(user, "quote", "CREATE")` (`nueva/actions.ts:11-12`), siempre verdadero. La rama «Su rol no puede registrar clientes» (`quote-create.service.ts:78`) es código muerto. Relacionado con A1-11 (clientes sin recurso propio).
3. **Revalidación desigual.** `saveBudgetAction` revalida `/cotizaciones/<id>` sin `"layout"` (`presupuesto/actions.ts:12`), que es una página de redirección; las acciones de TDR y aprobaciones sí usan `"layout"`. `createRevisionAction` solo revalida la lista (`:24`) y `saveTermsAction` solo la pestaña FCC (`fcc/actions.ts:30`), aunque el plazo afecta al presupuesto. Hoy el efecto es mínimo porque todas las páginas son `force-dynamic`.
4. **Adjudicación sin vuelta atrás.** `ENVIADA → ADJUDICADA` (permiso `quote:UPDATE`, rol COMERCIAL) crea en la misma transacción la OT, reservas de stock y una SolPed (`approval.service.ts:92`), y `ADJUDICADA` no admite regreso (`src/lib/engine/revision.ts:31`). Un clic equivocado solo se deshace eliminando el proyecto.

**Confianza.** Alta.

---

## 4. Sospechas (no confirmadas)

- **Emisión de FCC bloqueada por un archivo huérfano.** `writeStoredFile` usa `flag: "wx"` (`storage.ts:25`). Si la transacción de emisión falla después de escribir el PDF y la limpieza posterior también falla (`fcc.service.ts:137`, error silenciado), el correlativo se revierte pero el archivo queda; el siguiente intento reutiliza el número y falla con `EEXIST` hasta que alguien borre el archivo a mano. No reproducido.
- **Alcance aguas abajo de COT-01** (curva S, exportación de cronograma, línea base contractual): no leí `schedule.service.ts` ni `schedule-export.service.ts` completos.
- **Carga duplicada de un TDR.** La comprobación de duplicado por SHA-256 (`tdr.service.ts:117-121`) no tiene restricción única que la respalde; dos cargas simultáneas del mismo archivo crearían dos registros. Efecto menor.

---

## 5. Revisado sin hallazgos

- **Totales del cliente.** `saveBudget` y `createQuote` validan con zod y recalculan todo con `calculateQuote`; ningún total, parcial ni nivel enviado por el navegador se persiste (`budget.service.ts:96-104`, `:137-138`, `:219-236`). La cotización rápida renumera los ítems y regenera ids en el servidor.
- **Permisos por acción.** Todas las Server Actions del módulo empiezan con `requirePermission` / `requireRole` antes de leer la entrada: presupuesto `apu:UPDATE`, revisión `quote:CREATE`, transiciones `quote:UPDATE`, firma `quote:APPROVE`, FCC `quote:EXPORT`, logo y empresa ADMIN, borrado ADMIN, TDR y visitas `quote:UPDATE`. Las páginas y rutas API comprueban permiso de lectura por su cuenta (no dependen del layout, a diferencia de A1-01).
- **Edición de una revisión bloqueada.** `saveBudget` y `updateCommercialTerms` exigen `assertQuoteEditable` (bloquea también `EN_REVISION`); los triggers cubren `wbs_items`, `apu_headers`, `apu_details`, `overhead_items`, `quote_markups` y la cabecera. Busqué todas las escrituras a esas tablas en `src/`: no hay ruta alternativa.
- **Aprobación.** Secuencia obligatoria Comercial → Gerencia Técnica → Finanzas (`canSignStage`), rol por etapa, nadie firma dos etapas de la misma ronda ni siquiera ADMIN, rechazo con motivo obligatorio, actualización condicional `decision: "PENDIENTE"` contra la doble firma, huella de contenido comparada con las firmas previas antes de cada nueva firma, reinicio de firmas en cada reenvío. `APROBADA` y `RECHAZADA` no son alcanzables por transición manual. Retirar de aprobación en paralelo a la última firma lo frena el trigger (cambia `frozenCalendar` de una revisión ya bloqueada) y revierte completo.
- **Emisión del FCC oficial.** Solo desde estados aprobados y bloqueados, con bloqueo de fila, verificación de las tres firmas HMAC y de que el recálculo coincide con el snapshot congelado; el PDF se guarda con SHA-256 y la descarga se niega si el archivo no coincide.
- **Numeración.** `nextNumber` corre dentro de la transacción del documento (sin huecos por reversión) y `@@unique([prefix, year])` impide duplicados; `@@unique([code, revision])` y `WorkOrder.quoteId @unique` impiden revisiones u OT duplicadas.
- **Revisiones.** Solo desde `APROBADA` / `ENVIADA`, una sola revisión posterior por código, la anterior pasa a `SUPERADA`; ids nuevos para partidas, APU y GG.
- **Calendario congelado.** Se fija al enviar a aprobación y se descarta al volver a borrador; `networkDays` y `calendarMonths` cuentan ambos extremos de forma coherente; pruebas existentes pasan.
- **Motor.** Aritmética con decimal.js (precisión 40, half-up) en todo el cálculo; prorrateo por mayor residuo exacto; división por cero protegida (`safeDiv`, `crewQuantity`, `ggRequiredFactor`); referencias circulares en el WBS detectadas y rechazadas.
- **TDR y visitas.** Rutas de archivo confinadas a su raíz (`resolveKey`), nombres saneados, pertenencia del TDR / visita / foto al mismo código de cotización verificada antes de modificar o borrar, archivos escritos con `wx` y limpiados si la transacción falla. (ReDoS y bombas de descompresión del extractor: ya en H-01 y H-03.)
- **Borrado de proyecto.** Solo ADMIN, confirmación con el código exacto, bloqueo de filas, auditoría con resumen, kardex conservado; consultas crudas parametrizadas (los nombres de tabla interpolados son constantes del código).
- **`amountInWords`.** Redondeo a céntimos correcto en los casos límite probados (31 pruebas pasan).

---

## 6. No cubierto

- **Componentes de interfaz** (`src/components/budget/**`, `src/components/quotes/**`, `src/components/documents/fcc-workspace.tsx`, `src/components/logistics/supply-plan-view.tsx`): solo búsquedas dirigidas (precisión de `NumericCell`, parámetros enviados). No se revisó estado del editor, deshacer/rehacer, importación desde plantillas ni accesibilidad.
- **Motor, módulos no leídos:** `consolidation.ts`, `requirement.ts`, `labor.ts`, `labor-remype.ts`, `equipment.ts`, `schedule.ts`, `scurve.ts` (sus pruebas pasan, pero no se auditaron las fórmulas).
- **Generación de documentos:** `fcc-pdf.ts`, `pdf/**`, `word.service.ts`, `excel.service.ts`, `logo.service.ts`, `company.service.ts` (formato y contenido del PDF/Word/Excel no verificados contra el motor).
- **Consultas de lectura:** `antecedents.queries.ts`, `requirement.queries.ts`, `src/server/logistics/insumos.queries.ts`, `supply-plan.ts`, `dashboard.queries.ts`.
- **Parser de TDR:** `tdr-extract.ts`, `src/lib/quotes/tdr-parser.ts`, `field-antecedents.ts`, `sat-overhead-template.ts` (cubiertos en parte por el Agente 2).
- **Resto de `work-order.service.ts`** (desde la línea 150), `schedule.service.ts`, `safety-file.service.ts`, `stock.service.ts`: la adjudicación los invoca, pero pertenecen a otros módulos.
- **Pruebas dinámicas:** nada se ejecutó contra PostgreSQL ni contra la aplicación en marcha. Las carreras (COT-05, COT-10.2), el redondeo de columnas (COT-02) y los desbordes (COT-04) se razonaron sobre el código y el comportamiento documentado de PostgreSQL/Prisma.
- **Cobertura de pruebas:** no existen pruebas para `budget.service`, `approval.service`, `terms.service`, `quote-create.service`, `fcc.service`, `delete-project.service`, `sequence.ts` ni para la creación de la OT; todas las ramas de riesgo señaladas arriba carecen de prueba.
