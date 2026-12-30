# Auditoría QA + seguridad — Módulo Almacén, Logística y Compras

Proyecto: ERP-SAT (Next.js 15 App Router + Server Actions, Prisma, PostgreSQL, Auth.js v5)
Fecha: 2026-11-11
Tipo de revisión: estática, de solo lectura. No se ejecutó la aplicación, no se consultó ni modificó la base de datos y no se hicieron peticiones de red. Lo único ejecutado: las pruebas unitarias existentes del área (`npx vitest run src/lib/inventory`: 3 archivos, 34 pruebas, todas pasan) y una línea de Node aislada para confirmar el comportamiento de `new Date()` con fechas imposibles (ALM-09).

Cada hallazgo se verificó leyendo la ruta completa (acción → esquema zod → servicio → restricciones de la base). Lo que no se pudo cerrar así va marcado como **sospecha**. No se repiten los hallazgos de los informes anteriores; se citan por su ID cuando hay relación (A1-04, A1-11, H-03, H-06, H-07).

Roles relevantes (matriz de `prisma/seed-rbac.ts:13-63`):

| Rol | inventory | requisition | purchase_order | resource |
|---|---|---|---|---|
| LOGISTICA | todas | todas | VIEW, CREATE, UPDATE, EXPORT | VIEW, CREATE, UPDATE |
| RESIDENTE | VIEW, CREATE | VIEW, CREATE | — | — |
| SSOMA | VIEW | — | — | — |
| GERENTE_TECNICO | — | VIEW, APPROVE | VIEW | VIEW, UPDATE |
| FINANZAS | — | — | VIEW, APPROVE | — |

---

## 1. Alcance

### Leído completo
- Acciones: `src/app/(erp)/almacen/actions.ts`, `almacen/despachos/actions.ts`, `almacen/equipos/actions.ts`, `almacen/importar/actions.ts`, `almacen/movimientos/actions.ts`, `almacen/recepciones/actions.ts`, `logistica/actions.ts`, `cotizaciones/[quoteId]/insumos/actions.ts` (genera y anula SolPed).
- Servicios: `src/server/inventory/stock.service.ts`, `equipment.service.ts`, `import.service.ts`; `src/server/purchasing/purchase-order.service.ts`; `src/server/logistics/requisition.service.ts`, `supply-plan.ts`; `src/server/operations/requirements.ts`, `daily-log-resources.ts`; `src/server/sequence.ts`, `src/server/action-error.ts`, `src/server/auth/rbac.ts`.
- Lógica pura: `src/lib/inventory/valuation.ts`, `import-plan.ts`, `import-rules.ts`, `equipment.ts`, `stock-status.ts`; `src/lib/validation/operations.ts`, `resources.ts`.
- Consultas: `src/server/inventory/inventory.queries.ts` (desde la línea 60), `equipment.queries.ts`, `src/server/purchasing/purchasing.queries.ts` (desde la línea 50).
- Base de datos: modelos `Warehouse`, `StockItem`, `InventoryMovement`, `Reservation`, `PurchaseRequisition(+Line)`, `PurchaseOrder(+Line)`, `Equipment`, `InventoryImport`, `DocumentSequence`, `Supplier` y sus enums en `prisma/schema.prisma`; migraciones `20261109000000_warehouse_reservations_work_orders`, `20261108200000_equipment_rate_mode`, `20261113000000_equipment_field_photos`; búsqueda de todas las restricciones `CHECK` en `prisma/migrations`.

### Leído en parte (solo lo necesario para cerrar una ruta)
- `src/server/operations/work-order.service.ts` líneas 60-260 (reservas al crear la OT, cierre, facturación).
- `src/lib/engine/consolidation.ts` (`planSupply`, líneas 142-182).
- `src/lib/inventory/import-parse.ts` líneas 55-136.
- Páginas de `almacen/**` y `logistica/**`: guarda de permiso de las 13 páginas y, de `recepciones/page.tsx`, `kardex/[resourceId]/page.tsx`, `logistica/page.tsx` y `solped/[id]/page.tsx`, qué importes se muestran.
- Componentes: solo fragmentos de `receipt-form.tsx` y `purchase-order-form.tsx` (qué envía el formulario).
- `src/lib/utils.ts` (`parseLocaleNumber`), `src/server/masters/resources.data.ts` (`nextResourceCode`), `src/lib/validation/ssoma.ts` (`equipmentDispatchSchema`), `toFailure` en `src/server/quotes/budget.service.ts`.

### No leído
Ver la sección 5.

---

## 2. Tabla resumen

