import type { ManualBlock, NavItem } from "@/lib/export/manual-generator";
import { DEFAULT_COLOR_CODE, MONTH_NAMES, PETAR_CHECKLIST, PETAR_LABEL, PETAR_TYPES, TOOL_CHECKLIST } from "@/lib/ssoma/catalog";

/**
 * Capítulo de Seguridad y Salud en el Trabajo (SSOMA) del manual de usuario, la
 * difusión de PETS y la importación del inventario desde Excel.
 */

const SSOMA_MENUS: NavItem[] = ["Dashboard", "Seguridad (SSOMA)", "Biblioteca y PETS", "Operaciones", "RR. HH.", "Almacén", "Ayuda"];
const SSOMA_USER = "Supervisor SSOMA (demo) · SSOMA";
const LOGISTICA_MENUS: NavItem[] = ["Dashboard", "Cotizaciones", "Seguridad (SSOMA)", "Biblioteca y PETS", "Logística", "Almacén", "Maestros", "Ayuda"];
const LOGISTICA_USER = "Usuario Logística y Almacén (demo) · Logística / Compras";

export function ssomaChapter(): ManualBlock[] {
  return [
    { t: "h1", text: "Seguridad y Salud en el Trabajo (SSOMA)" },
    {
      t: "p",
      text:
        "El módulo **Seguridad (SSOMA)** de la barra lateral concentra los registros de seguridad exigidos por la Ley 29783, el DS 005-2012-TR y la RM 050-2013-TR: el **legajo técnico de seguridad** de cada obra (PETS por partida, PETAR exigidos y matriz IPERC), los permisos de trabajo de alto riesgo (**PETAR**) con firma táctil, el **ATS**, la **charla de 5 minutos**, la **inspección pre-uso** de equipos con la cinta de color del mes, la **entrega de EPP** y las **inducciones**. Lo usan el supervisor SSOMA (todo), el residente (registra y firma), el supervisor de campo (registra charlas, ATS y PETAR de sus OT), la gerencia técnica (consulta) y Almacén (inspecciones).",
    },
    {
      t: "flow",
      steps: [
        "Adjudicación\nLa OT nace con su legajo: PETS, PETAR e IPERC",
        "Antes de iniciar\nATS de la cuadrilla y PETAR firmado",
        "Charla de 5 min\nTema y asistentes del turno",
        "Equipos\nInspección pre-uso APTA → despacho",
        "Parte diario\nSe envía y aprueba solo con SSOMA conforme",
      ],
      caption: "Controles SSOMA a lo largo de la ejecución de una OT.",
    },
    {
      t: "screen",
      title: "Seguridad (SSOMA) › Panel",
      nav: "Seguridad (SSOMA)",
      visible: SSOMA_MENUS,
      user: SSOMA_USER,
      tabs: { items: ["Panel", "PETAR", "ATS", "Charlas de 5 min", "Inspecciones pre-uso", "Entrega de EPP", "Inducciones"], active: "Panel" },
      buttons: ["Nuevo PETAR", "Nuevo ATS", "Charla de 5 min"],
      lines: [
        "OT abiertas 2 · Charlas de hoy 1/2 · PETAR de hoy 1 (+1 por firmar) · ATS 2 · Inspecciones 8/9 · Personal no habilitado 0",
        "Cinta de inspección de noviembre: Rojo",
        "OT-26-0001  Instalación de tablero general  PETS 6  PETAR Altura · Eléctrico/LOTO  IPERC 24 (3 significativos)  [Legajo]",
      ],
      caption: "Panel SSOMA: indicadores del día, cinta del mes y legajo de cada OT abierta.",
    },

    { t: "h2", text: "Legajo técnico de seguridad de la obra" },
    {
      t: "p",
      text: "Al **generar la OT** desde la cotización adjudicada, el ERP compila el legajo automáticamente: vincula cada partida con sus PETS (los de su plantilla APU o los sugeridos por la descripción, según las instrucciones por actividad de la Biblioteca), calcula los **PETAR que exige la obra** y arma la **matriz IPERC inicial** con los peligros y controles de cada PETS. El vínculo partida → PETS queda en la base de datos y es el que usa el parte diario para exigir el PETAR.",
    },
    {
      t: "steps",
      items: [
        "En **Seguridad (SSOMA)** presione **Legajo** en la fila de la OT.",
        "En **PETS por partida** revise los procedimientos de cada partida; con el lápiz puede marcar o quitar PETS (queda como «Elegido»). Al guardar se actualizan los PETAR exigidos y se agregan las filas IPERC de los PETS nuevos.",
        "En **Matriz IPERC** ajuste la evaluación en campo: índices A (personas expuestas), B (procedimientos), C (capacitación), D (exposición) y S (severidad), las medidas de control, el riesgo residual y el responsable. **Agregar peligro** suma filas propias de la obra.",
        "**Actualizar legajo** vuelve a compilar sin perder la IPERC editada; **Rehacer IPERC** la reconstruye desde los PETS (pide confirmación).",
        "**Descargar legajo (.docx)** entrega el Legajo Técnico de Seguridad en Word: datos de la obra, PETAR exigidos, PETS por partida, procedimientos, matriz IPERC en hoja apaisada y, como anexo, el texto completo de cada PETS.",
      ],
    },
    {
      t: "table",
      headers: ["Nivel de riesgo (P × S)", "Puntaje", "Acción"],
      widths: [1.4, 0.8, 3],
      rows: [
        ["Trivial", "4", "No requiere acción específica."],
        ["Tolerable", "5 – 8", "Mantener los controles; no es significativo."],
        ["Moderado", "9 – 16", "Significativo: reducir el riesgo con controles en un plazo definido."],
        ["Importante", "17 – 24", "Significativo: no iniciar el trabajo hasta reducir el riesgo."],
        ["Intolerable", "25 – 36", "Prohibido el trabajo hasta reducir el riesgo."],
      ],
    },

    { t: "h2", text: "PETAR: permiso de trabajo de alto riesgo" },
    {
      t: "screen",
      title: "Seguridad (SSOMA) › PETAR › Nuevo",
      nav: "Seguridad (SSOMA)",
      visible: SSOMA_MENUS,
      user: SSOMA_USER,
      buttons: ["Emitir PETAR"],
      fields: [
        ["Orden de trabajo*", "OT-26-0001 · Instalación de tablero general", "Solo OT abiertas"],
        ["Tipo de PETAR*", "Trabajo en altura", "Altura, caliente, espacio confinado, eléctrico/LOTO"],
        ["Fecha* / Horario", "18/11/2026 · 08:00 – 17:00", ""],
        ["Lugar exacto* / Descripción*", "Nave de molienda, eje C-4, +6,00 · Montaje de bandeja", ""],
        ["Partidas cubiertas", "02.01 Bandejas portacables (exige este PETAR)", "Vacío = toda la OT"],
        ["Personal autorizado*", "Quispe Mamani, J. C. · Rojas, P.", "Solo con SCTR y EMO vigentes"],
        ["Condiciones críticas*", "Sí · No · N.A. por cada condición", "Ninguna en NO"],
        ["EPP verificado", "Arnés, línea doble con absorbedor, casco con barbiquejo", ""],
      ],
      caption: "Formulario rápido de PETAR, antes de iniciar el trabajo.",
    },
    {
      t: "steps",
      items: [
        "En **PETAR** presione **Nuevo PETAR**, elija la OT y el tipo: el ERP marca las partidas de la OT que exigen ese permiso.",
        "Seleccione al personal autorizado (los no habilitados por SCTR / EMO no se pueden marcar; **Cuadrilla de la OT** agrega a quienes ya trabajan en ella).",
        "Responda cada **condición crítica** con Sí, No o N.A. Si alguna queda en **No**, el trabajo no procede y el permiso no se emite: corrija la condición y vuelva a intentar.",
        "Presione **Emitir PETAR** (número PETAR-AA-NNNN). Queda **Por firmar**.",
        "El **supervisor SSOMA** y el **residente de obra** abren el PETAR, presionan **Firmar** y firman con el dedo o el lápiz en la pantalla (tableta o celular). Con **ambas firmas** el permiso pasa a **Autorizado**.",
        "Al terminar el trabajo presione **Cerrar (trabajo terminado)**. **Anular** exige el motivo. **Imprimir** permite guardarlo en PDF desde el navegador.",
      ],
    },
    {
      t: "table",
      headers: ["Tipo de PETAR", "Condiciones críticas propias (además de ATS, habilitación, PETS difundido, área señalizada y plan de emergencia)"],
      widths: [1.3, 3.7],
      rows: PETAR_TYPES.map((t) => [PETAR_LABEL[t], PETAR_CHECKLIST[t].slice(5).map((c) => c.label).join("; ")]),
    },
    { t: "note", tone: "warn", text: "La firma táctil solo la hace el titular del casillero: el casillero del supervisor SSOMA exige el rol SSOMA y el del residente, el rol Residente o Gerente técnico. Cada firma guarda la imagen del trazo, la fecha y hora y su huella SHA-256." },

    { t: "h2", text: "ATS y charla de 5 minutos" },
    {
      t: "steps",
      items: [
        "**Nuevo ATS**: elija la OT, la fecha, el turno y la **partida**. El ERP carga los peligros y controles de sus PETS; escriba el **paso de la tarea** en cada fila, agregue o quite pasos, marque el EPP y la cuadrilla, y **firme** como supervisor. Se numera ATS-AA-NNNN.",
        "**Charlas de 5 min**: registre una por OT, fecha y turno con el **tema** (elija de la lista o escríbalo), el expositor, la duración y los **asistentes**. Si ya existe, se actualiza. El parte diario de ese turno toma el tema y el número de asistentes automáticamente.",
      ],
    },

    { t: "h2", text: "Bloqueo del parte diario por SSOMA" },
    {
      t: "p",
      text: "El parte diario **no se envía ni se aprueba** si falta alguna de estas condiciones. El formulario del parte muestra la verificación en vivo (y deshabilita **Enviar para aprobación**) y el detalle del parte la muestra al residente antes de aprobar:",
    },
    {
      t: "table",
      headers: ["Verificación", "Se cumple cuando", "Dónde se corrige"],
      widths: [1.3, 2.5, 1.4],
      rows: [
        ["Charla de 5 minutos", "Hay una charla registrada para la OT en la fecha y el turno del parte, con tema y al menos un asistente.", "SSOMA › Charlas de 5 min"],
        ["SCTR y EMO del personal", "Ningún trabajador del parte tiene el SCTR o el EMO vencido o pendiente de documento, ni EMO «No apto».", "RR. HH. › ficha del trabajador"],
        ["PETAR firmados", "Cada partida de alto riesgo trabajada ese día (con avance, personal o equipos) tiene un PETAR Autorizado o Cerrado de su tipo con la fecha del parte.", "SSOMA › PETAR"],
      ],
    },

    { t: "h2", text: "Inspección pre-uso y cinta de color del mes" },
    {
      t: "steps",
      items: [
        "En **Inspecciones pre-uso** elija el equipo o la herramienta y la fecha: el ERP muestra la **cinta del mes**.",
        "Marque cada punto como **Conforme**, **Falla** o **N.A.** y anote las observaciones.",
        "**APTO**: coloque la cinta del color del mes. **NO APTO** (alguna falla): describa la falla; el equipo pasa a **En mantenimiento**, sale de la obra y Almacén no puede despacharlo.",
        "En **Almacén › Equipos y herramientas › ficha** el botón **Despachar a OT** solo se habilita con la inspección APTA del mes; **Retornar al almacén** lo devuelve como operativo. El estado «En obra» ya no se elige a mano en la ficha.",
        "El supervisor SSOMA puede cambiar el **código de colores por mes** al pie de la página.",
      ],
    },
    {
      t: "table",
      headers: ["Punto de inspección"],
      widths: [5],
      rows: TOOL_CHECKLIST.map((c) => [c.label]),
    },
    {
      t: "table",
      headers: ["Mes", "Color de cinta (por defecto)"],
      widths: [1.5, 3.5],
      rows: DEFAULT_COLOR_CODE.map((c, i) => [MONTH_NAMES[i]!, c.name]),
    },

    { t: "h2", text: "Entrega de EPP e inducciones" },
    {
      t: "bullets",
      items: [
        "**Entrega de EPP**: elija al trabajador, la fecha y el motivo (ingreso, reposición, deterioro, pérdida), agregue cada EPP con cantidad y talla, y que el trabajador **firme en la pantalla** («recibí conforme»).",
        "**Inducciones**: registre la inducción de seguridad (horas, quién la dictó, vencimiento). Queda en la ficha del trabajador (RR. HH. › capacitaciones) y la página avisa quiénes no tienen inducción vigente.",
      ],
    },
  ];
}

