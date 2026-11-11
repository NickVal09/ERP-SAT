# ERP SAT — Cotizaciones por APU, Logística (MM) y Operaciones (PM)

Plataforma web que reemplaza las hojas de cálculo interconectadas (Catálogos,
Rendimientos, APU, Req. HH/Mat/Equ/Sub, GG, Utilidad, FCC) por un sistema
auditable, multiusuario y en tiempo real.

**Stack:** Next.js 15 (App Router) · TypeScript estricto · Tailwind + shadcn/ui ·
TanStack Table · PostgreSQL + Prisma · Auth.js v5 (RBAC) · decimal.js · Vitest

## Puesta en marcha

### En el PC de SAT (entorno autocontenido en `D:\Sat\Sat`)

No usa instalaciones globales ni el PATH del sistema:

| Carpeta | Contenido |
|---|---|
| `D:\Sat\Sat\tools\node22` | Node.js 22.23.4 portátil (npm 10.9) |
| `D:\Sat\Sat\tools\pgsql17` | PostgreSQL 17.11 portátil (`initdb`, `pg_ctl`, `postgres`) |
| `D:\Sat\Sat\db_data` | clúster de datos (puerto 5432, solo localhost; registro en `postgres.log`), base `erpsat`, rol `erpsat` |
| `D:\Sat\Sat\tools\npm.cmd` | npm con ese Node (lo usa `.claude/launch.json`) |
| `D:\Sat\Sat\tools\entorno.cmd` | abre una consola con node/npm/npx y las herramientas de PostgreSQL en el PATH |

`npm run dev` arranca PostgreSQL por sí solo si no está en marcha (`predev`), y
luego Next.js en http://localhost:3000. PostgreSQL sigue en marcha aunque se
detenga el servidor web; `npm run db:stop` lo detiene y `npm run db:status`
muestra su estado. Las credenciales están en `.env` (`DATABASE_URL` para la
aplicación, `DATABASE_ADMIN_URL` para el superusuario `postgres`).
**Respaldo:** `npm run backup [-- --destino E:\Respaldos]` detiene PostgreSQL,
copia `db_data` y `storage/` a `D:\Sat\Sat\backups\AAAAMMDD-HHMMSS` (con
manifiesto y LEEME) y lo vuelve a iniciar. `npm run restore -- <carpeta> --simular`
muestra los pasos; `--confirmar` restaura renombrando lo actual a
`*.antes-<fecha>` (no borra nada). Detenga `npm run dev` antes. El `.env` no se
incluye: respáldelo aparte. **Usuarios por consola:** `npm run users -- list |
create <correo> "<Nombre>" <ROL[,ROL]> | roles <correo> <ROLES> |
reset-password <correo> | disable <correo> | enable <correo>` (muestra una sola
vez la contraseña temporal).

### En otro equipo

Requisitos: Node.js 22 LTS y PostgreSQL 15+ (probado con 17).

```bash
cp .env.example .env              # completar DATABASE_URL, AUTH_SECRET, SEED_ADMIN_PASSWORD (≥ 12 caracteres)
npm install
npm run db:deploy                 # prisma migrate deploy: esquema + triggers de bloqueo (no use db push: omite los triggers)
npm run db:seed                   # roles, recursos, proveedores, cliente, calendario 2026–2027 y cotizaciones demo SAT-26-PE-0001/0002
npm test                          # motor de cálculo
npm run dev                       # http://localhost:3000 → /login → /cotizaciones
```

Usuario inicial: `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` del `.env` (rol ADMIN).
Si define `SEED_DEMO_PASSWORD`, el seed crea además `comercial@`, `gerencia@` y
`finanzas@sat.local` (un firmante por etapa), `almacen@sat.local` (Logística) y
`residente@sat.local` (Residente), y el Almacén Central con stock inicial de tres materiales
(cable NYY, tablero, bandeja) para probar el cruce stock vs. compra.
`SIGNATURE_SECRET` es obligatorio
para firmar aprobaciones y no debe rotarse (invalida la verificación de firmas).
Si cambia `prisma/sql/quote_lock_triggers.sql`, cree una migración nueva con
`npx prisma migrate dev --create-only` y pegue el SQL; no edite migraciones aplicadas.