| ID | Tipo | Severidad | Título | Archivo:línea |
|---|---|---|---|---|
| ALM-01 | QA + Seguridad | Alta | Devolución de obra con el mismo material repetido en varias líneas: reingresa más de lo entregado y crea stock inexistente | `src/server/inventory/stock.service.ts:306-347` |
| ALM-02 | Seguridad + QA | Media | Orden de compra con la misma línea de SolPed repetida: se compra por encima de la cantidad aprobada | `src/server/purchasing/purchase-order.service.ts:72-84`, `:119-121` |
| ALM-03 | Seguridad | Media | `inventory:CREATE` basta para crear stock valorizado (saldo inicial por importación) y recursos del maestro, sin `inventory:UPDATE` ni `resource:CREATE` | `src/app/(erp)/almacen/importar/actions.ts:37`, `src/server/inventory/import.service.ts:210-213`, `:248-294` |
| ALM-04 | QA | Media | Una OC con recepción parcial no se puede cerrar ni anular: el saldo no entregado queda bloqueado y no se puede volver a pedir | `src/server/purchasing/purchase-order.service.ts:226`, `src/server/logistics/supply-plan.ts:76-79` |
| ALM-05 | QA | Media | Reservas que no se consumen: despacho desde otro almacén deja la reserva activa; la devolución no la repone | `src/server/inventory/stock.service.ts:180-192`, `:267` |
| ALM-06 | QA | Baja | Equipos: quedan EN_OBRA en una OT cerrada, se redespachan a otra OT sin retorno y el cambio de estado no bloquea la fila | `src/server/inventory/equipment.service.ts:112-134`, `src/server/operations/work-order.service.ts:197-199` |
| ALM-07 | Seguridad | Baja | Precios de OC y precio unitario de cotización visibles con solo `inventory:VIEW` | `src/server/inventory/inventory.queries.ts:273`, `:300`, `:449`; `src/app/(erp)/almacen/kardex/[resourceId]/page.tsx:94` |
| ALM-08 | QA | Baja | Recepción con una línea repetida: la restricción de la base lo impide, pero el usuario recibe un error 500 | `src/server/purchasing/purchase-order.service.ts:172-179` |
| ALM-09 | QA | Baja | Límites de los esquemas: importes que desbordan la columna, fechas imposibles que se corrigen solas, precio 0 y números enormes en la importación | `src/lib/validation/operations.ts:7-8`, `:161`; `src/lib/utils.ts:40` |
| ALM-10 | QA | Baja | Transferencias cruzadas simultáneas pueden interbloquearse (error 500, sin daño a los datos) | `src/server/inventory/stock.service.ts:373-385` |
| ALM-11 | QA | Baja | Sin pruebas de los servicios de stock, compras y SolPed; estados y código sin uso | `src/lib/inventory/__tests__/` |

Sospechas (no cuentan como hallazgo): S-ALM-01 importaciones grandes que agotan los 180 s de la transacción; S-ALM-02 fecha de emisión de la OC en UTC.

No se encontró ningún hallazgo Crítico. En particular: el stock físico no puede quedar negativo (bloqueo de fila + `CHECK`), no hay doble despacho por concurrencia y no hay ninguna acción sin guarda de permiso.

---

## 3. Hallazgos

### ALM-01 — Devolución de obra con material repetido: crea stock inexistente (Alta)

**Descripción.** El despacho rechaza un vale con materiales repetidos; la devolución no. `returnFromWorkOrder` lee una sola vez, antes del bucle, lo entregado a la OT y compara cada línea contra ese valor sin descontar lo que ya devolvieron las líneas anteriores de la misma solicitud. Con el mismo `resourceId` en N líneas se devuelve N veces lo entregado. El esquema admite hasta 500 líneas y no exige que sean distintas.

**Evidencia.**

```ts
// src/lib/validation/operations.ts:110 — sin unicidad
const stockLines = z.array(z.object({ resourceId: id, quantity: qty, wbsItemId: id.nullable().optional() })).min(1).max(500);

// src/server/inventory/stock.service.ts:284 — el despacho sí lo comprueba
if (new Set(lines.map((l) => l.resourceId)).size !== lines.length) throw new BusinessError("Hay materiales repetidos en el vale.");

// src/server/inventory/stock.service.ts:306-317 — la devolución no
const lines = input.lines.filter((l) => l.quantity > 0);
...
const delivered = await deliveredToWorkOrder(tx, wo.id);      // una sola lectura
const consumed = await consumedInDailyLogs(tx, wo.id);
for (const line of lines) {
  const got = delivered.get(line.resourceId);
  if (!got || d(line.quantity).greaterThan(got.quantity)) { throw ... }   // got nunca se actualiza
```

El movimiento `DEVOLUCION_CAMPO` es un ingreso: `postMovement` no le aplica ningún tope (`stock.service.ts:103`, solo las salidas se validan). No hay restricción en la base que limite las devoluciones a lo entregado. El control contra lo consumido en partes diarios (`:319-326`) usa el mismo valor sin actualizar.

**Escenario.** A la OT-26-0003 se entregaron 10 und del material M. Un usuario con `inventory:CREATE` (LOGISTICA o RESIDENTE) llama a `dispatchAction` con `mode: "DEVOLUCION"` y `lines: [{resourceId: M, quantity: 10}, {resourceId: M, quantity: 10}, …]` (el formulario no lo permite; basta repetir la llamada a la Server Action con el cuerpo modificado). Cada línea pasa la comprobación `10 ≤ 10`. Con 500 líneas ingresan 5 000 und.

**Impacto.**
- Stock físico y valor de inventario inflados con unidades que no existen, valorizadas al costo promedio de lo despachado.
- Equivale a un ajuste positivo, que el sistema reserva a `inventory:UPDATE` (`movimientos/actions.ts:13`); aquí basta `inventory:CREATE`.
- Lo entregado neto a la OT queda negativo: el costo real de materiales de la OT baja (incluso por debajo de cero) y el saldo pendiente de entrega crece (`deliveryStatus`), lo que permite despachar más de lo requerido.
- El kardex es de solo inserción (trigger `trg_inventory_movements_immutable`), así que solo se corrige con ajustes negativos manuales.

**Corrección recomendada.** En `returnFromWorkOrder`, rechazar materiales repetidos igual que en el despacho, o llevar un acumulado por recurso dentro del bucle (como `issuedNow` en `issueMaterialsTx:241`) y comparar contra `entregado − ya devuelto en esta solicitud`. Añadir al esquema `stockLines` un `refine` de unicidad. Añadir una prueba de servicio para este caso.

**Confianza.** Alta (ruta leída completa; no ejecutado).

---

### ALM-02 — OC con la misma línea de SolPed repetida: compra por encima de lo aprobado (Media)