/** Difusión de PETS: va en el capítulo de la Biblioteca. */
export function disseminationSection(): ManualBlock[] {
  return [
    { t: "h2", text: "Difusión de PETS con firma de los trabajadores" },
    {
      t: "flow",
      steps: [
        "Legajo de la OT\nPETS por partida",
        "Biblioteca y PETS\nAbrir el PETS › Difusión",
        "Elegir trabajadores\nCuadrilla de la OT",
        "Firma táctil\nCada trabajador en la tableta",
        "Registro\nVersión, fecha, OT e instructor",
      ],
      caption: "Flujo de difusión de un PETS a la cuadrilla.",
    },
    {
      t: "steps",
      items: [
        "Abra el PETS en **Biblioteca y PETS** (o desde el legajo de la OT, **Registrar difusión →**). Puede descargarlo en **Word** o **Imprimir / PDF** para leerlo con la cuadrilla.",
        "En **Difusión del procedimiento** elija la obra (opcional), la fecha y los trabajadores; la lista muestra solo a quienes aún no firmaron la **versión vigente**.",
        "Cada trabajador **firma en su recuadro** con el dedo. Presione **Registrar difusión**.",
        "La tabla de difusión muestra quién firmó, cuándo, en qué obra y quién difundió. Si el PETS cambia de versión, las firmas anteriores quedan marcadas como «versión anterior: volver a difundir». La tarjeta de cada PETS en la biblioteca muestra cuántas firmas tiene su versión vigente, y el legajo de la OT cuántos de la cuadrilla ya firmaron.",
      ],
    },
  ];
}

