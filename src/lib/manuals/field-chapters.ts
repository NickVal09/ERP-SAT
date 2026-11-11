import type { ManualBlock, NavItem } from "@/lib/export/manual-generator";
import { activityTableRows } from "@/lib/export/procedure-docx";
import { PROCEDURES } from "@/lib/library/procedures";
import { disseminationSection } from "./ssoma-chapter";

/**
 * Capítulos del manual de usuario para Operaciones de campo:
 *   Supervisor de Campo · Recursos Humanos · Biblioteca y PETS, instrucciones por actividad y difusión
 */

const SUPERVISOR_MENUS: NavItem[] = ["Dashboard", "Seguridad (SSOMA)", "Biblioteca y PETS", "Operaciones", "Ayuda"];
const HR_MENUS: NavItem[] = ["Dashboard", "Cotizaciones", "Seguridad (SSOMA)", "Biblioteca y PETS", "Operaciones", "Logística", "Almacén", "RR. HH.", "Maestros", "Ayuda"];
const SUPERVISOR_USER = "Supervisor de Campo (demo) · Supervisor de Campo";
const RESIDENT_USER = "Ingeniero Residente (demo) · Ingeniero Residente";

export function supervisorChapter(): ManualBlock[] {
  return [
    { t: "h1", text: "Rol Supervisor de Campo (supervisor@sat.local)" },
    {
      t: "p",
      text: "El supervisor de campo reporta lo que pasa en obra: llena el **Informe diario de campo** (parte diario, formato SAT-CPP-IF) de las OT que tiene asignadas, con los datos del equipo intervenido, un checklist rápido, las actividades, los hallazgos, las mediciones, el avance por partida, el personal, los equipos y materiales de la OT y hasta **6 fotos** con su pie de foto. Lo envía al residente; cuando el residente (o la gerencia técnica) lo aprueba, el avance cuenta en la **Curva S**, las horas pasan al **tareo** y queda registrado el consumo de los materiales despachados con vale de salida.",
    },
    {
      t: "table",
      headers: ["Ve en la barra lateral", "Puede", "No puede"],
      widths: [1.3, 2.4, 1.4],
      rows: [["Dashboard, Seguridad (SSOMA), Biblioteca y PETS, Operaciones (solo sus OT), Ayuda", "Crear, editar y enviar partes de sus OT; subir fotos; descargar el informe en Word o PDF; ver el Gantt y la Curva S; registrar la charla de 5 minutos, el ATS y el PETAR de sus OT", "Ver OT de otros supervisores, aprobar partes, reprogramar el cronograma"]],
    },

    { t: "h2", text: "Ingreso y navegación" },
    {
      t: "screen",
      title: "Operaciones · Mis órdenes de trabajo",
      nav: "Operaciones",
      visible: SUPERVISOR_MENUS,
      user: SUPERVISOR_USER,
      buttons: ["＋ Nuevo parte diario"],
      lines: [
        "Partes por aprobar 1 · Observados 0",
        "OT          Proyecto                         Estado        Avance   Supervisor",
        "OT-26-0001  Instalación de tablero general…  En ejecución  45.2 %   Supervisor de Campo (demo)   [Gantt y Curva S]",
      ],
      caption: "El supervisor solo ve las OT donde figura como supervisor asignado.",
    },
    {
      t: "steps",
      items: [
        "Ingrese con **supervisor@sat.local** y la contraseña que le entregó el administrador (en la instalación de demostración, la contraseña demo del archivo .env; nunca se escribe en este manual).",
        "La barra lateral muestra **Seguridad (SSOMA)**, **Biblioteca y PETS** y **Operaciones**. En Operaciones ve solo **sus** OT; si una OT no aparece, pida al residente que lo asigne como supervisor en el panel de la OT (**Equipo y cuadrilla**).",
        "Desde un celular o tableta funciona igual: el menú de módulos aparece en la barra azul superior.",
      ],
    },

    { t: "h2", text: "Llenar el informe diario de campo" },
    {
      t: "screen",
      title: "Operaciones › Partes › Nuevo informe diario de campo",
      nav: "Operaciones",
      visible: SUPERVISOR_MENUS,
      user: SUPERVISOR_USER,
      buttons: ["Enviar para aprobación", "Guardar borrador"],
      fields: [
        ["1. Datos generales*", "OT-26-0001 · 18/11/2026 · Día · 07:30 a 17:00", "Un parte por turno y día"],
        ["TAG / Tipo / Taller", "MTR-101 · Preventivo · Eléctrico", "TAG por defecto: el de la OT"],
        ["2. Checklist rápido (Sí / No)", "Equipo trabajando: No · LOTO ejecutado: Sí · Herramientas completas: Sí · Repuestos disponibles: Sí", "Más charla, ATS y PETAR"],
        ["3. Resumen de actividades", "1. Bloqueo LOTO del MTR-101  2. Medición de aislamiento con megóhmetro", "Numeradas; se reordenan"],
        ["4. Observaciones y hallazgos", "Rodamiento lado acople con ruido; cambio en la próxima parada", ""],
        ["5. Mediciones y pruebas (opcional)", "Capacitancia C1 · µF · medido 49.2 · referencia 50.0 → error −1.60 %", "Error % automático"],
        ["6. Avance, personal, equipos y materiales", "01.02.00 · 120 m · Quispe Mamani, J. C. 8 HN · Fluke 726 · Cable NYY 120 m (VS-26-0003)", "Solo recursos de la OT"],
        ["7. Evidencias fotográficas", "4/6 fotos con pie de foto", "Se comprimen a WebP"],
      ],
      lines: ["Verificación SSOMA: ✓ Charla de 5 minutos · ✓ SCTR y EMO del personal · ✓ PETAR firmados de las partidas de alto riesgo"],
      caption: "Informe diario de campo (SAT-CPP-IF): siete secciones en el orden del formato del cliente.",
    },
    {
      t: "steps",
      items: [
        "En **Operaciones** presione **Nuevo parte diario** (o, dentro de la OT, **Registrar parte diario**).",
        "**1. Datos generales**: elija la **OT**, la **Fecha**, el **Turno** y las horas de inicio y fin (se proponen las del parte anterior). Anote el **TAG** del equipo intervenido (por defecto, el de la OT), el tipo de mantenimiento (**Preventivo / Correctivo**) y el taller (**Eléctrico / Instrumentación**).",
        "**2. Checklist rápido y SSOMA**: responda **Sí / No** a ¿Equipo trabajando?, ¿Permiso LOTO ejecutado?, ¿Herramientas completas? y ¿Repuestos disponibles?. La **charla de 5 minutos** se registra antes en **Seguridad (SSOMA) › Charlas de 5 min** y el parte toma el tema y los asistentes. Marque la verificación del **ATS** y del **PETAR**, el clima, las interferencias, las condiciones de seguridad y los incidentes (vacío = «Sin incidentes»).",
        "**3. Resumen de actividades**: con **Agregar actividad** escriba cada tarea del día; quedan numeradas y puede cambiarles el orden.",
        "**4. Observaciones y hallazgos**: lo que encontró en el equipo y lo que queda pendiente o se recomienda.",
        "**5. Mediciones y pruebas** (opcional): con **Agregar medición** registre el ítem, la unidad (µF, A, mA, MΩ…), el valor medido y la referencia. El sistema calcula el **error % = (medido − referencia) ÷ referencia × 100** cuando ambos son números.",
        "**6. Avance por partida**: escriba el metrado **Ejecutado hoy** en cada partida trabajada; la tabla muestra el contratado, el acumulado aprobado y el saldo. Debajo de cada partida aparecen los PETS / protocolos que aplican.",
        "**Personal**: solo aparecen los trabajadores asignados a la cuadrilla de la OT en la fecha del parte; registre sus horas normales (**HN**) y extras al **25 %** y **35 %**. Si falta alguien, pida al residente que lo asigne en la OT. Quien tenga el SCTR o el EMO vencido no puede incluirse.",
        "**Equipos e instrumentos**: solo aparecen los equipos despachados a la OT (incluidos instrumentos como el **Fluke 726** o **744**), con marca, modelo y serie; registre horas de operación y standby.",
        "**Materiales y repuestos**: solo aparecen los materiales entregados a la OT con **Vale de Salida**, con lo despachado, el saldo y el número de vale. Registre la cantidad consumida: no puede superar el saldo.",
        "Presione **Guardar borrador** para seguir más tarde, o **Enviar para aprobación** cuando esté completo. El envío solo se habilita con la **Verificación SSOMA** conforme: charla del turno, personal con SCTR y EMO vigentes y un **PETAR firmado** del día para cada partida de alto riesgo trabajada (capítulo 10).",
      ],
    },
    { t: "note", text: "Si un equipo, trabajador o material no aparece en la lista, no es un error del parte: primero debe estar en la OT (cuadrilla asignada, equipo despachado en Almacén › Equipos o material entregado con vale en Almacén › Despachos). Cada lista vacía trae el enlace para hacerlo." },

    { t: "h2", text: "Subir las fotos de evidencia" },
    {
      t: "steps",
      items: [
        "En **Evidencias** use **Agregar fotos** (en el celular abre la cámara o la galería). Máximo **6 fotos** por parte.",
        "El navegador **comprime** cada foto (WebP, máx. 1600 px por lado; JPEG si el navegador no admite WebP) antes de enviarla: suben rápido aun con datos móviles.",
        "Cada foto necesita su **pie de foto** (qué se ve y dónde: «Medición de aislamiento del motor MTR-101 con megóhmetro»). Sin pie de foto no se puede enviar.",
        "Las fotos se guardan en el servidor en **storage\\evidencias\\<código de OT>\\<fecha>** y solo las ven usuarios con acceso a la OT.",
      ],
    },
    { t: "note", text: "Tome las fotos de la actividad, del antes y el después, y de los registros SSOMA (charla, ATS). Evite fotos de personas sin EPP: el informe se entrega al cliente." },

    { t: "h2", text: "Enviar, modificar y descargar el informe diario de campo" },
    {
      t: "table",
      headers: ["Estado del parte", "Qué significa", "Qué hace el supervisor"],
      widths: [1.1, 2.2, 2.2],
      rows: [
        ["Borrador", "Guardado, aún no enviado", "**Modificar borrador**, completar y **Enviar para aprobación**"],
        ["Enviado", "Pendiente de aprobación del residente o la gerencia técnica", "Puede **Modificar** mientras no se apruebe; al guardar vuelve a Borrador y debe reenviarlo (conserva su número)"],
        ["Observado", "El revisor lo devolvió con un comentario", "Leer la observación, **Corregir y reenviar**"],
        ["Aprobado", "Cuenta en el avance, la Curva S y el tareo", "Nada: ya no se puede modificar"],
      ],
    },
    {
      t: "steps",
      items: [
        "Abra el parte (número **PD-…** en la lista de partes de la OT) para ver el detalle, en el mismo orden del formato SAT-CPP-IF.",
        "Para cambiar algo antes de la aprobación use **Modificar** en la fila del parte (lista de partes de la OT) o el botón de la vista del parte. Pueden modificarlo quien lo registró, el supervisor o el residente de la OT y el Administrador; cada cambio queda en la auditoría.",
        "Presione **Descargar Informe en Word (.docx)** (o **PDF**) para obtener el **Informe diario de campo** con el formato y el logo de SAT INDUSTRIALES S.A.C., en este orden: 1) datos generales (OT, TAG, tipo de mantenimiento, taller, fecha, turno y horas), 2) checklist Sí/No y SSOMA, 3) actividades, 4) observaciones y hallazgos, 5) mediciones con su error %, 6) recursos y avance (avance físico, mano de obra HN/25 %/35 %, equipos, materiales con su vale de salida), 7) evidencias en 2 columnas, y la conformidad con las firmas del Supervisor de Campo, el Residente de Obra y la Supervisión del Cliente.",
        "El archivo se llama **Informe_Diario_<OT>_<FECHA>.docx** (en turno noche termina en **_Noche**). El acumulado solo considera partes **aprobados**.",
      ],
    },

    { t: "h2", text: "Verificar la Curva S y el Gantt" },
    {
      t: "screen",
      title: "Operaciones › OT-26-0001 › Cronograma",
      nav: "Operaciones",
      visible: SUPERVISOR_MENUS,
      user: SUPERVISOR_USER,
      lines: ["BAC S/ 13,712.40   PV S/ 6,180.00   EV S/ 5,920.50   SV −259.50   SPI 0.96   CPI 1.02", "── PV (planificado, línea base)   ── EV (ganado, partes aprobados)   ── AC (costo real)"],
      caption: "Curva S de la OT: valor planificado, valor ganado y costo real.",
    },
    {
      t: "steps",
      items: [
        "En la lista de OT presione **Gantt y Curva S** (o en el panel de la OT, **Cronograma y línea base**).",
        "**Gantt**: barras por partida con su duración (metrado ÷ rendimiento diario del APU), dependencias, % de avance y, en gris, la línea base. Las partidas de la **ruta crítica** van en rojo y con la etiqueta «crítica». Cambie la escala con **Días / Semanas / Meses** y use **Hoy** para ubicarse.",
        "**Curva S**: **PV** (costo presupuestado acumulado según la línea base), **EV** (valor ganado de los partes **aprobados**) y **AC** (costo real). Pase el cursor para leer los valores y la variación del día.",
        "**SV = EV − PV** (negativo: atraso) y **CV = EV − AC** (negativo: sobrecosto). **SPI** y **CPI** menores que 1 piden acción: informe al residente.",
        "Su parte recién mueve la curva EV cuando se **aprueba**.",
        "Presione **Exportar Gantt y Curva S (.xlsx)** para descargar **Cronograma_CurvaS_<OT>.xlsx**: hoja **Dashboard y Curva S** (gráfico PV/EV/AC y KPI con fórmulas: CV, SV, CPI, SPI, EAC; cambie la **fecha de corte** en la celda C15 y todo se recalcula), **Cronograma Gantt** (partidas con metrado, rendimiento, duración, inicio/fin, avance real y estado, y la matriz por día o semana: azul = planificado, verde = ejecutado, ámbar = ejecutado fuera de plan), **Datos de avance** (partes, vales y servicios por fecha con HH y costo imputado) y **Calendario** (días no laborables y feriados).",
      ],
    },
  ];
}