**Descripción.** `createPurchaseOrder` valida cada línea contra el saldo por pedir de la línea de SolPed leído al inicio de la transacción. Si la misma `requisitionLineId` aparece dos veces, ambas pasan la comprobación con el mismo saldo y después `cacheOrderedQty` se incrementa dos veces. No hay comprobación de duplicados ni restricción en la base (`cacheOrderedQty ≤ toPurchaseQty` no existe; `purchase_order_lines` no tiene unicidad por `requisitionLineId`).

**Evidencia.**

```ts
// src/server/purchasing/purchase-order.service.ts:72-84
const byId = new Map(req.lines.map((l) => [l.id, l]));
const poLines = lines.map((l) => {
  const rl = byId.get(l.requisitionLineId);
  const pending = toOrder(rl);                       // siempre el valor inicial
  if (d(l.quantity).greaterThan(pending)) throw ...
  return { rl, quantity: l.quantity, unitPrice: l.unitPrice, lineTotal };
});

// :119-121
for (const l of poLines) {
  await tx.purchaseRequisitionLine.update({ where: { id: l.rl.id }, data: { cacheOrderedQty: { increment: dec(l.quantity) } } });
}
```

`toOrder` recorta a cero con `Math.max(0, …)` (`:47-48`), de modo que el exceso no se ve en ninguna pantalla: la SolPed pasa a ATENDIDA con normalidad. El esquema `purchaseOrderSchema` admite hasta 500 líneas sin unicidad (`operations.ts:161`).

**Escenario.** SolPed aprobada por Gerencia con 100 m de cable. Un usuario con `purchase_order:CREATE` envía a `createPurchaseOrderAction` dos líneas con la misma `requisitionLineId` y `quantity: 100`. La OC se emite por 200 m; cada línea de la OC admite después su propia recepción completa, así que entran 200 m al almacén. Con 500 líneas, 500 veces lo aprobado.

**Impacto.** La cantidad es el único dato de la SolPed que la aprobación realmente fija (el precio de la OC lo escribe el comprador sin tope, y la OC nace EMITIDA sin aprobación propia: A1-04). Este defecto anula ese control: se compromete gasto y se recibe mercadería por encima de lo aprobado, sin rastro visible en la SolPed.

**Corrección recomendada.** Rechazar `requisitionLineId` repetidos (o acumular por línea antes de validar). Añadir en la base `CHECK ("cacheOrderedQty" >= 0 AND "cacheOrderedQty" <= "toPurchaseQty")` en `purchase_requisition_lines`, igual que ya existe para `receivedQty` en `purchase_order_lines`.

**Confianza.** Alta.

---

### ALM-03 — `inventory:CREATE` permite crear stock valorizado y recursos del maestro (Media)

**Descripción.** El diseño separa «registrar movimientos» (`inventory:CREATE`) de «ajustar inventario» (`inventory:UPDATE`), y la creación de recursos del maestro (`resource:CREATE`). La importación de inventario rompe las dos separaciones:

1. Solo pide `inventory:UPDATE` cuando el plan contiene ajustes sobre stock que ya tiene historial en ese almacén. Un material sin movimientos en el almacén elegido entra como `SALDO_INICIAL` por la cantidad y el costo que diga la solicitud, con solo `inventory:CREATE`.
2. Crea recursos (`Resource` + `Material` o `Equipment`), su precio de lista y venta, historial de precios y unidades de medida, sin comprobar `resource:CREATE`.
3. Actualiza ubicación y unidades de fichas de equipo existentes, cuando la ficha se edita con `inventory:UPDATE` (`equipos/actions.ts:19`).

Además, crear un almacén también pide solo `inventory:CREATE` (`almacen/actions.ts:12`), y en un almacén nuevo ningún material tiene historial.

**Evidencia.**

```ts
// src/app/(erp)/almacen/importar/actions.ts:37-38
const user = await requirePermission("inventory", "CREATE");
const res = await confirmInventoryImport(user, payload, { canAdjust: hasPermission(user, "inventory", "UPDATE") });

// src/server/inventory/import.service.ts:210-213 — SALDO_INICIAL queda fuera del control
const adjustments = plan.filter((l) => l.category === "MATERIAL" && l.movement && l.movement.type !== "SALDO_INICIAL").length;
if (adjustments > 0 && !opts.canAdjust) throw ...

// src/lib/inventory/import-plan.ts:495-503 — sin historial: saldo inicial al costo del archivo
if (!hasHistory) { ... p.movement = { type: "SALDO_INICIAL", quantity: qty, unitCost: cost.c, ... } }

// src/server/inventory/import.service.ts:277-286 — recurso nuevo con precio derivado del costo del archivo
const code = await nextResourceCode(tx, "MATERIAL");
const price = priceResource({ category: "MATERIAL", listCost, marginOverride: null }, tiers, pricing.context);
const r = await tx.resource.create({ data: { code, name, category: "MATERIAL", ..., baseCost: dec(price.baseCost), unitPrice: dec(price.unitPrice), ... } });
```

Las filas las envía el navegador (H-07), así que ni siquiera hace falta un Excel.

**Escenario.** Un usuario con rol RESIDENTE (`inventory: VIEW,CREATE`; sin `inventory:UPDATE` ni permisos sobre `resource`):
1. Crea el almacén `OBRA-X` (`createWarehouseAction`).
2. Llama a `confirmInventoryImportAction` con filas que nombran materiales existentes (misma descripción, marca y modelo) con stock 1 000 y el costo que elija, y `warehouseId` de `OBRA-X`. Entran 1 000 und como `SALDO_INICIAL`.
3. Transfiere (`inventory:CREATE`) al almacén central: el ingreso entra al costo del saldo inicial y recalcula el costo promedio del central.
4. En la misma importación incluye filas nuevas: quedan creados materiales y equipos en el maestro, con `unitPrice` calculado a partir del costo enviado, disponibles para los APU.

