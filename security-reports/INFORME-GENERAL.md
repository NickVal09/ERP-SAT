# Informe general de seguridad y QA — ERP-SAT

Fecha: 2026-11-11

Este informe consolida seis revisiones parciales. El detalle de cada hallazgo (evidencia, escenario, corrección y confianza) está en el informe de su módulo.

| Informe | Alcance | Prefijo |
|---|---|---|
| [agente-1-autenticacion-autorizacion.md](agente-1-autenticacion-autorizacion.md) | Login, sesiones, RBAC, aprobaciones y firmas | A1- |
| [agente-2-datos-archivos-configuracion.md](agente-2-datos-archivos-configuracion.md) | Rutas de API, archivos, importadores, SQL, configuración, dependencias | H- |
| [modulo-cotizaciones.md](modulo-cotizaciones.md) | Cotizaciones, motor APU, presupuesto, TDR, FCC | COT- |
| [modulo-almacen-logistica-compras.md](modulo-almacen-logistica-compras.md) | Almacén, Logística, Compras | ALM- |
| [modulo-operaciones-rrhh-ssoma.md](modulo-operaciones-rrhh-ssoma.md) | Operaciones, RR. HH., SSOMA | OPE- |
| [modulo-admin-maestros-exportaciones.md](modulo-admin-maestros-exportaciones.md) | Administración, Maestros, Biblioteca, Dashboard, exportadores, scripts | ADM- |

## 1. Cómo se hizo y qué límites tiene

- Revisión estática: lectura del código de extremo a extremo. No se levantó la aplicación ni se consultó la base de datos.
- Ningún hallazgo se reprodujo contra el sistema en marcha. Tres se confirmaron ejecutando código aislado: H-01 y H-02 (tiempo medido de las expresiones regulares) y COT-01 (motor de cálculo).
- Comprobaciones automáticas: `tsc --noEmit` sin errores; 394 tests en 35 archivos, todos pasan.
- No se ejecutó `npm audit` (requiere red) ni el lint (no hay configuración de ESLint, ver ADM-12).

## 2. Resumen

| Severidad | Cantidad |
|---|---|
| Crítica | 0 |
| Alta | 5 |
| Media | 30 |
| Baja | 43 |
| **Total** | **78** |

| Informe | Alta | Media | Baja |
|---|---|---|---|
| Autenticación y autorización (A1) | 0 | 4 | 7 |
| Datos, archivos y configuración (H) | 2 | 3 | 4 |
| Cotizaciones (COT) | 1 | 3 | 7 |
| Almacén, Logística, Compras (ALM) | 1 | 4 | 6 |
| Operaciones, RR. HH., SSOMA (OPE) | 1 | 12 | 7 |
| Administración, Maestros, exportadores (ADM) | 0 | 4 | 12 |

Lo que se revisó y está sólido:
- Ninguna ruta entrega datos sin sesión; todas las Server Actions y rutas de API tienen guarda de permiso.
- Un no administrador no puede otorgar roles, editar a un admin ni restablecer contraseñas.
- No hay forma de editar una revisión aprobada por otra vía ni de saltarse etapas de aprobación; el servidor no guarda totales enviados por el navegador.
- El stock físico no puede quedar negativo y no hay doble despacho por concurrencia.
- SQL crudo parametrizado; rutas de archivos confinadas a su carpeta; sin XSS por los patrones buscados; sin inyección de fórmulas ni XML en DOCX/XLSX.

## 3. Hallazgos de severidad alta

| ID | Tipo | Hallazgo | Dónde |
|---|---|---|---|
| COT-01 | QA | Al adjudicar una cotización en dólares (método SAT_APU), el costo planificado de cada partida de la OT se multiplica dos veces por el tipo de cambio. Infla valor ganado y CPI. Confirmado ejecutando el motor. | `src/server/operations/work-order.service.ts:96` |
| ALM-01 | QA + Seguridad | Una devolución de obra con el mismo material repetido en varias líneas reingresa varias veces lo entregado y crea stock inexistente. Basta `inventory:CREATE`. | `src/server/inventory/stock.service.ts:306-347` |
| OPE-01 | Seguridad | Cualquier RESIDENTE aprueba partes, cambia estado, reprograma y se autoasigna en cualquier OT; un supervisor con un segundo rol pierde su alcance por obra. Baja a media si la empresa permite residentes en cualquier obra. | `src/lib/operations/scope.ts:8-20` |
| H-01 | Seguridad | Un `.docx` de pocos KB subido como TDR congela el servidor (expresión regular de coste cuadrático). Requiere `quote:UPDATE`. | `src/server/quotes/tdr-extract.ts:100` |
| H-02 | Seguridad | El mismo fallo en la carga masiva de personal, alcanzable con solo `hr:VIEW`. | `src/lib/hr/payroll-parse.ts:67` |