export function residentFieldSections(): ManualBlock[] {
  return [
    { t: "h2", text: "Cronograma Gantt y línea base contractual" },
    {
      t: "steps",
      items: [
        "Al **adjudicar** la cotización, el sistema crea la OT y su cronograma: la duración de cada partida es **metrado total ÷ rendimiento diario** del APU (redondeada a días hábiles), calendarizada con el calendario de obra (lunes a sábado y feriados 2026–2027 de **Maestros › Calendario**). Esa programación queda como **Línea base v1 (contractual)**.",
        "En la OT abra **Cronograma y línea base**. En **Reprogramar (cuadrillas y dependencias)** puede cambiar cuadrillas, duración, predecesoras (tipo **FS** fin-inicio o **SS** inicio-inicio y desfase) y la fecha de inicio; presione **Reprogramar**. La línea base no cambia: el Gantt muestra la desviación.",
        "Si la OT es anterior a esta función, use **Generar cronograma desde el APU**.",
        "Una nueva línea base (v2, v3…) solo se fija con aprobación de la gerencia técnica (**Fijar línea base v2**, con el motivo: ampliación de plazo, adicional, etc.).",
      ],
    },
    { t: "h2", text: "Asignar supervisor y cuadrilla a la OT" },
    {
      t: "screen",
      title: "Operaciones › OT-26-0001 › Equipo y cuadrilla",
      nav: "Operaciones",
      visible: HR_MENUS,
      user: RESIDENT_USER,
      buttons: ["Guardar equipo", "Asignar personal"],
      lines: [
        "Req. Personal (HH)   Cargo                   HH presup.  HH asignadas  HH trabajadas",
        "MO-0001              Operario electricista       96.00         96.00          40.00",
        "Candidatos: Quispe Mamani, J. C. (Operario) ✓ habilitado · Flores Ccori, M. Á. ✗ SCTR vencido",
      ],
      caption: "Requerimiento de personal en HH (del APU) y asignación de trabajadores habilitados.",
    },
    {
      t: "steps",
      items: [
        "En **Equipo y cuadrilla** elija el **Residente** y el **Supervisor** de la OT y presione **Guardar equipo**. El supervisor verá la OT al ingresar.",
        "La tabla **Req. Personal (HH)** muestra, por cargo, las horas hombre presupuestadas en los APU, las asignadas y las trabajadas (partes aprobados).",
        "Abra **Asignar personal**, marque a los trabajadores y presione **Asignar**. El sistema **no permite** asignar a quien tenga el SCTR o el EMO vencido o faltante, o EMO «No apto»; advierte si vencen en los próximos 15 días o si el EMO tiene restricciones.",
      ],
    },
    { t: "h2", text: "Aprobar u observar los partes del supervisor" },
    {
      t: "steps",
      items: [
        "En la OT, la lista **Partes diarios** marca los **Enviados**. Abra el parte y revise el avance (contra el saldo), la cuadrilla y sus horas, los materiales y las fotos.",
        "Presione **Aprobar**: el avance suma al acumulado y a la **Curva S (EV)**, las horas de la cuadrilla nominal pasan al **tareo semanal** y queda registrado el consumo de los materiales. La salida de almacén ya se hizo con el **Vale de Salida** (que imputa el costo a la OT): aprobar el parte **no descuenta stock otra vez**. Lo consumido en partes aprobados ya no se puede devolver al almacén.",
        "Si algo no corresponde, presione **Observar** y escriba el motivo: el parte vuelve al supervisor para corregirlo y reenviarlo.",
        "Nadie aprueba un parte que él mismo registró.",
      ],
    },
  ];
}