**Impacto.** Quien solo debería despachar y recibir puede fabricar existencias, alterar el costo promedio de cualquier material y poblar el maestro de recursos (hasta 5 000 filas por llamada, sin acción de borrado masivo). Queda auditado (lote `INV-…` y `auditLog`), por eso Media y no Alta. LOGISTICA ya tiene todos los permisos; el rol afectado con la matriz por defecto es RESIDENTE.

**Corrección recomendada.** Exigir `inventory:UPDATE` para toda importación que genere movimientos (un saldo inicial es un ajuste positivo), o un permiso propio. Exigir `resource:CREATE` cuando el plan tenga ítems nuevos (`summary.newItems > 0`) e `inventory:UPDATE` cuando actualice fichas de equipo. Valorar si crear almacenes debe pedir `inventory:UPDATE` o `settings:UPDATE`.

**Confianza.** Alta.

---

### ALM-04 — OC con recepción parcial sin salida; el saldo no entregado no se puede volver a pedir (Media)

**Descripción.** La única transición de salida de una OC, aparte de recibir, es `cancelPurchaseOrder`, que exige estado EMITIDA y cero recepciones. No existe función para cerrar una OC en RECEPCION_PARCIAL (el estado `CERRADA` está en el enum y en un filtro de listado, pero ningún código lo asigna). Una SolPed con OC emitida tampoco se puede anular (`cancelRequisition` solo admite BORRADOR, PENDIENTE_APROBACION y APROBADA).

Consecuencia en el plan de abastecimiento: lo pedido en SolPed no anuladas se descuenta siempre de lo pendiente por pedir, se haya recibido o no.

**Evidencia.**

```ts
// src/server/purchasing/purchase-order.service.ts:226
if (po.status !== "EMITIDA" || po.lines.some((l) => l.receivedQty.gt(0))) throw new BusinessError(`La ${po.number} ya tiene recepciones o no está emitida: no se puede anular.`);

// src/server/logistics/requisition.service.ts:119
where: { id: requisitionId, status: { in: ["BORRADOR", "PENDIENTE_APROBACION", "APROBADA"] } },

// src/server/logistics/supply-plan.ts:76-79 — todo lo solicitado, sin mirar lo recibido
db.purchaseRequisitionLine.findMany({ where: { resourceId: { in: ids }, requisition: { quoteId, status: { not: VOID_REQUISITION } } }, select: { resourceId: true, toPurchaseQty: true } }),

// src/lib/engine/consolidation.ts:178-179
const net = toProcure.minus(requested);
const pending = viaRequisition && net.isPositive() ? roundTo(net, policy.quantity) : ZERO;
```

Búsqueda de `"CERRADA"` en `src/server/purchasing`, `src/app/(erp)/logistica` y `src/components/purchasing`: solo aparece en `purchasing.queries.ts:42` (filtro de listado).

**Escenario.** OC por 100 und; el proveedor entrega 80 y no entregará el resto. La OC queda en RECEPCION_PARCIAL para siempre: sigue contando en «OCs por recibir», en «Monto de OCs abiertas», como vencida, y como «en tránsito» (`onOrder`) para otras cotizaciones que usen el mismo material (`supply-plan.ts:65-72`), que por tanto piden de menos. Para el proyecto, las 20 und faltantes no aparecen como pendientes de pedir (la SolPed sigue contando 100 solicitadas y su línea tiene `cacheOrderedQty = 100`), así que no se puede generar una nueva SolPed ni otra OC por ellas desde el sistema.

El mismo bloqueo ocurre si el material recibido se pierde o se ajusta a la baja: `requested` sigue cubriendo la necesidad.

**Impacto.** Proceso de compras sin salida para un caso habitual (entrega incompleta). Obliga a manipular datos fuera del sistema o a recibir cantidades que no llegaron para poder cerrar, lo que falsea el stock.

**Corrección recomendada.** Añadir «Cerrar OC» para RECEPCION_PARCIAL (con motivo, permiso `purchase_order:UPDATE` o APPROVE): pasa a CERRADA y devuelve a la línea de SolPed lo no recibido (`cacheOrderedQty -= quantity − receivedQty`), recalculando el estado de la SolPed. En `stockPositions`, contar como «solicitado» solo lo que sigue vivo (por pedir + en OC abiertas), no lo ya recibido.

**Confianza.** Alta sobre la ausencia de la transición y la fórmula; el efecto sobre otras cotizaciones está deducido del código, no ejecutado.

---

### ALM-05 — Reservas que no se consumen ni se reponen (Media)

**Descripción.** La reserva es por (OT, almacén, material). Dos casos dejan el stock libre mal calculado:

1. **Despacho desde otro almacén.** `consumeReservation` solo descuenta la reserva del almacén desde el que sale el vale. Si la OT tiene reservadas 10 und en el central y se le despachan 10 und desde un almacén de obra, el requerimiento queda cubierto pero la reserva del central sigue ACTIVA hasta que la OT se cierre. Esas 10 und no se pueden despachar a otra OT, transferir ni ajustar a la baja.
2. **Devolución.** `returnFromWorkOrder` reingresa el material como stock libre y no toca la reserva (que el despacho ya marcó como atendida). El saldo pendiente de la OT vuelve a subir, pero el material devuelto puede llevárselo otra OT.

**Evidencia.**