Los FCC oficiales se guardan en `storage/documents/fcc/AAAA/` (o en
`DOCUMENT_STORAGE_DIR`). Esa carpeta **es el archivo de documentos emitidos**:
inclúyala en el respaldo junto con la base de datos (la BD guarda el número y el
SHA-256 de cada archivo; sin el archivo, el documento figura como "Sin archivo").
Los datos de la empresa que encabezan el FCC (logo, RUC, dirección, teléfono,
firma) los completa un ADMIN en *Cotización → FCC → Datos de la empresa*. El
logo (PNG o JPG ≤ 1 MB) se guarda en `storage/documents/company/` con su SHA-256;
si el archivo falta o cambió, el FCC sale sin logo y la pantalla lo avisa.

**Maestros → Recursos** es el catálogo que alimenta los APU: una ficha por
categoría (cargo de MO con sus cargas sociales, equipo con tarifa IMA o directa,
material, subcontrato) que muestra en vivo costo base → factor → precio APU.
Cada cambio de precio queda en el historial con su origen (lista, cotización de
proveedor, OC, manual). **Maestros → Márgenes** define los tramos de factor por
categoría (lo cambia un ADMIN); al guardar se recalcula el precio APU de los
recursos afectados. Nada de esto cambia las cotizaciones existentes: cada APU
congela su precio hasta usar *Actualizar precios* en el presupuesto.

**Maestros → Calendario** define los días laborables y los feriados con los que
se cuentan los días hábiles del plazo (GG por día hábil). Trae los feriados
nacionales del Perú de cualquier año (incluida la Semana Santa, calculada) con
«Cargar nacionales»; los locales se agregan tocando el día. Los borradores usan
el calendario vigente (la pantalla avisa cuáles cambian de días hábiles); al
enviar una cotización a aprobación se **congela** su calendario
(`frozenCalendar`: máscara + feriados del plazo), así que editar feriados nunca
altera lo firmado. Al volver a borrador se descarta y usa el vigente.

**Maestros → Clientes** (los gestiona Comercial) guarda la razón social, el RUC
y la dirección que imprime el FCC, más los contactos a quienes se dirige la
cotización; la ficha lista sus cotizaciones (última revisión de cada una).
**Maestros → Proveedores** (Logística) guarda contacto, condición de pago y
calificación, y muestra qué materiales y subcontratos lo tienen como proveedor y
los precios registrados con él. El RUC se valida con su dígito verificador
(módulo 11) al crearlo o cambiarlo; queda fijo cuando el cliente tiene
cotizaciones emitidas o el proveedor tiene compras. Lo que ya se usa no se
elimina: se desactiva y deja de ofrecerse, sin cambiar lo registrado. Las
pestañas de Maestros se muestran según los permisos de cada rol.

**Cotizaciones → + Nueva Cotización** (`/cotizaciones/nueva`, permiso
`quote:CREATE`) crea la Rev A en borrador sin pasar por el APU: código
correlativo sugerido `SAT-AA-PE-NNNN` (editable y único en todas las revisiones),
cliente de la lista o nuevo (RUC + razón social, queda en Maestros), contacto,
proyecto, fecha de emisión, validez (15/30 días u otra), moneda (USD por
defecto; el tipo de cambio es referencial, no convierte precios), plazo de
ejecución en días calendario (con inicio opcional → fecha de término) y
responsable (por defecto quien la crea). Los ítems se capturan como lista:
títulos, subtítulos y partidas se **autonumeran** según el orden (01.00.00 →
01.01.00 → 01.01.01) y cada partida lleva unidad, cantidad y **precio unitario
directo**. El total (Subtotal + IGV configurable) se calcula con el mismo motor
y el servidor lo recalcula todo al crear. Luego se abre el editor con el aviso
«Cotización … creada».

**Precio unitario directo.** Una partida se cotiza con su APU *o* con un precio
directo (`WbsItem.directUnitPrice`), nunca con ambos. En el editor, *Usar precio
directo* descarta el APU (con confirmación) y *Armar APU* vuelve al análisis.
Las partidas con precio directo no aportan a MO/materiales/equipos, a la
explosión de insumos ni a las horas-hombre; en el FCC figuran como servicio y en
el resumen del editor como «Precio directo». La cotización rápida usa GG,
utilidad y descuento en 0 (el precio ya es de venta); se pueden cambiar después.