export function hrChapter(): ManualBlock[] {
  return [
    { t: "h1", text: "Recursos Humanos: personal, habilitación y tareo" },
    {
      t: "p",
      text: "El módulo **RR. HH.** lleva la ficha de cada colaborador (DNI, cargo, régimen, sueldo y datos de planilla, tarifa, SCTR, EMO y capacitaciones), permite la **carga masiva desde el Excel de planilla mensual**, controla que solo trabaje personal **habilitado** y consolida el **tareo semanal** desde los partes aprobados. Lo usan el residente, la gerencia técnica, SSOMA (consulta y actualización de habilitaciones) y Finanzas (consulta y exportación).",
    },
    {
      t: "note",
      text: "El rol **Recursos Humanos** (usuario de demostración rrhh@sat.local) tiene acceso completo a RR. HH. y solo de consulta a la Biblioteca y PETS. En su barra lateral ve únicamente **Dashboard**, **Biblioteca y PETS**, **RR. HH.** y **Ayuda**: no ve cotizaciones, operaciones, logística ni almacén.",
    },
    { t: "h2", text: "Alta de un colaborador" },
    {
      t: "screen",
      title: "RR. HH. › Personal › Nuevo colaborador",
      nav: "RR. HH.",
      visible: HR_MENUS,
      user: RESIDENT_USER,
      tabs: { items: ["Personal", "Tareo semanal", "Cargos"], active: "Personal" },
      buttons: ["Guardar"],
      fields: [
        ["DNI*", "99000001", "8 dígitos (o carné de extranjería)"],
        ["Apellidos* / Nombres*", "Quispe Mamani · Juan Carlos", ""],
        ["Cargo*", "Operario electricista", "Vinculado al recurso MO del APU"],
        ["Régimen*", "Construcción civil", "Construcción civil, general, MYPE, locación"],
        ["Tarifa hora / jornal", "11.10 / 88.80", "Tarifa de planilla para el tareo"],
        ["Fecha de ingreso / cese", "04/11/2024 · —", "Cese pasado = cesado; vacío = vigente"],
        ["Planilla: sueldo, asignación familiar", "2 800.00 · Sí (113.00)", "Botón «Tarifa desde el sueldo»"],
        ["Pensiones, CUSPP, banco, cuenta", "AFP Integra (mixta) · 612345JQMMA7 · BCP · 19312345678012", "Cuenta solo con dígitos"],
        ["SCTR: aseguradora, póliza, vencimiento*", "Rímac · SCTR-2026 · 31/03/2027", "Obligatorio para campo"],
        ["EMO: fecha, vencimiento, resultado*", "15/01/2026 · 15/01/2027 · Apto", "Apto / Apto con restricciones / No apto"],
      ],
      caption: "Ficha del colaborador.",
    },
    {
      t: "steps",
      items: [
        "Vaya a **RR. HH.** › **Personal** y presione **Nuevo colaborador**.",
        "Complete DNI, apellidos y nombres, **Cargo** (si no existe, créelo en la pestaña **Cargos** y vincúlelo a su recurso de mano de obra del APU), **Régimen** y la **tarifa**.",
        "Registre el **SCTR** (aseguradora, póliza y vencimiento) y el **EMO** (fecha, vencimiento y resultado). Presione **Guardar**.",
        "En la ficha agregue las **Capacitaciones** (inducción SSOMA, trabajos en altura, LOTO, riesgo eléctrico…) con su fecha y vigencia.",
        "Para registrar el **cese**, ponga la **Fecha de cese** (o desmarque **Activo**): si la fecha ya pasó queda **CESADO**, se liberan sus asignaciones abiertas y sale de los partes. Para un **reingreso**, borre la fecha de cese y marque **Activo**.",
        "Con el **sueldo** registrado, la ficha muestra el **Costo hora-hombre según planilla** (tarifa de planilla y costo empresa por hora y por día) frente a la **tarifa APU** del cargo.",
      ],
    },
    { t: "h2", text: "Carga masiva de personal (Excel)" },
    {
      t: "p",
      text: "Para dar de alta o actualizar a muchos colaboradores a la vez se usa el **Excel de la planilla mensual** (formato «PLANILLA MENSUAL SAT…», hoja **PLANILLA**) o la **plantilla modelo** que descarga el propio ERP. El cruce es por **DNI**: quien ya existe se actualiza y nunca se duplica. Nada se guarda hasta que usted confirme. Requiere permiso de **creación** en RR. HH. (y de **modificación** para actualizar fichas existentes o crear cargos).",
    },
    {
      t: "flow",
      steps: [
        "1. Archivo\nArrastrar el .xlsx",
        "2. Vista previa\nverde = listo · rojo = error",
        "3. Cargos y régimen\ncargo del ERP y tarifa APU",
        "4. Confirmar\nlote PER-AA-NNNN",
        "5. Habilitar\nSCTR y EMO en la ficha",
      ],
      caption: "Carga masiva de personal desde la planilla mensual.",
    },
    {
      t: "screen",
      title: "RR. HH. › Personal › Carga masiva de personal (Excel)",
      nav: "RR. HH.",
      visible: HR_MENUS,
      user: RESIDENT_USER,
      tabs: { items: ["Personal", "Tareo semanal", "Cargos"], active: "Personal" },
      buttons: ["Importar 10 colaborador(es)", "Descargar plantilla modelo (.xlsx)", "Volver a leer"],
      lines: [
        "1. Archivo: PLANILLA MENSUAL SAT - OUTSOURCING.xlsx · Hoja: PLANILLA · encabezados en las filas 10 a 12",
        "Filas 10 · Nuevos 8 · Se actualizan 2 · Sin cambios 0 · Cesados 0 · Errores 0",
        "Cargo en la planilla        Cargo del ERP                     Tarifa APU",
        "TECNICO ELECTRICISTA        + Crear «Técnico electricista»    P-015 · S/ 21.66/h",
        "☑ 13  Nuevo    99000001  QUISPE MAMANI, JUAN CARLOS  3 700.00 + AF 113.00  S/ 19.97/h · APU S/ 21.66",
        "☐ 15  Error    —         (DNI vacío)                     — corrija el archivo y vuelva a cargarlo",
      ],
      caption: "Vista previa por fila antes de confirmar la carga masiva.",
    },
    {
      t: "steps",
      items: [
        "Vaya a **RR. HH.** › **Personal** y presione **Carga masiva de personal (Excel)**. Si no tiene la planilla, presione **Descargar plantilla modelo (.xlsx)**: trae las columnas en las mismas letras, listas desplegables (SI/NO, AFP, bancos, cargos) y una hoja de instrucciones.",
        "**Arrastre** el archivo .xlsx o .xlsm a la zona punteada (o haga clic para elegirlo). Se lee la hoja **PLANILLA**; si los datos están en otra pestaña, elíjala en **Hoja**.",
        "Revise **Columnas leídas**: el ERP verifica que cada dato esté en su letra del formato SAT; si una columna se movió, la ubica por el texto del encabezado y la marca en ámbar.",
        "Revise la tabla de **Cargos**: cada cargo del Excel se asocia al cargo del ERP con el mismo nombre (o uno ya recordado). Si no existe, se propone **Crear** y se vincula a la tarifa de mano de obra del APU con el mismo puesto. Puede elegir otro cargo: el texto de la planilla se recuerda para la próxima carga.",
        "Elija el **Régimen laboral de los nuevos** (por defecto MYPE, el mismo de la tarifa del APU). Los existentes conservan su régimen.",
        "Revise las filas: **verde** = lista para crear o actualizar (con los cambios «antes → después»), **rojo** = error que impide importarla (corrija el Excel y vuelva a cargarlo), texto **ámbar** = aviso. Desmarque una fila para excluirla.",
        "Presione **Importar…**, lea el resumen, marque **Revisé la vista previa y confirmo la carga** y presione **Confirmar importación**. Todo se guarda en una sola operación (o nada) con un número **PER-AA-NNNN** y queda en **Cargas de personal registradas** y en la auditoría.",
        "Los colaboradores nuevos quedan con **SCTR y EMO «Pendiente de documento»**: no pueden asignarse a una OT, ir en un parte diario ni salir a campo hasta que se registren en su ficha (filtro **Alertas SCTR / EMO**).",
      ],
    },
    {
      t: "table",
      headers: ["Columna", "Dato", "Regla de lectura"],
      widths: [0.8, 1.6, 3.6],
      rows: [
        ["C", "Apellidos y nombres*", "Con coma: «APELLIDOS, NOMBRES». Sin coma: las dos primeras palabras son los apellidos (DE, DEL, LA, LAS, LOS, SAN, SANTA, VAN, VON, DA, DI, MC, MAC se unen a la palabra siguiente); con solo dos palabras, una es apellido y otra nombre. Se respeta la escritura del archivo."],
        ["D", "Cargo*", "Se asocia a un cargo del ERP por nombre, código o alias; «de», «y», «&» no cuentan (se avisa como nombre parecido)."],
        ["E", "DNI / C.E.*", "8 dígitos = DNI (si Excel quitó los ceros iniciales se completan y se avisa); 9 a 12 caracteres = carné de extranjería."],
        ["F / G", "Fecha de ingreso / cese", "Fecha de Excel o DD/MM/AAAA. Cese ya ocurrido = CESADO; cese futuro = activo con cese programado."],
        ["J / L", "Asignación familiar (SI/NO) / monto", "Si dice SI sin monto, se usa el 10 % de la RMV vigente y se avisa."],
        ["K", "Sueldo básico*", "Número mayor que 0; se avisa si es menor que la RMV."],
        ["AR / BG", "AFP u ONP / CUSPP", "HABITAT, INTEGRA, PRIMA, PROFUTURO (con MIXTA = comisión mixta; sin ella, sobre el flujo) u ONP."],
        ["BH / BI", "Banco / cuenta", "Banco con nombre uniforme (BCP, Interbank, BBVA…); la cuenta se guarda solo con dígitos."],
      ],
    },
    {
      t: "table",
      headers: ["Situación", "Resultado"],
      widths: [2.4, 3.6],
      rows: [
        ["DNI nuevo", "Se crea el colaborador (activo, con el régimen elegido) con la nota «Alta por carga masiva»."],
        ["DNI que ya existe", "Se actualizan cargo, sueldo, asignación familiar, fechas, pensiones y cuenta; se conservan nombres, régimen, SCTR y EMO."],
        ["Celda vacía en el Excel", "No borra el dato que ya tiene el ERP."],
        ["Fila con leyenda «PERSONAL DE BAJA»", "Queda cesado aunque no tenga fecha de cese."],
        ["Estaba cesado y vuelve sin fecha de cese", "Reingreso: vuelve a activo."],
        ["Colaborador del ERP que no está en el archivo", "No se toca (cada planilla —Outsourcing, Oficina, GAT…— se carga por separado)."],
        ["Mismo archivo cargado otra vez", "Se avisa con el número de la carga anterior; solo se aplican las diferencias."],
      ],
    },
    {
      t: "note",
      title: "Tarifa de planilla y costo hora-hombre",
      text: "**Tarifa de planilla** (tareo): valor-hora = (sueldo + asignación familiar) ÷ 30 ÷ 8 y jornal = (sueldo + AF) ÷ 30; se guarda en la ficha. **Costo empresa**: la misma fórmula del tarifario de Maestros › Recursos (MYPE: sueldo + AF + feriados + CTS ½ + gratificación ½ + vacaciones + EsSalud + SCTR + Vida Ley + EPP + EMO, entre 30 días × 8 h; régimen general con sus tasas), con las tasas de la tarifa vinculada al cargo. Se compara con la **tarifa APU**; la carga **nunca cambia** esa tarifa: si la planilla real difiere, actualícela usted en Maestros › Recursos.",
      tone: "info",
    },
    { t: "h2", text: "Verificar SCTR y EMO" },
    {
      t: "table",
      headers: ["Indicador", "Condición", "Efecto"],
      widths: [1.2, 2.2, 2.2],
      rows: [
        ["Vigente (verde)", "Vence en más de 15 días", "Puede asignarse y reportarse"],
        ["Por vencer (ámbar)", "Vence en 15 días o menos, o EMO apto con restricciones", "Puede trabajar; renovar a tiempo"],
        ["Vencido / pendiente de documento (rojo)", "SCTR o EMO vencido o pendiente de documento (no registrado), o EMO no apto, o colaborador cesado", "Bloqueado: no se asigna a OT, no entra en el parte ni sale a campo"],
      ],
    },
    {
      t: "steps",
      items: [
        "En **RR. HH.** › **Personal** use el filtro **Alertas SCTR / EMO** para ver a quienes tienen el SCTR o el EMO vencido o por vencer.",
        "Abra la ficha, actualice la nueva póliza o el nuevo examen y **Guardar**: el bloqueo se levanta de inmediato.",
        "Las mismas alertas aparecen en el panel **Equipo y cuadrilla** de cada OT.",
      ],
    },
    { t: "h2", text: "Tareo semanal" },
    {
      t: "screen",
      title: "RR. HH. › Tareo semanal",
      nav: "RR. HH.",
      visible: HR_MENUS,
      user: RESIDENT_USER,
      tabs: { items: ["Personal", "Tareo semanal", "Cargos"], active: "Tareo semanal" },
      buttons: ["Exportar Excel", "Anterior", "Semana actual", "Siguiente"],
      lines: [
        "Semana 2026-S46 · 09/11/2026 al 15/11/2026",
        "Colaborador          Lun Mar Mié Jue Vie Sáb Dom   HN   25 %  35 %  Dom./fer.  Total  Importe",
        "Quispe Mamani, J. C.  10   9   F   ·   ·   ·   4    16    2     1      4        23    278.50",
      ],
      caption: "Tareo semanal consolidado de los partes aprobados y los registros manuales.",
    },
    {
      t: "steps",
      items: [
        "Vaya a **RR. HH.** › **Tareo semanal**. La semana va de **lunes a domingo**; navegue con **Anterior / Siguiente** o elija una fecha. Filtre por **OT** si lo necesita.",
        "Las horas se llenan solas al **aprobar** los partes diarios con cuadrilla nominal. Las horas del **domingo** y de los **feriados** del calendario pasan a la columna **Dom./fer.**",
        "Para faltas, descanso médico, vacaciones, permisos o trabajos fuera de parte use **Registro manual de asistencia** (al pie de la página).",
        "El **Importe** estimado = tarifa hora × (HN + 1,25 × H25 + 1,35 × H35 + 2 × Dom./fer.).",
        "Presione **Exportar Excel** para obtener el tareo con el formato de la empresa (encabezado, días, totales con fórmulas, leyenda y firmas) para planillas.",
      ],
    },
  ];
}