```ts
// src/server/inventory/stock.service.ts:180-183
async function consumeReservation(tx, workOrderId, warehouseId, resourceId, quantity) {
  const key = { workOrderId_warehouseId_resourceId: { workOrderId, warehouseId, resourceId } };
  const r = await tx.reservation.findUnique({ where: key });
  if (!r || r.status !== "ACTIVA") return;

// :267 — se llama solo con el almacén del vale
await consumeReservation(tx, wo.id, line.warehouseId, line.resourceId, line.quantity);
```

En `returnFromWorkOrder` (`:301-357`) no hay ninguna llamada a `reserveForWorkOrder` ni actualización de `issuedQty`. Las reservas solo se liberan al cerrar o facturar la OT (`work-order.service.ts:198`, `:238`).

**Escenario (caso 1).** OT-A adjudicada: se reservan 10 und en CENTRAL. Llega una compra al almacén OBRA-A; por error o por conveniencia se despachan las 10 und desde OBRA-A. La OT-B necesita ese material: el central muestra físico 10, libre 0, y el despacho se rechaza con «reservado para otras OT 10» durante toda la ejecución de la OT-A, aunque esta ya no tiene nada pendiente de entrega.

**Impacto.** Stock inmovilizado sin motivo y compras innecesarias (el plan de abastecimiento de otros proyectos descuenta esas reservas, `supply-plan.ts:59-62`). En el caso 2, la OT pierde la prioridad sobre un material que ya tenía asignado.

**Corrección recomendada.** Tras cada despacho, recalcular las reservas de la OT para ese material en todos los almacenes: si `pendiente de entrega < Σ reservas activas`, reducir o liberar el exceso. En la devolución, volver a reservar para la OT lo devuelto hasta cubrir su pendiente (si la OT sigue abierta).

**Confianza.** Alta.

---

### ALM-06 — Equipos: estado EN_OBRA que no se limpia y despacho sin bloqueo (Baja)

**Descripción.** Tres defectos del ciclo de despacho de equipos:

1. **Cierre de OT.** Ni `changeWorkOrderStatus` (CERRAR) ni `registerInvoice` tocan los equipos. Un equipo despachado sigue EN_OBRA y vinculado a una OT cerrada o facturada hasta que alguien lo devuelva a mano. Las únicas escrituras de `currentWorkOrderId` están en `equipment.service.ts:49`, `:127`, `:134` y `ssoma/records.service.ts:298`.
2. **Redespacho sin retorno.** `dispatchEquipment` no comprueba que el equipo ya esté EN_OBRA en otra OT: lo reasigna directamente. La OT anterior lo pierde de su lista de equipos en obra (`daily-log-resources.ts:81`), y sus partes diarios posteriores ya no pueden declararlo.
3. **Sin bloqueo.** El equipo se lee con `findFirst` y se actualiza sin `FOR UPDATE` ni condición sobre el estado leído. Dos despachos simultáneos a OT distintas terminan ambos con «ok»; gana el último y quedan dos entradas de auditoría contradictorias. `saveEquipmentField` lee el estado fuera de la transacción (`:20`), con el mismo problema.

**Evidencia.**

```ts
// src/server/inventory/equipment.service.ts:118-127
if (input.workOrderId) {
  if (eq.status === "BAJA") throw ...
  if (eq.status === "EN_MANTENIMIENTO") throw ...
  // no hay comprobación de eq.status === "EN_OBRA"
  ...
  await tx.equipment.update({ where: { id: eq.id }, data: { status: "EN_OBRA", currentWorkOrderId: wo.id } });
```

Observación relacionada: un equipo importado con `units > 1` (lote sin serie) tiene un único estado y una única OT; no se puede despachar parte del lote.

**Impacto.** El catálogo muestra como ocupados equipos de obras terminadas y permite «mover» un equipo que otra obra está usando sin que nadie lo devuelva. Sin efecto contable (los equipos no llevan kardex).

**Corrección recomendada.** Al cerrar o facturar la OT, devolver sus equipos a OPERATIVO (o impedir el cierre mientras tenga equipos en obra). En `dispatchEquipment`, rechazar si ya está EN_OBRA en otra OT («devuélvalo primero») y hacer la actualización condicional (`updateMany` con `where: { id, status: <leído>, currentWorkOrderId: <leído> }`) o bloquear la fila.

**Confianza.** Alta en 1 y 2; media en 3 (condición de carrera deducida, no reproducida).

---

### ALM-07 — Precios de compra y de cotización visibles con solo `inventory:VIEW` (Baja)

**Descripción.** Dos pantallas de Almacén muestran datos de otros módulos a quien solo tiene `inventory:VIEW`:

1. **Recepciones.** El listado muestra el total de cada OC abierta y el detalle muestra proveedor (con RUC), precio unitario por línea y tipo de cambio. La página solo usa `purchase_order:VIEW` para decidir si pinta el botón «Ver OC».
2. **Kardex por OT.** Con `?ot=<id>` se muestra el precio unitario del APU de la cotización, el total presupuestado y la variación. No se comprueba `quote:VIEW`, `apu:VIEW` ni `work_order:VIEW` (este último solo oculta enlaces).

**Evidencia.**

```ts
// src/app/(erp)/almacen/recepciones/page.tsx:18 y :136
if (!user || !hasPermission(user, "inventory", "VIEW")) notFound();
<td className={NUM}>{fmt.currency(o.total, o.currency)}</td>

// src/components/inventory/receipt-form.tsx:84
<td className={NUM}>{fmt.money(l.unitPrice)}</td>

// src/app/(erp)/almacen/kardex/[resourceId]/page.tsx:94
<StatCard label="Presupuestado (P.U. cotización)" value={fmt.currency(ot.budgetDelivered)} hint={`P.U. ${fmt.money(ot.quotePrice)} · Total presupuestado ${fmt.currency(ot.budgetTotal)}`} />
```