**Cotización en Word.** *Presupuesto → Word* o *FCC → Descargar Word*
(`/api/export/docx/[quoteId]`, generado con `docx` en
`src/lib/export/word-generator.ts`): cabecera con el logo y el código/revisión,
datos generales (SAT INDUSTRIALES S.A.C., RUC 20539249640, cliente, proyecto,
moneda, plazo, validez), alcance, presupuesto (Ítem · Descripción · Und. ·
Metrado · P.U. · Subtotal + Subtotal, IGV y Total), condiciones comerciales,
exclusiones, observaciones y firma; tablas con cabecera #0A2540 y texto blanco,
pie «SAT INDUSTRIALES S.A.C. · Soluciones en Automatización & Tecnología» con
número de página. Usa el mismo cálculo que el FCC; no se registra como emitido y,
si la revisión no está aprobada, lleva la leyenda del estado (BORRADOR).

**Presupuesto en Excel.** *Presupuesto → Excel* (`/api/export/xlsx/[quoteId]`,
`quote:EXPORT`, generado con `exceljs` en `src/lib/export/excel-generator.ts`):
hojas Resumen (partidas, CD, GG, Utilidad, IGV, Total y una fila de control
«Diferencia» que debe dar 0,00), Desagregado (MO · Materiales · Equipos ·
Subcontratos por partida), APU (cuadrilla, rendimiento, cantidades, precios) y
Req. HH / Mat / Equ / Sub. Todo con **fórmulas nativas** que replican el redondeo
del motor (cantidades 4 decimales, montos 2) y el resultado del ERP en caché; las
pruebas recalculan cada fórmula (`src/lib/export/__tests__/formula-eval.ts`).

**Adjudicación → Orden de Trabajo.** Al pasar una cotización a *ADJUDICADA* se
generan en la misma transacción: la OT (una tarea por partida con metrado, HH y
costo presupuestados), las **reservas** de stock libre de los almacenes activos
(central primero) y una **SolPed** con los materiales que faltan. Si una
cotización adjudicada antigua no tiene OT, se genera en *Operaciones*.

**Almacén** (`/almacen`, permiso `inventory`): stock por material con físico,
reservado (reservas activas de OT), disponible y alerta de stock mínimo
(`Material.minStock`); almacenes; **despachos** a obra contra el Req. Mat de la
cotización (no se despacha más que el saldo pendiente, consume primero la
reserva de la OT y no toma stock reservado para otras OT); **devoluciones** (al
costo con que se cargaron); **recepciones** contra la OC (no más que lo
pendiente, con guía de remisión; lo recibido se reserva a la OT si aún le falta);
transferencias y ajustes con motivo; **Kardex** por material valorizado a
**costo promedio ponderado**, o a **P.U. de cotización** para comparar lo
entregado a una OT contra su presupuesto. El kardex es de solo inserción (trigger
`trg_inventory_movements_immutable`): los errores se corrigen con devoluciones o
ajustes. Numeración: NI, VS, DV, TR, AJ.

**Logística** (`/logistica`): SolPed (aprobar, anular) y órdenes de compra
(emitir desde la SolPed aprobada con proveedor, almacén de destino, moneda y
precios; IGV 18 %; anular si no tiene recepciones). La OC hereda la OT de la
SolPed.

**Operaciones** (`/operaciones`, permiso `work_order`): panel de la OT con avance
físico, valor ganado, costo real, CPI, **metrado ejecutado vs. presupuestado** por
partida, **HH reales vs. cotizadas** (Req. HH) y costo real (MO + equipos +
materiales despachados + servicios recibidos) vs. costo directo presupuestado;
materiales requeridos / reservados / entregados / pendientes; parte diario
(avance, personal con horas normales y extras, equipos), aprobado por una
persona distinta de quien lo registró; Iniciar → Concluir → Factura (permiso
`billing:UPDATE`, rol Finanzas) → Cerrar (libera reservas y cierra la cotización).

**Dashboard** (`/dashboard`): tablero Kanban Cotizada → En aprobación →
Aprobada → En ejecución → Concluida / Facturada, indicadores y actividad reciente.

**Ayuda** (`/ayuda`): descarga `Manual_Usuario_ERP_SAT.docx` (todo usuario) y
`Manual_Tecnico_Administracion.docx` (permiso `settings:VIEW`), generados con
`docx` al momento con los roles, permisos y tablas vigentes.