export function libraryChapter(): ManualBlock[] {
  return [
    { t: "h1", text: "Biblioteca y PETS: instructivos por actividad y difusión" },
    {
      t: "p",
      text: "**Biblioteca y PETS** (barra lateral) reúne los procedimientos escritos de trabajo seguro (**PETS**), instructivos y protocolos de prueba de la empresa, por especialidad, con su versión, los PETAR que exige y cuántos trabajadores firmaron su difusión. Cada uno se puede leer en pantalla, descargar en **Word** o **Imprimir / PDF** desde el navegador; **Biblioteca completa (Word)** descarga todos en un solo documento. El residente, SSOMA y la gerencia técnica pueden **cargar** documentos propios o del cliente (PDF firmado, Word, Excel); si se reutiliza un código, se carga como nueva versión.",
    },
    {
      t: "table",
      headers: ["Código", "Documento", "Especialidad"],
      widths: [1.1, 3.3, 1.1],
      rows: PROCEDURES.map((p) => [p.code, p.title, p.specialty]),
    },
    { t: "h2", text: "Instrucciones estándar por actividad del APU" },
    {
      t: "p",
      text: "Qué documento aplica a cada tipo de partida cotizada, qué controla el supervisor y qué registra en el parte diario. En el parte, debajo de cada partida, el ERP muestra los documentos que aplican según su descripción.",
    },
    {
      t: "table",
      headers: ["Actividad del APU", "Documentos", "Puntos de control", "Registro en el parte diario"],
      widths: [1.4, 1.2, 2, 1.7],
      rows: activityTableRows(),
    },
    {
      t: "note",
      text: "Los valores de los procedimientos (tensión de megado, radios de curvatura, distancias) son referencias de buena práctica y de las normas citadas. Prevalecen la especificación del proyecto, la hoja técnica del fabricante y los estándares del cliente.",
    },
    ...disseminationSection(),
  ];
}