**Escenario.** Un usuario con rol SSOMA (`inventory: VIEW`; sin `purchase_order`, `quote` ni `apu`) abre `/almacen/recepciones` y ve importes y proveedores de todas las OC abiertas; abre `/almacen/kardex/<material>?ot=<OT>` y ve a qué precio unitario se cotizó ese material al cliente. RESIDENTE tampoco tiene `purchase_order:VIEW` y ve lo primero.

**Impacto.** Divulgación interna de condiciones de compra y de precios de cotización a roles que la matriz excluye de esos módulos. Solo lectura.

**Corrección recomendada.** En recepciones, enviar precio unitario, total y tipo de cambio solo si el usuario tiene `purchase_order:VIEW` (filtrarlo en la consulta, no solo en el JSX: `ReceiptForm` es un componente cliente y recibe el objeto completo). En el kardex, calcular y devolver el bloque `quote` solo con `quote:VIEW` o `apu:VIEW`.

**Confianza.** Alta.

---

### ALM-08 — Recepción con una línea repetida termina en error 500 (Baja)

**Descripción.** `receivePurchaseOrder` tiene el mismo patrón de ALM-02: valida cada línea contra `pl.receivedQty` leído al inicio. Aquí la base sí protege (`CHECK ("receivedQty" <= "quantity")`, migración `20261109000000…:69`), de modo que no hay sobre-recepción. Pero la violación llega como error de Prisma, que `toFailure` no reconoce y relanza: el usuario ve un error genérico de servidor en lugar de un mensaje de negocio. Si la suma de las líneas repetidas no supera lo pendiente, la recepción se registra como dos movimientos del mismo material con la misma nota de ingreso, lo que es correcto en cantidades.

**Evidencia.**

```ts
// src/server/purchasing/purchase-order.service.ts:172-179
for (const l of lines) {
  const pl = byId.get(l.lineId);
  const pending = toNum(d(pl.quantity.toString()).minus(d(pl.receivedQty.toString())));   // valor inicial
  if (d(l.quantity).greaterThan(pending)) throw new BusinessError(...);
  await tx.purchaseOrderLine.update({ where: { id: pl.id }, data: { receivedQty: { increment: dec(l.quantity) } } });
```

**Escenario.** Pendiente 10; solicitud con `[{lineId: L, quantity: 6}, {lineId: L, quantity: 6}]`. La segunda actualización viola el `CHECK`; la transacción se revierte y la acción lanza una excepción no controlada.

**Impacto.** Solo experiencia de usuario y ruido en los registros de error. Sin daño a los datos.

**Corrección recomendada.** Rechazar `lineId` repetidos con un `BusinessError`. Opcionalmente, traducir en `toFailure` las violaciones de `CHECK` (código P2010/23514 de PostgreSQL) a un mensaje legible.

**Confianza.** Alta.

---

### ALM-09 — Límites de los esquemas (Baja)

Cuatro casos verificados; ninguno corrompe datos, pero producen errores 500 o datos inesperados.

1. **Importe que desborda la columna.** `purchaseOrderSchema` admite `quantity ≤ 1e9` y `unitPrice ≤ 1e10` (`operations.ts:8`, `:161`). Su producto (hasta 1e19) no cabe en `lineTotal`, `subtotal` ni `total`, que son `Decimal(18,4)` (máximo 1e14). PostgreSQL rechaza el `INSERT` y `toFailure` relanza: error 500. Además el total se calcula con multiplicación en coma flotante (`r2(l.quantity * l.unitPrice)`, `purchase-order.service.ts:81`), mientras el resto del módulo usa `Decimal`.
2. **Fechas imposibles.** `isoDate` es solo una expresión regular (`operations.ts:7`). `2026-02-31` pasa y `new Date("2026-02-31T00:00:00Z")` da el 3 de marzo (comprobado con Node): la OC se guarda con una fecha de entrega distinta de la escrita. `2026-13-01` pasa y produce `Invalid Date`, que Prisma rechaza: error 500. Afecta a `deliveryDate` de la OC (`purchase-order.service.ts:100`) y a `requiredDate` de la SolPed (`requisition.service.ts:65`, con el mismo patrón en `insumos/actions.ts:13`). Tampoco se impide una fecha de entrega pasada.
3. **Precio unitario 0 en materiales.** La OC admite `unitPrice: 0` (`min(0)`). Al recibirla, el material entra al kardex a costo 0 y baja el costo promedio del almacén sin ningún aviso (la importación sí avisa de los ingresos a costo 0).
4. **Números enormes en la importación.** `parseLocaleNumber` acepta notación científica (`Number("1e30")`, `src/lib/utils.ts:40`) y `analyzeRow` solo rechaza negativos y no numéricos (`import-plan.ts:272-279`). Un stock o costo de `1e30` llega a `postMovement` y desborda `Decimal(18,6)`: la transacción completa se revierte con un error 500 que no dice qué fila falló.

Relacionado: `saveEquipmentFieldAction` hace `JSON.parse(raw)` sin capturar (`equipos/actions.ts:27`); un `payload` mal formado da error 500 en vez de «Solicitud inválida».

**Corrección recomendada.** Acotar `unitPrice` y `quantity` de modo que el producto quepa (por ejemplo cantidad ≤ 1e7 y precio ≤ 1e7) y calcular totales con `Decimal`. Validar fechas con un `refine` que reconstruya la fecha y compare (`new Date(s).toISOString().slice(0,10) === s`). Exigir precio > 0 en líneas de material o pedir confirmación. En la importación, añadir un tope de cantidad y costo por fila como error de fila.