## 4. Hallazgos de severidad media

### Permisos y control de acceso
| ID | Hallazgo | Dónde |
|---|---|---|
| A1-01 | El permiso de lectura de RR. HH. y SSOMA solo se comprueba en el layout; una petición parcial de Next.js podría saltarlo (DNI, tarifas, tareo, firmas). No probado en ejecución. | `src/app/(erp)/rrhh/layout.tsx:7`, `src/app/(erp)/ssoma/layout.tsx:7` |
| A1-02 | Login sin límite de intentos ni registro de fallos. | `src/auth.ts:35` |
| A1-03 | Siete cuentas demo con una contraseña compartida cubren los tres roles firmantes. | `prisma/seed-rbac.ts:105`, `scripts/seed-accesos.ts:22` |
| A1-04 | Compras sin segregación: LOGISTICA genera, aprueba, emite y recibe; `purchase_order:APPROVE` no se comprueba. | `src/server/logistics/requisition.service.ts:93` |
| ALM-02 | Una OC con la misma línea de SolPed repetida compra por encima de lo aprobado. | `src/server/purchasing/purchase-order.service.ts:72-84` |
| ALM-03 | `inventory:CREATE` basta para crear stock valorizado y recursos del maestro con precio. | `src/server/inventory/import.service.ts:210-213` |
| OPE-02 | El residente reescribe un parte enviado por el supervisor y lo aprueba él mismo. | `src/server/operations/daily-log.service.ts:121`, `:366` |
| OPE-03 | Borrado de partes ajenos no aprobados con solo `daily_log:UPDATE`. | `src/app/(erp)/operaciones/actions.ts:147` |
| OPE-04 | `hr:VIEW` muestra sueldo y cuenta bancaria; `hr:UPDATE` permite cambiarlos. | `src/server/hr/hr.service.ts:28-99` |
| OPE-06 | Controles SSOMA regularizables a posteriori con cualquier fecha pasada. | `src/lib/validation/ssoma.ts:29` |
| OPE-07 | Firmas de trabajadores: imagen arbitraria aportada por quien registra. | `src/server/ssoma/signature.ts:12-18` |

### Disponibilidad y operación
| ID | Hallazgo | Dónde |
|---|---|---|
| H-03 | Archivos `.docx`/`.xlsx` se descomprimen enteros en memoria sin tope. | `src/server/quotes/tdr-extract.ts:189`, `src/lib/inventory/import-parse.ts:134` |
| H-04 | El límite de 32 MB de Server Actions se aplica antes de autenticar, incluido el login. | `next.config.ts:9` |
| H-05 | El respaldo omite `storage` sin avisar si `DOCUMENT_STORAGE_DIR` está vacío. | `scripts/backup.mjs:26` |
| ADM-02 | `limpiar-pruebas.ts` borra cotizaciones, OT, tareo y auditoría con solo el argumento `confirmar`. | `scripts/limpiar-pruebas.ts:59-60` |
| ADM-03 | `npm run db:seed` sobre datos reales reinicia permisos y pisa nombre y precio de 12 recursos. | `prisma/seed.ts:30`, `:78-84` |

### Lógica de negocio y cálculo
| ID | Hallazgo | Dónde |
|---|---|---|
| COT-02 | Totales en caché calculados antes del redondeo de PostgreSQL: el total mostrado puede diferir del firmado y del PDF. | `src/server/quotes/budget.service.ts:96`, `:235` |
| COT-03 | Cambiar el plazo desde el FCC no recalcula totales ni fecha de fin. | `src/server/quotes/terms.service.ts:39` |
| COT-04 | Validaciones sin cotas superiores ni fechas reales: error 500. | `src/lib/validation/budget.ts:10-59` |
| ALM-04 | Una OC con recepción parcial no se puede cerrar ni anular. | `src/server/purchasing/purchase-order.service.ts:226` |
| ALM-05 | Reservas que no se consumen al despachar desde otro almacén. | `src/server/inventory/stock.service.ts:180-192` |
| OPE-05 | Asistencia manual sin topes: 72 h por día, fecha futura, colaborador cesado. | `src/lib/validation/hr.ts:79-88` |
| OPE-08 | Un cese posterior bloquea la aprobación de partes anteriores. | `src/server/ssoma/gate.service.ts:36-50` |
| OPE-09 | Concluir la OT deja varados los partes en borrador u observados. | `src/server/operations/work-order.service.ts:190-195` |
| OPE-10 | Fechas validadas solo por formato: `2026-02-31` se guarda como 3 de marzo. | `src/lib/validation/operations.ts:7` |
| OPE-11 | Un parte aprobado no tiene reversa: horas erróneas quedan en el tareo. | `src/server/operations/daily-log.service.ts:120` |
| OPE-12 | El cese programado no se aplica solo al llegar la fecha. | `src/server/hr/hr.service.ts:36-42` |
| OPE-13 | Horas sin reglas de consistencia; el costo real de la OT ignora el recargo dominical. | `src/server/operations/daily-log.service.ts:181-187` |
| ADM-01 | Tras el login, los roles sin `quote:VIEW` caen en un 404. | `src/app/(auth)/login/page.tsx:13`, `src/app/page.tsx:4` |
| ADM-04 | Libro Excel SAT: un «Plazo de entrega» largo supera el límite de 255 caracteres de una fórmula. | `src/lib/export/sat-workbook.ts:988` |