/** Importación del inventario inicial desde Excel: va en el capítulo de Logística / Almacén. */
export function inventoryImportSection(): ManualBlock[] {
  return [
    { t: "h2", text: "Importar el inventario desde Excel" },
    {
      t: "screen",
      title: "Almacén › Importar inventario",
      nav: "Almacén",
      visible: LOGISTICA_MENUS,
      user: LOGISTICA_USER,
      buttons: ["Analizar archivo", "Confirmar importación"],
      fields: [
        ["Almacén de destino*", "ALM-CEN · Almacén Central", ""],
        ["Archivo Excel*", "INVENTARIO GENERAL OUTSOURCING.xlsx", "Hasta 30 MB"],
      ],
      lines: [
        "Columnas: UBICACIÓN · DESCRIPCIÓN · MARCA · MODELO · # SERIE · UND · STOCK FÍSICO · OBSERVACIONES",
        "Vista previa: 200 filas → 199 ítems · 136 materiales · 60 equipos · 3 omitidos · 0 errores",
      ],
      caption: "Carga masiva del inventario con vista previa y validación antes de guardar.",
    },
    {
      t: "steps",
      items: [
        "En **Almacén** presione **Importar Excel**, elija el almacén de destino y el archivo con el formato «INVENTARIO GENERAL OUTSOURCING» (cada hoja visible se lee; el encabezado se ubica solo).",
        "Presione **Analizar archivo**: el ERP valida cada fila y muestra la **vista previa** con la categoría sugerida (Material, Equipo u Omitir), si el ítem ya existe o se creará, el saldo a cargar y las advertencias (sin costo, stock vacío, unidades convertidas, filas duplicadas que se suman).",
        "Revise y cambie la categoría donde haga falta (por ejemplo, consumibles con un código en la columna # SERIE).",
        "Presione **Confirmar importación**: en una sola transacción se crean los materiales y equipos que faltan, el **saldo inicial** por almacén y su movimiento de kardex **SALDO_INICIAL**, con el número INV-AA-NNNN. Si algo cambió desde la vista previa, la importación se cancela y pide volver a analizar.",
      ],
    },
    { t: "note", text: "Para importar se requiere Almacén › Crear; si el archivo corrige saldos que ya existían (ajustes), también Almacén › Modificar. Los equipos importados quedan con su ubicación y observaciones en la ficha y requieren su inspección pre-uso antes de despacharse." },
  ];
}