**Confianza.** Alta (1, 2 y 4 confirmados leyendo tipos de columna y con Node; no ejecutados contra la base).

---

### ALM-10 — Transferencias cruzadas simultáneas pueden interbloquearse (Baja)

**Descripción.** `transferStock` bloquea por cada línea primero la fila de stock del almacén de origen y luego la del destino. Una transferencia A→B y otra B→A del mismo material, a la vez, toman los bloqueos en orden inverso. PostgreSQL detecta el interbloqueo y aborta una de las dos; ese error no es un `BusinessError`, así que la acción responde con error 500. Lo mismo puede ocurrir entre dos vales o transferencias con los mismos materiales en distinto orden de líneas (el orden lo decide el cliente).

**Evidencia.**

```ts
// src/server/inventory/stock.service.ts:373-377
for (const line of lines) {
  const out = await postMovement(tx, user.id, { ...line, warehouseId: input.fromWarehouseId, type: "TRANSFERENCIA_SALIDA", ... });   // bloquea origen
  await postMovement(tx, user.id, { ...line, warehouseId: input.toWarehouseId, type: "TRANSFERENCIA_INGRESO", ... });                 // luego destino
```

**Impacto.** Error esporádico para uno de los dos usuarios; la transacción abortada se revierte entera, sin stock a medias. Improbable con pocos usuarios de almacén.

**Corrección recomendada.** Bloquear todas las filas de stock implicadas al inicio de la transacción en un orden fijo (por `warehouseId`, `resourceId`), o reintentar una vez ante el error de interbloqueo (40P01) y, si persiste, devolver un mensaje de negocio.

**Confianza.** Media: el orden de bloqueo está leído; el interbloqueo no se reprodujo.

---

### ALM-11 — Cobertura de pruebas y código sin uso (Baja)

**Descripción.** Las 34 pruebas del área cubren solo funciones puras (`valuation.ts`, reglas y plan de importación, estado de stock de equipos). No hay ninguna prueba de `stock.service.ts`, `purchase-order.service.ts`, `requisition.service.ts`, `equipment.service.ts` ni `import.service.ts`. Las ramas donde están los defectos de este informe no tienen cobertura:

- devolución con líneas repetidas (ALM-01) y OC o recepción con líneas repetidas (ALM-02, ALM-08);
- despacho que consume reserva de un almacén distinto del reservado (ALM-05);
- anulación de OC y recálculo del estado de la SolPed; recepción en dólares; reserva automática al recibir;
- importación con permiso parcial (`canAdjust: false`) y con cambio entre vista previa y confirmación (`expected`).

Código y estados sin uso, que aparentan controles o flujos que no existen:
- `allocateAcross` (`valuation.ts:97`) solo lo usan las pruebas.
- Estados `PENDIENTE_APROBACION` y `EN_COTIZACION` de SolPed, y `BORRADOR` y `CERRADA` de OC: ningún código los asigna (la SolPed pasa de BORRADOR a APROBADA; la OC nace EMITIDA).
- `igvRate` de `CreatePurchaseOrderInput` (`purchase-order.service.ts:39`, `:86`): el esquema no lo incluye, el IGV es siempre 18 %.
- `Warehouse.workOrderId` (almacén de obra de una OT): `createWarehouse` no lo asigna, así que el «almacén sugerido» de `loadPurchaseOrderForm` (`purchasing.queries.ts:389`) nunca es el de obra. Tampoco hay acción para editar o desactivar un almacén.

**Corrección recomendada.** Pruebas de integración de los servicios contra una base de pruebas (o con el cliente Prisma simulado) para los casos listados; retirar o implementar los estados y parámetros sin uso.

**Confianza.** Alta.

---

## 4. Sospechas (no verificadas)

- **S-ALM-01 — Importaciones grandes que agotan la transacción.** El esquema admite 5 000 filas (`import-plan.ts:621`), pero la transacción tiene un tope de 180 s y el propio comentario estima «200 filas ≈ 2 000 consultas» (`import.service.ts:339-340`). Además, `nextResourceCode` lee todos los códigos del maestro con ese prefijo en cada recurso nuevo (`resources.data.ts:18`), con coste cuadrático. Un inventario con miles de ítems nuevos probablemente falle por tiempo; al ser una sola transacción no deja datos a medias, pero el usuario no puede importar. No medido.
- **S-ALM-02 — Fecha de emisión de la OC en UTC.** `issueDate` es `@db.Date @default(now())` (`schema.prisma`, modelo `PurchaseOrder`) y `createPurchaseOrder` no la fija. El resto del sistema usa `todayInLima()`. Una OC emitida después de las 19:00 de Lima quedaría fechada al día siguiente. No se comprobó con qué zona horaria resuelve `now()` la instalación.

---

## 5. No cubierto