## 5. Hallazgos de severidad baja

Son 43; el detalle está en cada informe. Por grupo:
- **A1-05 a A1-11:** firma HMAC degradada, borrado forzado de usuarios, doble firma PETAR, enumeración de cuentas, gestión de contraseñas, guardas incoherentes.
- **H-06 a H-09:** fórmulas en CSV, datos de importación sin verificar, auditoría no inmutable, sin cabeceras de seguridad.
- **COT-05 a COT-11:** guardados simultáneos, desglose de costos con `quote:VIEW`, correlativo con año UTC, errores 500 esperables.
- **ALM-06 a ALM-11:** estados de equipos, precios visibles con `inventory:VIEW`, límites de validación, interbloqueos, falta de tests.
- **OPE-14 a OPE-20:** fechas mínimas, tarifas históricas del tareo, carreras, permiso EXPORT sin aplicar.
- **ADM-05 a ADM-16:** biblioteca, dashboard, calendario, último administrador, páginas de error ausentes, respaldo, scripts de importación.

## 6. Causas que se repiten

Un arreglo de patrón cubre varios hallazgos a la vez:
1. **Líneas duplicadas no rechazadas** (ALM-01, ALM-02, ALM-08, OPE-16, COT-04): cada línea se valida contra un valor leído antes del bucle.
2. **Fechas validadas solo con expresión regular** (OPE-10, ALM-09, COT-04): falta comprobar que la fecha existe.
3. **Esquemas zod sin cotas superiores** (COT-04, ALM-09, OPE-05, OPE-13).
4. **Permisos demasiado gruesos** (A1-04, A1-11, ALM-03, OPE-03, OPE-04, OPE-18, OPE-19, COT-06): acciones DELETE, APPROVE y EXPORT definidas pero no usadas, o un permiso que abre más de lo que su nombre indica.
5. **Sin alcance por obra** (OPE-01, OPE-19, ADM-07, A1-11).
6. **Errores esperables que terminan en 500** (COT-10, ALM-08, OPE-20, ADM-10) y ausencia de `error.tsx` / `not-found.tsx` (ADM-11).
7. **Año y fecha en UTC en lugar de Lima** (COT-08, OPE-20, sospecha S-ALM-02).
8. **Servicios sin tests:** ningún servicio de `src/server` con escritura en base tiene pruebas; los 394 tests cubren la lógica pura de `src/lib`.

## 7. Orden de corrección sugerido

1. COT-01: error de cálculo en cotizaciones en dólares.
2. ALM-01 junto con ALM-02 y ALM-08: rechazo de líneas duplicadas.
3. H-01 y H-02: reescribir las dos expresiones regulares.
4. OPE-01 a OPE-03: alcance por obra y reglas de aprobación de partes (requiere decidir la regla de negocio del residente).
5. A1-01: mover el permiso de RR. HH. y SSOMA a cada página.
6. A1-02 y H-04: límite de intentos en login y tope de tamaño sin sesión.
7. Validación común de fechas y cotas (causas 2 y 3).
8. ADM-02 y ADM-03 antes de cualquier despliegue con datos reales; A1-03: no llevar las cuentas demo a producción.

## 8. Qué no se cubrió

- Toda verificación dinámica contra la aplicación y la base.
- Componentes cliente (`src/components/**`): solo búsquedas dirigidas; sin revisión de formularios, accesibilidad ni XSS componente a componente.
- Generadores de PDF y parte de los de DOCX/XLSX: no leídos línea a línea.
- Varios módulos del motor de cálculo (`consolidation`, `requirement`, `labor`, `equipment`, `schedule`, `scurve`): sus tests pasan, las fórmulas no se auditaron.
- Cuerpo completo de los triggers SQL de las migraciones.
- Avisos de vulnerabilidades de dependencias (`npm audit`).
- Cada informe de módulo lista sus archivos no leídos.