**Identidad visual.** Paleta en `src/app/globals.css` (`--brand-navy` #0A2540,
`--brand-navy-deep` #0F2A4A, `--brand-blue` #0070F3, `--brand-cyan` #00A3E0,
fondo #F8FAFC, texto #1E293B / #64748B) y clases Tailwind `brand-*`; botón
`variant="brand"` para acciones destacadas. Textos y logo de la empresa en
`src/lib/brand.ts` (también `BRAND_HEX` para documentos); el logo está en
`public/logo-sat.png` y sobre fondo azul va en una tarjeta blanca.

Atajos del editor: **Ctrl+S** guarda (confirma la celda en edición), **Enter**
confirma una celda, **Escape** la cancela.

## Arquitectura de carpetas

```
ERP-SAT/
├─ prisma/
│  ├─ schema.prisma               # 53 modelos y 27 enums: RBAC · maestros · SD · MM · PM
│  ├─ sql/quote_lock_triggers.sql # bloqueo de revisiones a nivel de BD
│  └─ seed.ts                     # roles/permisos, unidades, feriados, recursos, proveedores, cotizaciones demo
├─ scripts/db.mjs                 # arranca / detiene / consulta el PostgreSQL local (D:\Sat\Sat\db_data)
└─ src/
   ├─ app/                        # SOLO rutas, layouts y Server Actions delgadas
   │  ├─ (auth)/login/
   │  ├─ (erp)/                   # layout autenticado con navegación por módulos
   │  │  ├─ dashboard/            # KPIs: cotizaciones en curso, adjudicación, alertas de stock
   │  │  ├─ cotizaciones/
   │  │  │  ├─ nueva/            # ✅ formulario «Nueva cotización» (precio unitario directo) + acción
   │  │  │  ├─ [quoteId]/page.tsx # redirige al presupuesto (conserva ?creada=1)
   │  │  │  └─ [quoteId]/
   │  │  │     ├─ presupuesto/    # ✅ editor WBS + APU (page.tsx, actions.ts)
   │  │  │     ├─ aprobaciones/   # ✅ workflow y firmas Comercial → Gerencia Técnica → Finanzas
   │  │  │     ├─ insumos/        # ✅ explosión de insumos, stock vs. compra → SolPed
   │  │  │     └─ fcc/            # ✅ textos comerciales, vista previa, emisión FCC oficial
   │  │  ├─ maestros/             # ✅ recursos/ (catálogo, nuevo, [resourceId]) · margenes/ · calendario/
   │  │  │                        #    clientes/ (lista, nuevo, [clientId]) · proveedores/ (lista, nuevo, [supplierId])
   │  │  │                        #    pendiente: catálogo de APU
   │  │  ├─ logistica/            # cuadros comparativos, OC, recepción, kardex
   │  │  └─ operaciones/          # OT, partes diarios, curva S
   │  └─ api/
   │     ├─ auth/[...nextauth]/
   │     ├─ export/fcc/[quoteId]/ # ✅ vista previa PDF (?desagregado=1, ?descargar=1); no se registra
   │     ├─ export/docx/[quoteId]/ # ✅ cotización en Word (.docx); no se registra
   │     ├─ documents/[documentId]/ # ✅ descarga de un documento emitido (verifica SHA-256: 409 si fue alterado)
   │     └─ company/logo/         # ✅ logo vigente (para la pantalla; verificado contra su huella)
   ├─ components/
   │  ├─ ui/                      # primitivas shadcn (button, input, popover, command…)
   │  ├─ layout/                  # ✅ app-nav.tsx (barra lateral y cabecera móvil) · company-logo.tsx
   │  ├─ quotes/                  # ✅ approval-workflow.tsx (estado, firmas, integridad, historial)
   │  │                           #    new-quote-form.tsx (datos generales, ítems autonumerados, totales y condiciones)
   │  │                           #    quote-tabs.tsx (Presupuesto · Aprobaciones · FCC · Insumos)
   │  ├─ documents/               # ✅ fcc-workspace.tsx (emisión, documentos emitidos, textos, empresa, vista previa)
   │  ├─ logistics/               # ✅ supply-plan-view.tsx (explosión, filtros, CSV, SolPeds)
   │  ├─ masters/                 # ✅ resource-editor.tsx (ficha por categoría + precio en vivo, uso, historial)
   │  │                           #    margins-editor.tsx (tramos contiguos) · resource-filters.tsx · number-field.tsx
   │  │                           #    calendar-workspace.tsx (vista anual, feriados, días laborables, cotizaciones)
   │  │                           #    client-editor.tsx (datos, contactos, cotizaciones) · supplier-editor.tsx (datos, condiciones, uso)
   │  │                           #    form-parts.tsx (campos, secciones, avisos) · party-parts.tsx (campo RUC, confirmar borrado)
   │  └─ budget/                  # ✅ editor de presupuesto
   │     ├─ budget-editor.tsx     #   composición, guardado, atajos, revisiones
   │     ├─ editor-state.ts       #   reducer (solo datos de entrada)
   │     ├─ wbs-grid.tsx          #   árbol WBS editable (TanStack Table)
   │     ├─ apu-panel.tsx         #   APU de la partida seleccionada
   │     ├─ resource-picker.tsx   #   autocompletado de insumos (cmdk)
   │     ├─ summary-panel.tsx     #   hoja resumen + GG desagregados
   │     └─ numeric-cell.tsx      #   celdas tipo hoja de cálculo
   ├─ lib/                        # código ISOMÓRFICO (cliente y servidor)
   │  ├─ engine/                  # ✅ motor de cálculo puro, sin I/O
   │  │  ├─ apu-engine.ts         #   fachada + calculateQuote()
   │  │  ├─ decimal.ts · types.ts · labor.ts · equipment.ts · calendar.ts
   │  │  ├─ apu.ts · budget.ts · consolidation.ts · revision.ts · scurve.ts
   │  │  └─ __tests__/            #   casos calculados a mano
   │  ├─ fcc/amount-in-words.ts   # ✅ importe en letras ("… CON 43/100 SOLES")
   │  ├─ export/word-generator.ts # ✅ cotización formal en Word (docx) con la identidad SAT
   │  ├─ quotes/new-quote.ts      # ✅ autonumerado de ítems, código sugerido, márgenes de la cotización rápida
   │  ├─ brand.ts                 # ✅ nombre, lema, logo y colores (hex) de la empresa
   │  ├─ fcc/logo-limits.ts       #    límites del logo (sin dependencias: también los usa el cliente)
   │  ├─ masters/pricing.ts       # ✅ precio de un recurso (ficha en vivo y servidor) + validación de tramos
   │  ├─ masters/holidays-pe.ts   # ✅ feriados nacionales del Perú por año (Pascua calculada)
   │  ├─ masters/ruc.ts           # ✅ RUC: normalización, dígito verificador, tipo de contribuyente
   │  ├─ validation/              # esquemas zod compartidos (contratos de las acciones)
   │  └─ utils.ts
   ├─ server/                     # SOLO servidor ("server-only")
   │  ├─ db.ts                    # PrismaClient singleton
   │  ├─ auth/rbac.ts             # requirePermission(resource, action)
   │  ├─ quotes/                  # ✅ budget.service.ts (guardar, revisiones) · budget.queries.ts
   │  │                           #    approval.service.ts (estados, firmas) · approval.queries.ts
   │  │                           #    signature.ts (HMAC, huella del contenido, verificación)
   │  │                           #    terms.service.ts (textos comerciales, solo revisiones editables)
   │  │                           #    frozen-calendar.ts (calendario congelado al enviar a aprobación)
   │  │                           #    quote-create.service.ts (nueva cotización, código, cliente nuevo) · quote-create.queries.ts
   │  ├─ sequence.ts              # numeración correlativa PREFIJO-AA-NNNN (SolPed, FCC)
   │  ├─ masters/                 # ✅ resources.service.ts (alta/edición, historial, activar) · margins.service.ts
   │  │                           #    resources.queries.ts (catálogo, ficha) · resources.data.ts (uso, códigos, tramos)
   │  │                           #    calendar.service.ts (calendarios, feriados, impacto en borradores) · calendar.queries.ts
   │  │                           #    parties.service.ts (clientes, contactos, proveedores) · parties.data.ts (listas, fichas, uso)
   │  │                           #    parties.queries.ts (permisos) · tabs.ts (pestañas según permisos)
   │  ├─ logistics/               # ✅ supply-plan.ts (explosión + cruce con almacén y pedidos)
   │  │                           #    insumos.queries.ts · requisition.service.ts (SolPed SP-AA-NNNN)
   │  │                           #    pendiente: OC, recepción, kardex (costo promedio)
   │  ├─ operations/              # OT desde cotización adjudicada, partes diarios, curva S
   │  └─ documents/               # ✅ FCC en PDF
   │     ├─ pdf/                  #   escritor PDF 1.4 sin dependencias (Helvetica, Flate) + maquetación en flujo
   │     │                        #   image.ts: PNG (paleta, 16 bits, Adam7, alfa → SMask) y JPG (DCT) para el logo
   │     ├─ fcc-pdf.ts            #   formato FCC: resumen, detalle, GG y APU (desagregado opcional)
   │     ├─ fcc.data.ts           #   datos del FCC desde el motor (mismo cálculo que el editor)
   │     ├─ fcc.service.ts        #   vista previa, emisión oficial, verificación de archivos
   │     ├─ logo.service.ts       #   logo de la empresa: carga, verificación, caché para el PDF
   │     ├─ word.service.ts       #   cotización en Word con los datos del FCC
   │     ├─ fcc.queries.ts · company.service.ts · storage.ts · http.ts
   │     └─ __tests__/            #   estructura del PDF (xref, páginas, cabeceras repetidas)
   └─ auth.ts                     # Auth.js v5 (Credentials + JWT con roles/permisos)
```

✅ = implementado en esta entrega. El resto son los módulos previstos sobre el
mismo esquema y motor.

### Principios

1. **Un solo motor, dos lugares.** `src/lib/engine` es puro y determinista. El
   navegador lo usa para recalcular al instante; el servidor lo vuelve a
   ejecutar antes de guardar y **nunca persiste totales enviados por el cliente**.
2. **Decimal exacto.** Todo cálculo usa `decimal.js`; la BD usa `Decimal(18,4)`
   para montos y `Decimal(18,6)` para cantidades.
3. **Política de redondeo explícita.** `ROUNDING_S10` (cantidades 4 dec., precios
   y parciales 2 dec., convención S10/CAPECO) o `ROUNDING_NONE` (paridad con
   hojas Excel sin `ROUND`).
4. **Precios congelados.** `ApuDetail.unitPrice` guarda el precio al momento de
   cotizar; "Actualizar precios" lo reemplaza explícitamente con la lista vigente.
5. **Revisiones inmutables.** Desde `APROBADA`, la revisión se bloquea (servicio
   + triggers de PostgreSQL) y se congela el resultado en `lockedSnapshot`. Los
   cambios exigen clonar a Rev B, C… (`createRevision`); la anterior queda `SUPERADA`.
   Los textos comerciales del FCC (alcance, pago, plazo, garantía, exclusiones…)
   también quedan bloqueados por el trigger: forman parte de lo aprobado.
6. **Firmas verificables.** Cada etapa firma con HMAC-SHA256 (`SIGNATURE_SECRET`)
   la cotización, revisión, etapa, decisión, firmante, total, fecha y la huella
   SHA-256 del contenido calculado. Mientras está *En aprobación* el presupuesto
   es de solo lectura, así que las tres firmas cubren el mismo contenido, que
   además debe coincidir con el `lockedSnapshot` congelado al aprobar. Nadie firma
   dos etapas de una misma ronda (ni ADMIN); APROBADA/RECHAZADA solo se alcanzan
   firmando.
7. **Supertipo `Resource`.** MO, materiales, equipos y subcontratos comparten una
   tabla base → APU, SolPed, OC, Kardex y partes diarios usan una sola FK.

## Reglas de negocio implementadas en el motor

| Regla | Función | Fórmula |
|---|---|---|
| Cantidad por cuadrilla | `crewQuantity` | (Jornada / Rendimiento) × Cuadrilla |
| Costo unitario de partida | `computeApu` | Σ MO + Σ Mat + Σ Equ + Σ Sub; % MO para herramientas |
| Costo hh | `laborCost` | (R + grati + bonif. 9 % + CTS + vacaciones + EsSalud + SCTR…) / (h semanales × 52 / 12) |
| Sobretiempo | `laborCostForHours`, `effectiveHourlyCostForShift` | 2 primeras h +25 %, siguientes +35 % sobre valor-hora legal (R/30/jornada) |
| Tarifa de equipo | `equipmentHourlyRate` | IMA = [Va(n+1) + Vr(n−1)] / 2n; depreciación, intereses, seguros, mantenimiento, combustible |
| Marginación | `marginFactorFor` | factor por tramo de costo (min ≤ costo < max) |
| Precio de lista | `priceResource` | precio APU = costo base × factor (4 dec.); factor propio (material con factor fijo, subcontrato) o tramo de la categoría, si no 1; MO = costo hh; equipo = tarifa IMA / alquiler + operación o directa |
| Tramos de margen | `validateTiers` | empiezan en 0, contiguos, el último sin tope, factor 1–5; al guardar se reprecia la categoría (salvo factor propio) con historial |
| Ficha de recurso | `saveResource` | código MO-/MT-/EQ-/SC-NNNN sugerido e inmutable; categoría inmutable; unidad bloqueada si ya se usa (APU, GG, plantillas, SolPed, OC, stock); concurrencia optimista; el servidor recalcula el precio |
| RUC | `checkRuc` | 11 dígitos, prefijo 10/15/16/17/20, verificador = (11 − Σ dᵢ·wᵢ mód 11) mód 10 con pesos 5 4 3 2 7 6 5 4 3 2; se exige al crear o cambiar el RUC (los antiguos solo se avisan) |
| Clientes y proveedores | `saveClient`, `saveSupplier`, `deleteContact` | RUC único; fijo si el cliente tiene cotizaciones emitidas o el proveedor compras; eliminar solo sin uso (si no, desactivar); un contacto citado por cotizaciones no se elimina |
| Días hábiles | `networkDays`, `workday` | equivalentes a NETWORKDAYS.INTL / WORKDAY.INTL con feriados |
| Feriados del Perú | `peruNationalHolidays` | 14 fijos + Jueves y Viernes Santo (Pascua por el algoritmo gregoriano); 2027: Semana Santa 25–26 mar |
| Calendario congelado | `freezeCalendar`, `quoteCalendar` | al enviar a aprobación se copian máscara y feriados del plazo; las firmas y el `lockedSnapshot` se recalculan con él; el trigger lo protege en revisiones bloqueadas |
| GG desagregados | `computeOverhead` | cant. × % dedicación × duración (días hábiles / meses / global) × costo |
| Prorrateo de supervisión | `applySupervisionProration` | proporcional al parcial, suma exacta (mayor residuo) |
| Precio unitario directo | `computeWbs` | partida sin APU: parcial = metrado × P.U. directo (2 dec.); excluyente con el APU; sin categorías ni horas-hombre |
| Nueva cotización | `createQuote`, `numberDraftRows` | código único en todas las revisiones; ítems autonumerados por orden; GG = U = descuento = 0; IGV configurable; cliente nuevo con RUC válido; el servidor renumera y recalcula |
| Hoja resumen | `computeBudgetSummary` | CD → GG → Utilidad → Descuento → Valor venta → IGV 18 % → Total |
| Explosión de insumos | `explodeResources` | Σ metrado × cantidad APU por recurso (SUMIF); sin GG |
| Stock vs. compra | `planSupply` | pendiente = requerido − stock libre − OC en tránsito (de otros pedidos) − ya pedido en SolPeds vigentes de la revisión |
| SolPed | `generateRequisition` | solo revisiones ADJUDICADA / EN EJECUCIÓN; solo COMPRA, ALQUILER y SUBCONTRATO; valorizada al `baseCost` (sin margen); bloqueo de fila contra pedidos duplicados |
| FCC: suministro / servicio | `renderFccPdf` | suministro = materiales de la partida; servicio = total con supervisión − suministro |
| FCC oficial | `generateOfficialFcc` | solo revisiones bloqueadas desde APROBADA, con las tres firmas válidas y la huella igual al `lockedSnapshot`; número FCC-AA-NNNN, archivo inmutable y SHA-256 registrado; la vista previa lleva marca de agua y no se registra |
| Logo en la cabecera | `toPdfImage` | PNG decodificado y reducido a ≤ 720 × 240 px (≈ 400 ppp en la caja de 128 × 38 pt), transparencia como máscara alfa; JPG incrustado tal cual; un solo XObject compartido por todas las hojas |
| Importe en letras | `amountInWords` | "VEINTICUATRO MIL CUATROCIENTOS DIECISÉIS CON 43/100 SOLES" (apócope: veintiún, un millón) |
| Revisiones y workflow | `revisionLabel`, `assertTransition`, `approvalOutcome` | A…Z, AA…; máquina de estados; firmas secuenciales |
| Quién firma | `canSignStage` | etapa en turno + rol de la etapa (ADMIN suple) + segregación de funciones |
| Curva S / EVM | `buildSCurve` | PV, EV, AC, SPI, CPI por fecha de corte |

Los parámetros laborales (tasas de EsSalud, SCTR, Vida Ley, divisor de horas,
régimen) son configurables por cargo en `LaborRate`; validar los valores por
defecto con el área contable antes de usarlos en propuestas reales.