- **Ejecución real.** Ningún hallazgo se reprodujo contra la aplicación ni la base. ALM-01 y ALM-02 son los que más conviene confirmar con una prueba de servicio.
- **Componentes cliente** de `src/components/inventory/**`, `src/components/purchasing/**` y `src/components/logistics/**`: solo fragmentos de `receipt-form.tsx` y `purchase-order-form.tsx`. No se revisó validación en cliente, redondeos de pantalla ni accesibilidad.
- **Páginas** de `almacen/**` y `logistica/**`: se comprobó la guarda de las 13 y los importes mostrados en 4; el resto del JSX no se leyó.
- **`src/server/logistics/insumos.queries.ts`**, `inventory.queries.ts` líneas 1-59 (`listWarehouses`, `activeReservations`) y `purchasing.queries.ts` líneas 1-49: no leídos.
- **`src/server/inventory/equipment-photos.ts`** y la ruta `api/equipos/[resourceId]/foto/[kind]`: ya cubiertas por el agente 2; aquí solo se comprobó la guarda de la ruta.
- **`src/lib/inventory/import-parse.ts`** líneas 1-54 (`cellText`, constantes) y el comportamiento de exceljs (H-03 del agente 2).
- **Consumo de materiales en partes diarios** (`daily-log.service.ts`) y su efecto sobre devoluciones: solo se leyó `consumedInDailyLogs`.
- **Motor de cálculo** (`explodeResources`, `loadCalcInput`, `calculateQuote`): se tomó como correcto el requerimiento que devuelve.
- **Maestro de recursos y proveedores** (`masters/resources.service.ts`, `parties.service.ts`): fuera de este grupo.
- **Cotizaciones de proveedor** (`SupplierQuote`, `SupplierQuoteReview`): los modelos existen en el esquema, pero no se encontró código que los use dentro del alcance.
- **Estado real de la base**: no se comprobó que las restricciones `CHECK` y el trigger del kardex estén aplicados en la instalación.

---

## 6. Revisado sin hallazgos

- **Guardas de permiso.** Las 9 Server Actions del grupo empiezan con `requirePermission` y el recurso y la acción corresponden a lo que hacen (salvo lo indicado en ALM-03 y, ya reportado, A1-04 y A1-11). En `stockMovementAction` el permiso se decide con `input.kind` antes de validar, pero el ajuste solo se ejecuta si `kind === "AJUSTE"`, que es exactamente la condición que exige `inventory:UPDATE`: no hay forma de ajustar con CREATE por esa vía. Las 13 páginas comprueban su permiso en la propia página (no dependen del layout; A1-01 no aplica aquí).
- **Stock negativo y concurrencia.** Toda variación pasa por `postMovement`, que bloquea la fila de saldo (`INSERT … ON CONFLICT DO NOTHING` + `SELECT … FOR UPDATE`) antes de leerla; las reservas se crean con la misma fila bloqueada, así que el cálculo de stock libre es coherente. Despachos y devoluciones bloquean además la OT; OC y recepciones bloquean la SolPed y la OC. La base respalda con `CHECK (quantity >= 0)`.
- **Doble despacho / sobre-despacho.** El vale rechaza materiales repetidos, acumula lo emitido en la misma solicitud y limita cada línea al pendiente de entrega (requerido − entregado neto). Las salidas solo consumen stock libre más lo reservado para la propia OT.
- **Sobre-recepción.** Limitada por línea en el servicio y por `CHECK` en la base (ver ALM-08 para el mensaje).
- **Costo promedio.** `applyMovement` usa `Decimal` en todo el cálculo; no hay división por cero (la cantidad de un ingreso es siempre > 0 tras redondear a 6 decimales, y `averageIssueCost` devuelve 0 si no hay cantidad); rechaza costo negativo y cantidad ≤ 0; las salidas salen al promedio vigente y no lo alteran. La transferencia ingresa al costo con que salió. La recepción en dólares convierte con el tipo de cambio de la OC, que el esquema obliga a informar.
- **Cantidades y costos del cliente.** La SolPed se recalcula en el servidor con la cotización bloqueada (no usa cantidades del navegador). El costo de las salidas y de las devoluciones lo calcula el servidor. El precio de la OC sí lo escribe el comprador, por diseño (ver A1-04).
- **Asignación masiva.** Todos los esquemas son objetos zod cerrados y los servicios construyen `data` campo a campo. `saveEquipmentField` no permite pasar a EN_OBRA ni tocar costos o tarifas.
- **IDOR.** No existe un modelo de propiedad por almacén ni por OT para los roles con permisos de inventario (el supervisor de campo, único rol con alcance por OT, no tiene ningún permiso de `inventory`, `requisition` ni `purchase_order`). Las líneas de OC y de recepción se validan contra su SolPed u OC; la partida de un despacho se valida contra las tareas de la OT.
- **Transiciones de estado.** SolPed: aprobar y anular usan actualización condicional por estado (no hay doble aprobación ni anulación tras emitir OC). OC: no se anula con recepciones ni se recibe si no está EMITIDA o RECEPCION_PARCIAL. Despacho solo a OT abiertas; devolución solo a OT no cerradas.
- **Kardex inmutable.** Trigger `BEFORE UPDATE OR DELETE` sobre `inventory_movements`; ningún código del módulo intenta modificar o borrar movimientos. No hay acciones de borrado en este grupo.
- **Importación, atomicidad.** Una sola transacción con las filas de saldo bloqueadas; el plan se recalcula en el servidor; los errores de fila bloquean todo el lote; las filas repetidas del archivo se agrupan y la solicitud rechaza identificadores de fila repetidos; el ajuste negativo respeta las reservas; un cambio entre vista previa y confirmación se detecta con `expected` (opcional) y la colisión de códigos con P2002. No queda nada a medias.
- **Correlativos.** `nextNumber` usa `upsert` dentro de la transacción: dos documentos no reciben el mismo número.
- **Revalidación.** Cada acción revalida `/almacen` y, cuando corresponde, `/logistica`, `/operaciones`, `/dashboard` y `/cotizaciones`. No se encontró ninguna pantalla afectada que quede sin revalidar, salvo la lista de SolPed tras `generateRequisitionAction` (revalida solo la pestaña Insumos; `/logistica` es dinámica por la lectura de sesión, así que no muestra datos viejos).
