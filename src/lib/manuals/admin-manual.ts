import type { ManualBlock, ManualDoc } from "@/lib/export/manual-generator";

export interface ModelSummary {
  module: string;
  model: string;
  table: string;
  description: string;
  fields: number;
}

export interface RoleMatrixRow {
  code: string;
  name: string;
  /** recurso → acciones ("VIEW, CREATE…") */
  grants: Record<string, string>;
}

const RESOURCE_LABEL: Record<string, string> = {
  quote: "Cotizaciones",
  apu: "APU",
  resource: "Recursos",
  requisition: "SolPed",
  purchase_order: "Órdenes de compra",
  inventory: "Almacén",
  work_order: "Órdenes de trabajo",
  daily_log: "Partes diarios",
  billing: "Facturación",
  report: "Reportes",
  user: "Usuarios",
  settings: "Configuración",
  hr: "RR. HH.",
  library: "Biblioteca y PETS",
  ssoma: "Seguridad (SSOMA)",
};

/** Manual Técnico de Administración. Las tablas de datos y la matriz de roles se generan desde el sistema. */
export function adminManual(ctx: { date: string; version: string; models: ModelSummary[]; roles: RoleMatrixRow[]; resources: string[] }): ManualDoc {
  const modules = [...new Set(ctx.models.map((m) => m.module))];
  const blocks: ManualBlock[] = [
    // ------------------------------------------------------------------ 1
    { t: "h1", text: "Arquitectura e instalación" },
    {
      t: "p",
      text:
        "El ERP SAT es una aplicación web **Next.js 15** (TypeScript) con **Prisma 6** sobre **PostgreSQL 17**. Toda la instalación es autocontenida en **D:\\Sat\\Sat**: no depende de programas instalados en Windows ni de variables globales, por lo que la carpeta completa puede respaldarse o moverse a otro equipo.",
    },
    {
      t: "table",
      headers: ["Carpeta", "Contenido"],
      widths: [1.4, 3],
      rows: [
        ["D:\\Sat\\Sat\\tools\\node22", "Node.js 22 portátil (ejecuta la aplicación y los scripts)."],
        ["D:\\Sat\\Sat\\tools\\pgsql17", "Binarios de PostgreSQL 17 (initdb, pg_ctl, postgres)."],
        ["D:\\Sat\\Sat\\tools\\npm.cmd", "Lanzador de npm que agrega Node y PostgreSQL al PATH de la sesión."],
        ["D:\\Sat\\Sat\\db_data", "Clúster de la base de datos (datos, configuración y postgres.log)."],
        ["D:\\Sat\\Sat\\ERP-SAT", "Código de la aplicación, migraciones (prisma\\migrations) y scripts."],
        ["D:\\Sat\\Sat\\ERP-SAT\\storage\\documents", "Documentos oficiales emitidos (FCC en PDF) con su huella SHA-256 y, en biblioteca\\, los documentos cargados a la Biblioteca técnica."],
        ["D:\\Sat\\Sat\\ERP-SAT\\storage\\evidencias", "Fotos de los partes diarios: <código de OT>\\<fecha>\\<id>.jpg (EVIDENCE_STORAGE_DIR para cambiarla)."],
        ["D:\\Sat\\Sat\\backups", "Respaldos generados con npm run backup."],
      ],
    },
    { t: "h2", text: "Arranque y parada" },
    {
      t: "table",
      headers: ["Lanzador", "Qué hace"],
      widths: [1.4, 3],
      rows: [
        ["D:\\Sat\\Sat\\Iniciar_ERP_SAT.bat", "Uso diario (producción): inicia PostgreSQL, compila la aplicación solo si no existe ERP-SAT\\.next\\BUILD_ID, levanta el servidor en el puerto 3000 y abre el navegador. Si el puerto ya está en uso, solo abre el navegador."],
        ["D:\\Sat\\Sat\\Detener_ERP_SAT.bat", "Detiene PostgreSQL de forma ordenada (primero cierre la ventana «ERP SAT»). Úselo antes de copiar, trasladar o respaldar la carpeta."],
      ],
    },
    {
      t: "note",
      tone: "warn",
      text: "Después de actualizar el código, ejecute npm run build (o borre ERP-SAT\\.next) antes de usar Iniciar_ERP_SAT.bat: el lanzador reutiliza la compilación existente y seguiría sirviendo la versión anterior.",
    },
    {
      t: "p",
      text: "Para tareas manuales, abra una consola en D:\\Sat\\Sat\\ERP-SAT y use siempre el lanzador D:\\Sat\\Sat\\tools\\npm.cmd (en adelante, «npm»):",
    },
    {
      t: "code",
      lines: [
        "D:\\Sat\\Sat\\tools\\npm.cmd run dev        # desarrollo: arranca PostgreSQL y la app en :3000",
        "D:\\Sat\\Sat\\tools\\npm.cmd run build      # compilación de producción",
        "D:\\Sat\\Sat\\tools\\npm.cmd start          # servidor de producción (tras build)",
        "D:\\Sat\\Sat\\tools\\npm.cmd run db:status  # estado de PostgreSQL",
        "D:\\Sat\\Sat\\tools\\npm.cmd run db:stop    # detener PostgreSQL",
      ],
    },
    { t: "h2", text: "Variables de entorno (.env)" },
    {
      t: "table",
      headers: ["Variable", "Uso"],
      widths: [1.3, 3],
      rows: [
        ["DATABASE_URL", "Conexión de la aplicación (rol erpsat)."],
        ["DATABASE_ADMIN_URL", "Conexión de administración (superusuario postgres), solo para mantenimiento."],
        ["AUTH_SECRET", "Firma de las sesiones (JWT). Si cambia, todos deben volver a iniciar sesión."],
        ["AUTH_URL", "Dirección del ERP (http://localhost:3000). Debe coincidir con el puerto de Iniciar_ERP_SAT.bat."],
        ["SIGNATURE_SECRET", "Clave HMAC de las firmas de aprobación. No debe cambiar: invalidaría las firmas existentes."],
        ["SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD", "Administrador inicial que crea el seed."],
        ["SEED_DEMO_PASSWORD", "Opcional: usuarios demo por rol."],
        ["DOCUMENT_STORAGE_DIR", "Opcional: carpeta de documentos emitidos (por defecto ERP-SAT\\storage)."],
        ["EVIDENCE_STORAGE_DIR", "Opcional: fotos de los partes diarios (por defecto ERP-SAT\\storage\\evidencias)."],
        ["EQUIPMENT_STORAGE_DIR", "Opcional: fotos de las fichas de equipos (por defecto ERP-SAT\\storage\\equipos)."],
      ],
    },
    {
      t: "note",
      tone: "warn",
      text: "El archivo .env contiene contraseñas y claves. No lo envíe por correo ni lo suba a repositorios; respáldelo por separado y cifrado.",
    },

    // ------------------------------------------------------------------ 2
    { t: "h1", text: "Base de datos PostgreSQL" },
    {
      t: "table",
      headers: ["Parámetro", "Valor"],
      widths: [1.3, 3],
      rows: [
        ["Clúster", "D:\\Sat\\Sat\\db_data (registro: db_data\\postgres.log)"],
        ["Puerto", "5432, solo localhost"],
        ["Base / propietario", "erpsat / rol erpsat"],
        ["Codificación", "UTF8, locale C"],
        ["Versión", "PostgreSQL 17"],
      ],
    },
    { t: "h2", text: "Migraciones" },
    {
      t: "p",
      text:
        "La estructura se versiona en ERP-SAT\\prisma\\migrations. Para aplicar migraciones nuevas use **npm run db:deploy** (prisma migrate deploy). **No use prisma db push**: omitiría las migraciones escritas a mano que crean los triggers de integridad.",
    },
    {
      t: "bullets",
      items: [
        "**Bloqueo de cotizaciones**: una revisión aprobada o enviada no puede modificarse ni eliminarse, ni siquiera por SQL directo.",
        "**Kardex de solo inserción**: los movimientos de inventario no se modifican ni se eliminan; se corrigen con ajustes.",
        "**Restricciones de stock**: el stock físico nunca es negativo, lo despachado no supera lo reservado y no se recibe más de lo pedido en la OC.",
      ],
    },
    { t: "h2", text: "Estructura de datos" },
    { t: "p", text: `La base tiene ${ctx.models.length} tablas agrupadas por módulo (generado desde el esquema vigente):` },
    ...modules.flatMap<ManualBlock>((mod) => [
      { t: "p", text: `**${mod}**` },
      {
        t: "table",
        headers: ["Modelo", "Tabla", "Descripción", "Campos"],
        widths: [1.2, 1.4, 3.2, 0.6],
        rows: ctx.models.filter((m) => m.module === mod).map((m) => [m.model, m.table, m.description || "—", String(m.fields)]),
      },
    ]),

    { t: "h2", text: "Cambios recientes del esquema" },
    {
      t: "table",
      headers: ["Modelo / tabla", "Campo", "Uso"],
      widths: [1.4, 1.5, 3.4],
      rows: [
        ["ApuHeader / apu_headers", "dailyHours DECIMAL(5,2) NULL", "Jornada propia de la partida (workdayHours, h/día). NULL = la jornada de la cotización (ProjectQuote.dailyHours, 8 h por defecto). El editor y el servidor solo aceptan de 1 a 24 h; el motor la usa en Cantidad = Cuadrilla × Jornada ÷ Rendimiento de mano de obra y equipos, y el Excel la escribe en la fila «Jornada» de cada bloque APU."],
        ["Equipment / equipment", "status EquipmentStatus", "Estado operativo: OPERATIVO, EN_MANTENIMIENTO, EN_OBRA, BAJA (por defecto OPERATIVO)."],
        ["Equipment / equipment", "serialNumber, hourMeter DECIMAL(12,1)", "Número de serie y horómetro actual (h) de la ficha de almacén."],
        ["Equipment / equipment", "imageUrl, imageKey", "Foto principal: URL que sirve la app (/api/equipos/<recurso>/foto/principal?v=<hash>) y archivo relativo a storage/equipos."],
        ["Equipment / equipment", "plateImageUrl, plateImageKey", "Foto de la placa de características (misma convención, tipo «placa»)."],
        ["Equipment / equipment", "currentWorkOrderId, location, notes, units", "OT en la que está el equipo (solo con despacho e inspección APTA del mes), ubicación y observaciones del inventario, unidades del lote."],
        ["InventoryBalance / inventory_balances", "location TEXT NULL", "Ubicación física del saldo (columna UBICACIÓN del Excel de inventario)."],
        ["EmployeeTraining / employee_trainings", "kind TrainingKind", "CAPACITACION (por defecto) o INDUCCION (registro de inducciones SSOMA)."],
        ["MovementType (enum)", "SALDO_INICIAL", "Movimiento de kardex del saldo inicial cargado por la importación de inventario."],
        ["WbsItemProcedure / wbs_item_procedures", "wbsItemId, procedureCode, source", "Vínculo partida → PETS del legajo (AUTO desde la plantilla o la descripción, MANUAL si lo eligió SSOMA)."],
        ["ApuTemplateProcedure / apu_template_procedures", "apuTemplateId, procedureCode", "PETS asignados a una plantilla APU: se heredan a las partidas al compilar el legajo."],
        ["SafetyFile / safety_files", "workOrderId (único), petarTypes, compiledAt, compiledById", "Cabecera del Legajo Técnico de Seguridad de la OT; se compila en la misma transacción que genera la OT."],
        ["IpercRow / iperc_rows", "activity, hazard, risk, peopleIdx…exposureIdx, severity, controls, residual*", "Matriz IPERC de la OT (RM 050-2013-TR): probabilidad = A+B+C+D, nivel = probabilidad × severidad."],
        ["WorkPermit / work_permits", "number PETAR-AA-NNNN, type PetarType, status PermitStatus, checklist JSON, workers JSON, wbsItemIds", "PETAR por tipo (ALTURA, CALIENTE, ESPACIO_CONFINADO, ELECTRICO_LOTO). Estados BORRADOR (por firmar) → AUTORIZADO → CERRADO / ANULADO."],
        ["SafetyAnalysis / safety_analyses", "number ATS-AA-NNNN, steps JSON, ppe, workers JSON", "Análisis de trabajo seguro por OT, fecha, turno y partida."],
        ["SafetyTalk / safety_talks", "workOrderId + talkDate + shift (único), topic, attendees JSON", "Charla de 5 minutos; alimenta talkTopic y talkAttendees del parte diario y su bloqueo."],
        ["ToolInspection / tool_inspections", "resourceId, period AAAA-MM, color, result InspectionResult, checklist JSON", "Inspección pre-uso con la cinta del mes; NO_APTO pasa el equipo a EN_MANTENIMIENTO."],
        ["PpeDelivery / ppe_deliveries", "employeeId, items JSON, reason", "Entrega de EPP con firma del trabajador."],
        ["ProcedureAck / procedure_acks", "procedureCode, procedureVersion, employeeId, workOrderId, instructorId", "Difusión de PETS: una firma por trabajador y versión."],
        ["SafetySignature / safety_signatures", "entity, entityId, role SignatureRole, signerName, image BYTEA, sha256", "Firmas táctiles (PNG ≤ 200 KB) de PETAR, ATS, EPP y difusiones, con su huella SHA-256."],
        ["InventoryImport / inventory_imports", "number INV-AA-NNNN, warehouseId, fileName, sha256, summary JSON", "Lote de importación masiva del inventario desde Excel (trazabilidad)."],
      ],
    },
    {
      t: "p",
      text: "Migraciones: **prisma/migrations/20261113000000_equipment_field_photos** (aditiva: crea el tipo EquipmentStatus y agrega columnas; no modifica datos) y **20261114000000_ssoma_module** (aditiva: crea los tipos PetarType, PermitStatus, InspectionResult, SignatureRole y TrainingKind, el valor SALDO_INICIAL de MovementType, las 11 tablas SSOMA, inventory_imports y las columnas nuevas de equipment, inventory_balances y employee_trainings; no modifica datos). Se aplica con **npm run db:deploy** y luego **npm run db:generate** con la aplicación detenida (el cliente de Prisma bloquea su motor mientras el ERP corre). El stock físico y disponible que ve Comercial en el APU y en la pestaña Requerimiento se calcula de inventory_balances y stock_reservations: no requiere columnas nuevas.",
    },
    { t: "h2", text: "Fotografías de equipos (storage/equipos)" },
    {
      t: "bullets",
      items: [
        "**Ubicación**: ERP-SAT\\storage\\equipos\\<código del equipo>\\principal-<hash>.jpg y placa-<hash>.jpg (EQUIPMENT_STORAGE_DIR cambia la raíz). El código se normaliza a letras, números, punto, guion y guion bajo; el servidor rechaza cualquier ruta fuera de la carpeta.",
        "**Compresión**: el navegador reduce cada foto a JPEG de máx. 1600 px por lado (~0,5 MB) antes de subirla; el servidor verifica que sea una imagen JPEG/PNG real, de hasta 3 MB y 8000 px por lado.",
        "**Reemplazo**: cada foto nueva crea un archivo con el hash de su contenido; al guardar se borra el anterior. Si la transacción falla, los archivos nuevos se eliminan. Quitar una foto borra su archivo.",
        "**Acceso**: /api/equipos/<recurso>/foto/<principal|placa> solo responde a usuarios con Almacén › Ver o Recursos › Ver; editar la ficha requiere Almacén › Editar. Cada cambio queda en la bitácora (entidad Equipment) con los valores anteriores y nuevos.",
        "**Caché en el navegador**: como la URL lleva la versión (?v=<hash>), la foto se sirve con Cache-Control private, max-age=1 año, immutable: el navegador no la vuelve a descargar hasta que cambie. Las miniaturas del catálogo se cargan de forma diferida (loading=lazy) y la vista ampliada usa el mismo archivo.",
        "**Respaldo**: storage\\equipos va dentro del respaldo de ERP-SAT\\storage (npm run backup). Si restaura solo la base de datos, copie también la carpeta: sin ella las fichas muestran «El archivo de la foto ya no está en el servidor».",
      ],
    },

    { t: "h2", text: "Módulo SSOMA: legajo, firmas y bloqueos" },
    {
      t: "bullets",
      items: [
        "**Permiso**: recurso **ssoma** (ver, crear, modificar, eliminar, aprobar, exportar). SSOMA tiene todo; Residente ver, crear, modificar, aprobar y exportar; Gerente Técnico ver, aprobar y exportar; Supervisor y Logística ver y crear; Comercial y Finanzas no lo ven. Se aplica con **npm run db:permisos**.",
        "**Firmas del PETAR**: el casillero SUPERVISOR_SSOMA exige el rol SSOMA; el casillero RESIDENTE, el rol Residente o Gerente Técnico; el administrador puede firmar cualquiera. Para que el supervisor SSOMA firme, cree su usuario con el rol **SSOMA** (npm run users -- create <correo> \"<nombre>\" SSOMA; ver Gestión de usuarios).",
        "**Legajo**: se compila en la transacción que genera la OT (work-order.service → compileSafetyFileTx). La auditoría de la generación guarda el resumen en after.safetyFile. Si la OT ya existía, **Actualizar legajo** lo compila sin borrar la IPERC editada.",
        "**Bloqueo del parte diario** (gate.service): al enviar y al aprobar se verifica la charla (SafetyTalk de la OT, fecha y turno con tema y asistentes), el SCTR / EMO de cada trabajador del parte y, por cada partida con avance, personal o equipos que exige PETAR, un WorkPermit AUTORIZADO o CERRADO de ese tipo con la fecha del parte.",
        "**Despacho de equipos**: Equipment.status = EN_OBRA solo por despacho (equipment.service → dispatchEquipment) y con la última inspección del mes en APTO. La ficha ya no permite elegir «En obra» a mano.",
        "**Firmas**: las imágenes se guardan dentro de la base de datos (safety_signatures.image), por lo que van en el respaldo de PostgreSQL; no hay archivos en storage.",
        "**Cinta del mes**: CompanySetting **ssoma.colorCode** (12 colores, uno por mes); se edita en SSOMA › Inspecciones pre-uso.",
        "**Legajo en Word**: /api/ssoma/legajo/<OT> genera el .docx al vuelo (no se guarda en storage) y deja una auditoría EXPORT.",
      ],
    },
    { t: "h2", text: "Importación del inventario (Excel)" },
    {
      t: "bullets",
      items: [
        "Ruta **/almacen/importar**. El archivo se envía como acción de servidor; el límite del cuerpo es de 32 MB (next.config.ts → serverActions.bodySizeLimit).",
        "El análisis no guarda nada: devuelve la vista previa con la huella SHA-256 del archivo. La confirmación recibe las filas revisadas, recalcula el plan dentro de una sola transacción (el correlativo INV y los saldos quedan bloqueados) y crea los recursos, los saldos, los movimientos SALDO_INICIAL (o de ajuste, con Almacén › Modificar) y el lote InventoryImport (INV-AA-NNNN) con su auditoría. Si el plan difiere de la vista previa (ítems nuevos o movimientos), se cancela y pide volver a analizar. La huella SHA-256 del archivo avisa si ya se importó antes.",
        "Las unidades se resuelven contra unit_of_measures (con equivalencias como ML → lt) y las que faltan se crean.",
      ],
    },

    // ------------------------------------------------------------------ 3
    { t: "h1", text: "Respaldo y restauración" },
    {
      t: "p",
      text:
        "Se respaldan dos carpetas: **db_data** (toda la base de datos) y **ERP-SAT\\storage** (PDF oficiales, fotos de partes diarios en storage\\evidencias y fotos de equipos en storage\\equipos). El respaldo es **en frío**: el script detiene PostgreSQL, copia las carpetas y lo vuelve a iniciar, así la copia es consistente. La aplicación queda sin base de datos durante la copia (segundos), por eso conviene hacerlo fuera del horario de trabajo.",
    },
    { t: "h2", text: "Respaldo" },
    {
      t: "steps",
      items: [
        "Avise a los usuarios y detenga la aplicación (Ctrl+C en la consola de npm run dev o npm start).",
        "Ejecute el respaldo. Por defecto se guarda en D:\\Sat\\Sat\\backups\\AAAAMMDD-HHMMSS con un manifiesto (archivos y tamaños) y un LEEME.",
        "Copie la carpeta del respaldo a un disco externo o a la nube. Guarde el .env aparte.",
        "Vuelva a iniciar la aplicación.",
      ],
    },
    { t: "code", lines: ["cd D:\\Sat\\Sat\\ERP-SAT", "D:\\Sat\\Sat\\tools\\npm.cmd run backup", "D:\\Sat\\Sat\\tools\\npm.cmd run backup -- --destino E:\\Respaldos"] },
    { t: "h2", text: "Importar el catálogo del libro maestro APU.xlsx" },
    {
      t: "steps",
      items: [
        "Haga un respaldo (sección anterior).",
        "Ejecute la importación sin --aplicar: muestra cada recurso (personal P-xxx, materiales M-xxxxx, equipos E-xxxxx, subcontratos S-xxxxx), su precio calculado y los parámetros que leerá (RMV, asignación familiar, CTS, gratificación, factor de materiales). No guarda nada.",
        "Si la vista previa es correcta, repita con --aplicar. Crea o actualiza cada recurso por su código con el mismo cálculo que Maestros (historial de precios y bitácora), guarda el factor de materiales y los parámetros REMYPE, y crea las unidades que falten. No borra nada ni cambia cotizaciones existentes. Las filas «Sin …» del libro se omiten.",
      ],
    },
    { t: "code", lines: ["cd D:\\Sat\\Sat\\ERP-SAT", "D:\\Sat\\Sat\\tools\\npm.cmd run db:importar-apu -- \"C:\\ruta\\APU.xlsx\"", "D:\\Sat\\Sat\\tools\\npm.cmd run db:importar-apu -- \"C:\\ruta\\APU.xlsx\" --aplicar"] },
    { t: "h2", text: "Restauración" },
    {
      t: "steps",
      items: [
        "Detenga la aplicación.",
        "Pruebe primero con --simular: valida el respaldo y muestra los pasos sin cambiar nada.",
        "Ejecute la restauración con --confirmar. El script detiene PostgreSQL, **renombra** las carpetas actuales a db_data.antes-AAAAMMDD-HHMMSS y storage.antes-… (no se borra nada), copia el respaldo y vuelve a iniciar la base.",
        "Inicie la aplicación y verifique las últimas cotizaciones y movimientos.",
        "Cuando confirme que todo está bien, puede eliminar las carpetas .antes-… para liberar espacio.",
      ],
    },
    { t: "code", lines: ["D:\\Sat\\Sat\\tools\\npm.cmd run restore -- D:\\Sat\\Sat\\backups\\20261109-200000 --simular", "D:\\Sat\\Sat\\tools\\npm.cmd run restore -- D:\\Sat\\Sat\\backups\\20261109-200000 --confirmar"] },
    {
      t: "note",
      tone: "warn",
      text: "Nunca copie db_data con PostgreSQL en marcha: la copia puede quedar inconsistente. Use siempre los scripts. Restaure un respaldo de prueba al menos una vez al mes para comprobar que sirve.",
    },
    { t: "h2", text: "Política recomendada" },
    {
      t: "bullets",
      items: [
        "Respaldo diario al cierre de la jornada; conservar 7 diarios, 4 semanales y 12 mensuales.",
        "Una copia fuera de la oficina (disco externo rotativo o nube).",
        "Respaldo adicional antes de cada actualización del sistema o migración.",
      ],
    },

    // ------------------------------------------------------------------ 4
    { t: "h1", text: "Usuarios, roles y permisos" },
    {
      t: "p",
      text:
        "Cada usuario tiene uno o más **roles**; cada rol otorga **permisos** (recurso + acción: VIEW ver, CREATE crear, UPDATE modificar, DELETE eliminar, APPROVE aprobar, EXPORT exportar). El rol **ADMIN** tiene todos los permisos. El sistema lee en cada solicitud si el usuario sigue activo y qué roles tiene: un cambio de roles o una desactivación rige desde el siguiente clic, sin que el usuario deba volver a ingresar.",
    },
    { t: "h2", text: "Matriz vigente de roles" },
    ...[0, 5, 10].filter((from) => from < ctx.resources.length).map((from): ManualBlock => {
      const res = ctx.resources.slice(from, from + 5);
      return {
        t: "table",
        headers: ["Rol", ...res.map((r) => RESOURCE_LABEL[r] ?? r)],
        widths: [1.4, ...res.map(() => 1)],
        rows: ctx.roles.map((r) => [`${r.name}\n(${r.code})`, ...res.map((x) => r.grants[x] ?? "—")]),
      };
    }),
    { t: "h2", text: "Gestión de usuarios" },
    {
      t: "p",
      text: "El Administrador gestiona los usuarios desde **Usuarios** en la barra lateral (/administracion/usuarios): alta con roles y contraseña inicial (mínimo 12 caracteres, letras y números), edición de roles, restablecimiento de contraseña, activar / desactivar y eliminar. Todo queda en la auditoría (entidad User).",
    },
    {
      t: "bullets",
      items: [
        "**Eliminar** borra físicamente al usuario. Si tiene registros a su nombre en tablas con llave foránea restrictiva (cotizaciones, firmas, partes, kardex…), solo se permite **forzando**: dentro de una transacción se suspenden los triggers de bloqueo de esas tablas, la autoría pasa al administrador que elimina, se reactivan los triggers y se registra el detalle en la auditoría.",
        "Las firmas de aprobación reasignadas dejan de verificarse (la firma HMAC incluye al firmante): fuerce el borrado solo con usuarios de prueba.",
        "El script de consola sigue disponible como alternativa (por ejemplo, si nadie puede ingresar como Administrador). Al crear un usuario o restablecer su contraseña muestra **una sola vez** una contraseña temporal.",
      ],
    },
    {
      t: "code",
      lines: [
        "D:\\Sat\\Sat\\tools\\npm.cmd run users -- list",
        "D:\\Sat\\Sat\\tools\\npm.cmd run users -- create juan.perez@sat.pe \"Juan Pérez\" RESIDENTE",
        "D:\\Sat\\Sat\\tools\\npm.cmd run users -- roles juan.perez@sat.pe RESIDENTE,LOGISTICA",
        "D:\\Sat\\Sat\\tools\\npm.cmd run users -- reset-password juan.perez@sat.pe",
        "D:\\Sat\\Sat\\tools\\npm.cmd run users -- disable juan.perez@sat.pe",
        "D:\\Sat\\Sat\\tools\\npm.cmd run users -- enable juan.perez@sat.pe",
      ],
    },
    {
      t: "bullets",
      items: [
        "**Desactivar** en lugar de eliminar: el historial (firmas, partes, movimientos) conserva al autor.",
        "**Segregación de funciones**: las tres firmas de una cotización (Comercial, Gerencia Técnica, Finanzas) deben ser de personas distintas, y un parte diario lo aprueba alguien distinto de quien lo registró.",
        "Mantenga al menos dos administradores activos.",
      ],
    },
    { t: "h2", text: "Cambiar los permisos de un rol" },
    {
      t: "steps",
      items: [
        "Edite la matriz ROLES en ERP-SAT\\prisma\\seed-rbac.ts (recurso → acciones separadas por coma).",
        "Ejecute **db:permisos**: aplica la matriz a los roles del sistema y no modifica usuarios, contraseñas, precios ni datos. (No use db:seed en una instalación con datos: vuelve a cargar los datos de ejemplo.)",
        "Para crear además los roles nuevos y los usuarios de demostración que falten (por ejemplo rrhh@sat.local), ejecute **db:seed-accesos**: usa SEED_DEMO_PASSWORD del .env, no toca usuarios existentes ni datos y avisa si algún usuario demo está desactivado.",
        "Los cambios rigen desde el siguiente clic de cada usuario.",
      ],
    },
    { t: "code", lines: ["D:\\Sat\\Sat\\tools\\npm.cmd run db:permisos", "D:\\Sat\\Sat\\tools\\npm.cmd run db:seed-accesos"] },
    { t: "h2", text: "Eliminar un proyecto completo" },
    {
      t: "p",
      text: "Desde Cotizaciones (papelera de la fila) o dentro de la cotización (**Eliminar proyecto**), el Administrador borra todas las revisiones de un código, en cualquier estado, con doble confirmación (casilla «Entiendo…» y escribir el código). Se ejecuta en una sola transacción, en orden: firmas SSOMA, tareo, fotos y partes diarios, cargos de PETS, Curva S, cuadrilla, IPERC, PETAR, ATS, charlas, legajo, línea base y tareas del cronograma, reservas, documentos FCC, OC, SolPed, OT, aprobaciones, TDR, visitas, APU, partidas, gastos generales y márgenes.",
    },
    {
      t: "bullets",
      items: [
        "El **kardex no se borra**: los movimientos de almacén solo se desvinculan de la OT, de la línea de OC y de la partida, de modo que los saldos y el costo promedio no cambian.",
        "Los triggers de bloqueo e inmutabilidad se suspenden solo dentro de la transacción y se reactivan antes de confirmar. Queda una entrada de auditoría «ProyectoEliminado» con el resumen.",
        "Tras confirmar se borran del disco las evidencias, los documentos FCC y las carpetas storage\\tdr\\<id> y storage\\visitas\\<id>.",
        "Haga un respaldo (npm run backup) antes si hay alguna duda: no hay papelera.",
      ],
    },

    // ------------------------------------------------------------------ 5
    { t: "h1", text: "Auditoría y solución de problemas" },
    {
      t: "p",
      text:
        "Toda operación relevante (cambios de estado, firmas, compras, recepciones, despachos, ajustes, partes diarios, exportaciones) queda en la bitácora **audit_logs** con usuario, fecha, valores anteriores y nuevos. Es de solo inserción desde la aplicación.",
    },
    {
      t: "table",
      headers: ["Síntoma", "Causa probable", "Acción"],
      widths: [1.5, 1.7, 2.4],
      rows: [
        ["La app no inicia: puerto 3000 ocupado", "Otra instancia en marcha", "Cierre la otra consola o reinicie el equipo."],
        ["PostgreSQL no arranca", "Cierre abrupto o disco lleno", "Revise D:\\Sat\\Sat\\db_data\\postgres.log; libere espacio; npm run db:start."],
        ["«Sesión expirada»", "La sesión dura 8 horas", "Iniciar sesión de nuevo."],
        ["«Stock libre insuficiente»", "El stock está reservado para otra OT", "Revise reservas en Almacén → Stock; transfiera o compre."],
        ["«La cotización está bloqueada»", "Revisión aprobada o enviada", "Cree una nueva revisión."],
        ["Firma «no coincide»", "El contenido firmado fue alterado", "No continúe: revise la bitácora y avise a Gerencia."],
      ],
    },
  ];

  return {
    kind: "MANUAL TÉCNICO",
    title: "Administración del ERP SAT",
    subtitle: "Base de datos, respaldos, usuarios y permisos",
    audience: "Administrador del sistema / Soporte TI",
    version: ctx.version,
    date: ctx.date,
    blocks,
  };
}

export { RESOURCE_LABEL };
