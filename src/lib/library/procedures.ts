/**
 * Biblioteca técnica de SAT INDUSTRIALES S.A.C.: PETS (procedimientos escritos de
 * trabajo seguro), instructivos y protocolos de prueba estándar por especialidad.
 *
 * Son la base de la empresa: cada obra los adapta a su ATS / PETAR y a la
 * especificación del cliente. Los valores numéricos son referencias de buena
 * práctica y normas citadas; ante diferencia manda la especificación del
 * proyecto o la hoja técnica del fabricante.
 */

import type { PetarType } from "@/lib/ssoma/catalog";

export type Specialty = "Electricidad" | "Instrumentación" | "Mecánica" | "Seguridad";
export type ProcedureType = "PETS" | "INSTRUCTIVO" | "PROTOCOLO";

export interface Procedure {
  code: string;
  title: string;
  specialty: Specialty;
  docType: ProcedureType;
  version: string;
  /** Una línea para el listado */
  summary: string;
  objective: string;
  scope: string;
  references: string[];
  responsibilities: [role: string, duty: string][];
  ppe: string[];
  tools: string[];
  hazards: [hazard: string, control: string][];
  steps: { title: string; items: string[] }[];
  acceptance: [check: string, criterion: string][];
  records: string[];
  /** Trabajo de alto riesgo: PETAR que exige cada partida que aplica este PETS */
  petar?: PetarType[];
}

const PPE_BASE = ["Casco de seguridad con barbiquejo", "Lentes de seguridad", "Zapatos de seguridad dieléctricos", "Guantes de cuero / anticorte según la tarea", "Ropa de trabajo con cintas reflectivas", "Protección auditiva en zonas > 85 dB"];

const RESP_BASE: [string, string][] = [
  ["Residente de obra", "Aprueba el procedimiento, asigna los recursos y verifica que se cumpla; aprueba el parte diario."],
  ["Supervisor de campo", "Difunde el PETS en la charla de 5 minutos, llena el ATS con la cuadrilla, controla la ejecución y registra el parte diario con fotos."],
  ["Supervisor SSOMA", "Verifica permisos (PETAR), EPP, habilitaciones (SCTR / EMO) y condiciones del área; puede detener el trabajo."],
  ["Cuadrilla (operarios, oficiales, ayudantes)", "Cumple el procedimiento, usa el EPP, reporta condiciones subestándar y ejerce el derecho a negarse a un trabajo inseguro."],
];

export const PROCEDURES: Procedure[] = [
  {
    code: "PETS-ELE-001",
    title: "Tendido de cable de fuerza y control en bandeja portacables",
    specialty: "Electricidad",
    docType: "PETS",
    version: "2",
    summary: "Jalado y ordenamiento de cables en bandeja: rodillos, tensión máxima, radio de curvatura, amarre e identificación.",
    objective: "Tender cables de baja tensión (fuerza, control e instrumentación) en bandejas sin dañar el aislamiento y de forma segura para el personal.",
    scope: "Cables de cobre hasta 1 kV en bandejas tipo escalera, canal o malla, interiores y exteriores, con o sin trabajos en altura.",
    references: [
      "Código Nacional de Electricidad – Utilización (CNE-U 2006): métodos de alambrado y bandejas",
      "RM 111-2013-MEM/DM – Reglamento de Seguridad y Salud en el Trabajo con Electricidad (RESESATE)",
      "Norma G.050 Seguridad durante la construcción (RNE)",
      "ICEA / fabricante del cable: tensión máxima de jalado y radio mínimo de curvatura",
    ],
    responsibilities: RESP_BASE,
    ppe: [...PPE_BASE, "Arnés de cuerpo entero y línea de vida si la bandeja está a más de 1,80 m"],
    tools: ["Portabobinas con eje y gatas", "Rodillos de tendido rectos y de esquina", "Winche o tecle con dinamómetro (tendidos largos)", "Media de jalado (calcetín) y destorcedor", "Cinta métrica, marcadores y precintos UV", "Escaleras / andamio certificado"],
    hazards: [
      ["Atrapamiento de manos entre cable y rodillo", "Mantener las manos lejos de los rodillos; comunicación por radio; un solo responsable da la orden de jalar o parar."],
      ["Caída a distinto nivel", "PETAR de altura, andamio con tarjeta verde, arnés anclado a punto ≥ 22,2 kN (5000 lb)."],
      ["Sobreesfuerzo al manipular bobinas", "Usar portabobinas y montacargas; no rodar bobinas a mano en pendiente; levantar cargas ≤ 25 kg por persona."],
      ["Daño al aislamiento (falla posterior)", "Rodillos cada 3 a 4 m y en cada cambio de dirección; no exceder la tensión ni el radio de curvatura."],
      ["Contacto con circuitos energizados cercanos", "Identificar bandejas con cables en servicio; LOTO si se trabaja sobre ellos (PETS-SEG-001)."],
    ],
    steps: [
      {
        title: "Preparación",
        items: [
          "Revisar el plano de recorridos y la lista de cables (circuito, calibre, longitud, origen y destino).",
          "Verificar que la bandeja esté completa, aterrada y sin rebabas; colocar protectores en bordes cortantes.",
          "Calcular la tensión de jalado: referencia 0,008 lb/cmil (≈ 7 kgf/mm² de cobre) o el valor del fabricante, sin pasar el límite de la media de jalado.",
          "Instalar el portabobinas para que el cable salga por la parte superior de la bobina y en el sentido del tendido.",
          "Colocar rodillos rectos cada 3–4 m y rodillos de esquina en cada curva; delimitar el área.",
        ],
      },
      {
        title: "Tendido",
        items: [
          "Medir y marcar la longitud con 5 % de reserva para conexionado.",
          "Jalar a velocidad constante, con un vigía en cada curva y comunicación por radio.",
          "No superar el radio mínimo de curvatura: referencia 8 × diámetro exterior (12 × en cables apantallados o armados), o lo que indique el fabricante.",
          "Si el tendido es manual, distribuir al personal cada 6–8 m; nunca jalar desde la bobina.",
          "Sellar las puntas con capuchón termocontraíble si el cable queda a la intemperie.",
        ],
      },
      {
        title: "Ordenamiento e identificación",
        items: [
          "Peinar los cables en una sola capa (fuerza) o según el diseño; separar fuerza de control e instrumentación con divisor o bandeja independiente.",
          "Amarrar con precintos UV cada 1,5 m en tramos horizontales y cada 0,5 m en verticales.",
          "Identificar cada cable en ambos extremos y en cada cambio de dirección con el código del plano.",
          "Respetar el porcentaje de llenado de la bandeja del diseño.",
        ],
      },
      {
        title: "Cierre",
        items: ["Megar cada cable tendido antes de conectarlo (PRT-ELE-003).", "Retirar rodillos y desechos; dejar el área ordenada.", "Registrar los metros tendidos por partida en el parte diario, con fotos del recorrido."],
      },
    ],
    acceptance: [
      ["Aislamiento", "Sin cortes, aplastamientos ni dobleces visibles en todo el recorrido."],
      ["Resistencia de aislamiento", "Según PRT-ELE-003 (cables de 600 V: ≥ 100 MΩ a 1000 VDC)."],
      ["Ordenamiento", "Cables peinados, sin cruces, amarrados a la distancia indicada y separados por tipo."],
      ["Identificación", "Rótulo legible en ambos extremos y en cambios de dirección, igual al plano."],
    ],
    records: ["ATS del día y PETAR de altura", "Parte diario con metrado y fotos", "Protocolo de megado de cables", "Lista de cables con longitudes reales (as-built)"],
  },
  {
    code: "PETS-ELE-002",
    title: "Montaje e instalación de tableros eléctricos",
    specialty: "Electricidad",
    docType: "PETS",
    version: "2",
    summary: "Recepción, traslado, anclaje, nivelación, puesta a tierra, ingreso de cables y conexionado de tableros de BT.",
    objective: "Instalar tableros de distribución, control y CCM en su posición final, anclados, aterrados y listos para pruebas.",
    scope: "Tableros autosoportados y murales de baja tensión hasta 1 kV en salas eléctricas y campo.",
    references: ["CNE-Utilización 2006", "IEC 61439 – Conjuntos de aparamenta de baja tensión", "RM 111-2013-MEM/DM (RESESATE)", "Manual del fabricante del tablero"],
    responsibilities: RESP_BASE,
    ppe: [...PPE_BASE, "Guantes dieléctricos clase 00 para verificaciones de ausencia de tensión"],
    tools: ["Montacargas o patín hidráulico", "Tecle y eslingas certificadas (si se iza por cáncamos)", "Nivel de burbuja", "Taladro percutor y pernos de anclaje", "Torquímetro", "Prensa terminales y matrices", "Multímetro y detector de tensión"],
    hazards: [
      ["Volcadura del tablero durante el traslado", "Trasladar en posición vertical, sujeto, con vigía; centro de gravedad bajo; no subir pendientes > 5 %."],
      ["Golpes y atrapamiento al posicionar", "Mantener manos fuera de puntos de pellizco; usar barretas y cuñas, no las manos."],
      ["Contacto eléctrico al conectar alimentadores", "LOTO del alimentador aguas arriba (PETS-SEG-001) y verificación de ausencia de tensión."],
      ["Polvo de concreto al perforar", "Respirador N95, humedecer la zona, aspirar."],
    ],
    steps: [
      {
        title: "Recepción",
        items: [
          "Verificar placa, código y documentos del fabricante (planos, protocolo FAT, manual).",
          "Inspeccionar golpes, humedad, piezas sueltas y faltantes; registrar con fotos.",
          "Almacenar bajo techo, sobre parihuelas y cubierto si no se instala de inmediato.",
        ],
      },
      {
        title: "Traslado y posicionamiento",
        items: [
          "Retirar el embalaje solo en el lugar de montaje.",
          "Trasladar con montacargas o patín, o izar por sus cáncamos con eslingas en ángulo ≥ 60° (PETS-MEC-001).",
          "Ubicar sobre la base o canal U según el plano, respetando los espacios de trabajo frente al tablero.",
        ],
      },
      {
        title: "Anclaje, nivelación y puesta a tierra",
        items: [
          "Nivelar con lainas hasta ±1 mm/m; anclar con pernos del diámetro indicado.",
          "Unir las secciones (si es multipanel) y empalmar las barras con el torque del fabricante.",
          "Conectar la barra PE a la malla de tierra con conductor del calibre del diseño y terminal de compresión.",
        ],
      },
      {
        title: "Ingreso de cables y conexionado",
        items: [
          "Ingresar los cables por prensaestopas o placa de fondo; sellar las aberturas (fauna y polvo).",
          "Peinar y amarrar los cables dentro del tablero; respetar radios de curvatura.",
          "Pelar sin dañar el conductor; prensar terminales con la matriz correcta (PETS-ELE-006).",
          "Ajustar con torquímetro al valor del fabricante y marcar con pintura de torque.",
          "Identificar conductores con marcadores según el diagrama unifilar y de control.",
        ],
      },
      {
        title: "Cierre",
        items: ["Limpiar el interior (aspirar virutas y polvo); colocar tapas y señalética de riesgo eléctrico.", "Ejecutar el protocolo de pruebas PRT-ELE-005.", "Registrar en el parte diario el avance (und) con fotos antes y después."],
      },
    ],
    acceptance: [
      ["Nivelación y anclaje", "Desviación ≤ 1 mm/m; todos los pernos colocados y ajustados."],
      ["Puesta a tierra", "Barra PE conectada a la malla; continuidad verificada."],
      ["Conexionado", "Torque aplicado y marcado en el 100 % de las conexiones de fuerza."],
      ["Limpieza y sellado", "Sin restos de cable, virutas ni aberturas sin sellar."],
    ],
    records: ["Acta de recepción con fotos", "Checklist de montaje", "Protocolo PRT-ELE-005", "Parte diario"],
  },
  {
    code: "PRT-ELE-003",
    title: "Megado: prueba de resistencia de aislamiento de cables y motores",
    specialty: "Electricidad",
    docType: "PROTOCOLO",
    version: "3",
    summary: "Tensión de prueba, tiempo, criterios de aceptación (NETA / IEEE 43), índice de polarización y registro.",
    objective: "Verificar el estado del aislamiento de cables, tableros y motores antes de energizarlos.",
    scope: "Cables y equipos de baja tensión (≤ 1 kV) y motores; para media tensión aplicar la especificación del proyecto.",
    references: ["ANSI/NETA ATS – Especificaciones de pruebas de aceptación (tabla 100.1)", "IEEE Std 43 – Resistencia de aislamiento de máquinas rotativas", "RM 111-2013-MEM/DM (RESESATE)", "Manual del megómetro"],
    responsibilities: [
      ["Técnico de pruebas", "Ejecuta la prueba, registra lecturas, temperatura y humedad, y firma el protocolo."],
      ["Supervisor de campo", "Verifica el aislamiento del área y la desconexión del equipo bajo prueba."],
      ["Residente / cliente", "Revisa y aprueba el protocolo."],
    ],
    ppe: [...PPE_BASE, "Guantes dieléctricos clase 00 con protector de cuero"],
    tools: ["Megómetro calibrado (500 / 1000 / 2500 / 5000 VDC) con certificado vigente", "Detector de tensión", "Termohigrómetro", "Cables de prueba y pinzas", "Barra o pértiga de descarga a tierra", "Cinta de señalización"],
    hazards: [
      ["Choque eléctrico por la tensión de prueba", "Delimitar el área; nadie toca el cable durante la prueba; aviso verbal antes de aplicar tensión."],
      ["Energía almacenada después de la prueba", "Descargar a tierra al menos 4 veces el tiempo de prueba (1 min de prueba → 4 min de descarga)."],
      ["Retorno de tensión desde otra fuente", "LOTO y verificación de ausencia de tensión en ambos extremos."],
      ["Daño a equipos electrónicos conectados", "Desconectar variadores, PLC, instrumentos y supresores antes de megar."],
    ],
    steps: [
      {
        title: "Preparación",
        items: [
          "Aplicar LOTO y verificar ausencia de tensión (PETS-SEG-001).",
          "Desconectar el cable en ambos extremos (o el motor de su arrancador) y separar las puntas.",
          "Registrar temperatura ambiente y humedad relativa; no megar con condensación visible.",
          "Elegir la tensión de prueba: cables de hasta 250 V → 500 VDC; de 251 a 600 V (incluye 0,6/1 kV) → 1000 VDC; motores < 1000 V → 500 VDC (IEEE 43).",
        ],
      },
      {
        title: "Ejecución",
        items: [
          "Medir cada fase contra tierra con las demás fases a tierra, y entre fases.",
          "Aplicar la tensión durante 1 minuto y anotar la lectura (R1min).",
          "Motores: medir también a 10 minutos y calcular el índice de polarización IP = R10min / R1min.",
          "Descargar el conductor a tierra al terminar cada medición.",
        ],
      },
      {
        title: "Evaluación",
        items: [
          "Corregir la lectura del motor a 40 °C según IEEE 43 si la temperatura del devanado difiere.",
          "Comparar con los criterios de aceptación; las fases deben dar lecturas del mismo orden.",
          "Un resultado bajo: limpiar y secar terminaciones y repetir; si persiste, no energizar e informar al residente.",
        ],
      },
    ],
    acceptance: [
      ["Cable de 300 V (500 VDC)", "≥ 25 MΩ (NETA tabla 100.1)"],
      ["Cable de 600 V / 0,6–1 kV (1000 VDC)", "≥ 100 MΩ (NETA tabla 100.1)"],
      ["Motor de devanado aleatorio < 1 kV", "R1min corregida a 40 °C ≥ 5 MΩ (IEEE 43)"],
      ["Índice de polarización de motores (clase B o superior)", "IP ≥ 2,0 (IEEE 43)"],
      ["Desbalance entre fases", "Lecturas del mismo orden de magnitud; investigar diferencias > 50 %"],
    ],
    records: ["Protocolo de megado firmado (equipo, tag, tensión de prueba, lecturas por fase, temperatura y humedad)", "Certificado de calibración del megómetro", "Fotos de la pantalla del equipo"],
  },
  {
    code: "PETS-ELE-004",
    title: "Instalación de tubería conduit EMT / IMC / rígida y cajas de paso",
    specialty: "Electricidad",
    docType: "PETS",
    version: "1",
    summary: "Trazado, corte y escariado, curvado, soportería, cajas y sellos de tubería conduit metálica.",
    objective: "Instalar canalizaciones conduit alineadas, soportadas y continuas eléctricamente, listas para el cableado.",
    scope: "Tubería EMT, IMC y rígida (RMC) adosada a estructuras, muros y techos, interior y exterior.",
    references: ["CNE-Utilización 2006", "NFPA 70 (NEC) artículos 342, 344 y 358 como referencia de soportería", "Norma G.050"],
    responsibilities: RESP_BASE,
    ppe: [...PPE_BASE, "Careta facial al cortar con sierra o amoladora", "Arnés de cuerpo entero sobre 1,80 m"],
    tools: ["Dobladora manual / hidráulica de conduit", "Sierra de arco o cortadora de tubo", "Escariador", "Tarraja (IMC / rígido)", "Taladro y anclajes", "Nivel y cordel", "Guía pasacables"],
    hazards: [
      ["Cortes con bordes del tubo", "Escariar todo corte; guantes anticorte."],
      ["Proyección de partículas", "Lentes y careta; biombo si hay terceros cerca."],
      ["Caída a distinto nivel", "Andamio certificado o plataforma; arnés anclado."],
      ["Perforación de instalaciones ocultas", "Detector de metales / planos de interferencias antes de perforar."],
    ],
    steps: [
      { title: "Trazado", items: ["Replantear el recorrido según el plano con cordel y nivel.", "Marcar ubicación de cajas, soportes y pases de muro."] },
      {
        title: "Corte, roscado y curvado",
        items: [
          "Cortar a escuadra y escariar el interior para eliminar rebabas.",
          "Roscar IMC / rígido con tarraja y aceite de corte; proteger la rosca con compuesto conductor.",
          "Curvar con dobladora del diámetro correcto; no más de 360° de curvas acumuladas entre dos cajas de paso.",
        ],
      },
      {
        title: "Montaje",
        items: [
          "Soportar con abrazaderas a no más de 0,90 m de cada caja y cada 3 m como máximo en tramos rectos.",
          "Unir con coplas y conectores del tipo correcto (compresión en exteriores húmedos).",
          "Mantener la continuidad eléctrica (puesta a tierra) en toda la canalización.",
          "Colocar cajas de paso en tramos largos o con muchas curvas; dejar guía de alambre.",
          "Sellar las entradas a tableros y los pases cortafuego según el diseño.",
        ],
      },
    ],
    acceptance: [
      ["Alineamiento", "Tramos rectos, a plomo y nivel; paralelos a la estructura."],
      ["Soportería", "Distancias de soportes dentro de lo indicado; sin tramos colgantes."],
      ["Llenado", "Previsto ≤ 40 % de la sección para más de 2 conductores."],
      ["Continuidad", "Canalización continua y aterrada."],
    ],
    records: ["Parte diario con metros instalados por diámetro", "Fotos del recorrido", "Checklist de canalizaciones"],
  },
  {
    code: "PRT-ELE-005",
    title: "Protocolo de pruebas de tableros eléctricos (inspección, torque, aislamiento y funcionamiento)",
    specialty: "Electricidad",
    docType: "PROTOCOLO",
    version: "2",
    summary: "Inspección visual, torque, continuidad de tierra, megado de barras, pruebas de control y secuencia de fases.",
    objective: "Verificar que el tablero instalado esté conforme y seguro antes de su energización.",
    scope: "Tableros de distribución, control y CCM de baja tensión.",
    references: ["IEC 61439", "ANSI/NETA ATS (secciones de aparamenta e interruptores)", "CNE-Utilización 2006", "Planos del fabricante y del proyecto"],
    responsibilities: [
      ["Técnico de pruebas", "Ejecuta las pruebas y llena el protocolo."],
      ["Supervisor de campo", "Coordina el aislamiento del área y los permisos."],
      ["Residente / cliente", "Presencia y aprueba el protocolo antes de energizar."],
    ],
    ppe: [...PPE_BASE, "Ropa ignífuga y careta con categoría de arco según el estudio, para energización"],
    tools: ["Megómetro 1000 VDC", "Micro-ohmímetro o multímetro de baja resistencia", "Torquímetro", "Secuencímetro", "Multímetro y pinza amperimétrica", "Linterna y espejo de inspección"],
    hazards: [
      ["Arco eléctrico al energizar", "Maniobrar con la puerta cerrada, ropa ignífuga y distancia de aproximación; solo personal autorizado."],
      ["Retorno de tensión", "LOTO de todas las fuentes durante las pruebas en frío."],
      ["Tensión de prueba", "Delimitar y descargar después del megado."],
    ],
    steps: [
      { title: "Inspección visual (en frío)", items: ["Placa, datos y diagrama correctos.", "Sin daños, humedad ni cuerpos extraños.", "Distancias entre barras y señalización.", "Rótulos de circuitos conformes al unifilar."] },
      { title: "Torque", items: ["Verificar el 100 % de las conexiones de fuerza con torquímetro al valor del fabricante.", "Marcar con pintura de torque."] },
      { title: "Continuidad y aislamiento", items: ["Continuidad entre la barra PE, la estructura y las puertas.", "Megado de barras fase-fase y fase-tierra a 1000 VDC con interruptores abiertos y electrónica desconectada."] },
      { title: "Pruebas funcionales", items: ["Energizar el control (si hay fuente separada) y probar mandos, enclavamientos, señalización y paradas de emergencia.", "Energizar la fuerza con autorización del residente; verificar tensión y secuencia de fases en barras.", "Probar el disparo de interruptores con su botón de prueba o inyección, si lo especifica el proyecto."] },
    ],
    acceptance: [
      ["Torque", "100 % de conexiones verificadas y marcadas"],
      ["Continuidad PE", "Lectura baja y homogénea (referencia ≤ 0,1 Ω) o la de la especificación"],
      ["Aislamiento de barras (1000 VDC)", "≥ 100 MΩ"],
      ["Secuencia de fases", "R-S-T (horaria) según el diseño"],
      ["Funcional", "Mandos, enclavamientos y señalización operan según el esquema"],
    ],
    records: ["Protocolo de pruebas firmado por SAT y el cliente", "Hoja de torque", "Fotos de lecturas", "Acta de energización"],
  },
  {
    code: "PETS-ELE-006",
    title: "Terminación y conexionado de cables de baja tensión",
    specialty: "Electricidad",
    docType: "INSTRUCTIVO",
    version: "1",
    summary: "Pelado, terminales de compresión, termocontraíbles, identificación y prueba de tracción.",
    objective: "Ejecutar terminaciones confiables de baja resistencia de contacto y correctamente identificadas.",
    scope: "Conductores de cobre de 1,5 mm² a 300 mm² en tableros, motores, cajas y equipos.",
    references: ["CNE-Utilización 2006", "Hoja técnica del fabricante del terminal y de la matriz", "RM 111-2013-MEM/DM"],
    responsibilities: RESP_BASE,
    ppe: PPE_BASE,
    tools: ["Pelacables", "Prensa terminal mecánica o hidráulica con matrices", "Pistola de calor", "Marcadores de cable", "Torquímetro y desarmadores aislados"],
    hazards: [
      ["Cortes con cuchilla", "Usar pelacables; cortar hacia afuera del cuerpo; guantes anticorte."],
      ["Quemaduras con pistola de calor", "Apoyarla en soporte; no apuntar a personas ni materiales combustibles."],
      ["Contacto eléctrico", "Trabajar solo en circuitos con LOTO y ausencia de tensión verificada."],
    ],
    steps: [
      { title: "Preparación", items: ["Confirmar el circuito, el calibre y el terminal del plano.", "Cortar el cable a la longitud final dejando una reserva ordenada."] },
      { title: "Terminación", items: ["Pelar la longitud del cañón del terminal sin marcar los hilos.", "Colocar el termocontraíble antes de prensar.", "Prensar con la matriz correspondiente al calibre, con el número de compresiones del fabricante.", "Contraer el termocontraíble cubriendo cañón y aislamiento."] },
      { title: "Conexión e identificación", items: ["Colocar marcadores en ambos extremos.", "Conectar y ajustar al torque del fabricante; marcar.", "Prueba de tracción manual de cada terminal."] },
    ],
    acceptance: [
      ["Compresión", "Marca de la matriz visible y completa; terminal sin giro al jalar"],
      ["Aislamiento", "Sin hilos expuestos fuera del terminal"],
      ["Identificación", "Marcadores legibles en ambos extremos según el plano"],
    ],
    records: ["Parte diario (und de terminaciones)", "Fotos de muestras de terminaciones", "Hoja de torque"],
  },
  {
    code: "PETS-SEG-001",
    title: "Bloqueo y etiquetado de energías (LOTO)",
    specialty: "Seguridad",
    docType: "PETS",
    version: "3",
    summary: "Aislamiento de energías: identificar, apagar, aislar, bloquear y etiquetar, liberar energía residual y verificar.",
    objective: "Evitar la energización o el arranque inesperado de equipos durante trabajos de instalación, mantenimiento o pruebas.",
    scope: "Toda intervención en equipos o circuitos con energía eléctrica, mecánica, hidráulica, neumática o térmica.",
    references: ["Ley 29783 y DS 005-2012-TR (SST)", "RM 111-2013-MEM/DM (RESESATE)", "NFPA 70E – Seguridad eléctrica en lugares de trabajo", "Procedimiento LOTO del cliente (prevalece en sus instalaciones)"],
    responsibilities: [
      ["Supervisor de campo", "Identifica las fuentes de energía y coordina con el dueño del equipo."],
      ["Cada trabajador", "Coloca SU candado y SU tarjeta personal; nadie retira el candado de otro."],
      ["Operador / dueño del equipo (cliente)", "Autoriza la desenergización y la reposición."],
    ],
    ppe: [...PPE_BASE, "Guantes dieléctricos y careta para la verificación de ausencia de tensión"],
    tools: ["Candados personales con llave única", "Tarjetas de peligro con nombre y fecha", "Pinzas multibloqueo (hasp) y caja de bloqueo grupal", "Dispositivos de bloqueo para interruptores", "Detector de tensión probado", "Equipos de puesta a tierra temporal (media tensión)"],
    hazards: [
      ["Energización inesperada", "Candado personal por trabajador; verificación de ausencia de tensión antes de tocar."],
      ["Energía residual (condensadores, resortes, presión)", "Descargar, purgar o bloquear mecánicamente antes de intervenir."],
      ["Retroalimentación desde otra fuente", "Identificar todas las fuentes en el diagrama: generadores, UPS, bancos de condensadores."],
    ],
    steps: [
      { title: "1. Preparar", items: ["Identificar todas las fuentes de energía con el diagrama unifilar y el dueño del equipo.", "Comunicar a los afectados el inicio del bloqueo."] },
      { title: "2. Apagar", items: ["Detener el equipo con su mando normal."] },
      { title: "3. Aislar", items: ["Abrir los seccionadores o interruptores de cada fuente; extraer interruptores de tipo extraíble."] },
      { title: "4. Bloquear y etiquetar", items: ["Cada trabajador coloca su candado y su tarjeta (con pinza multibloqueo si son varios).", "En trabajos grupales, usar caja de bloqueo con las llaves de los puntos de aislamiento."] },
      { title: "5. Liberar energía residual", items: ["Descargar condensadores, liberar resortes, purgar presión, bloquear partes que puedan caer o girar."] },
      { title: "6. Verificar", items: ["Probar el detector en una fuente conocida, medir ausencia de tensión fase-fase y fase-tierra, y volver a probar el detector.", "Intentar el arranque desde el mando local (con el selector luego en 0).", "En media tensión: instalar puesta a tierra temporal en ambos lados de la zona de trabajo."] },
      { title: "7. Retiro", items: ["Retirar herramientas y personal; reinstalar guardas.", "Cada trabajador retira solo su candado; avisar antes de energizar."] },
    ],
    acceptance: [
      ["Ausencia de tensión", "Verificada con detector probado antes y después"],
      ["Candados", "Un candado personal por trabajador en cada punto de aislamiento"],
      ["Registro", "Lista de bloqueo con puntos aislados, nombres y horas"],
    ],
    records: ["Permiso de trabajo / PETAR eléctrico", "Registro de bloqueo (lista de candados)", "ATS del día"],
    petar: ["ELECTRICO_LOTO"],
  },
  {
    code: "PETS-SEG-002",
    title: "Trabajos en altura (sobre 1,80 m)",
    specialty: "Seguridad",
    docType: "PETS",
    version: "2",
    summary: "PETAR, sistema de detención de caídas, andamios certificados, escaleras y plan de rescate.",
    objective: "Prevenir caídas de personas y objetos en tareas a más de 1,80 m sobre el nivel inferior.",
    scope: "Montaje de bandejas, luminarias, tuberías y equipos en altura, sobre andamios, escaleras, plataformas o estructuras.",
    references: ["Norma G.050 Seguridad durante la construcción", "Ley 29783 y DS 005-2012-TR", "ANSI/ASSP Z359 – Protección contra caídas (referencia)"],
    responsibilities: RESP_BASE,
    ppe: [...PPE_BASE, "Arnés de cuerpo entero con línea de anclaje doble con absorbedor de impacto", "Barbiquejo obligatorio"],
    tools: ["Andamio certificado con tarjeta de inspección", "Escaleras de fibra de vidrio (trabajos eléctricos)", "Línea de vida horizontal o vertical", "Puntos de anclaje ≥ 22,2 kN (5000 lb) por persona", "Portaherramientas y bolsas con amarre"],
    hazards: [
      ["Caída de personas", "Anclaje 100 % del tiempo; andamio con barandas, rodapiés y plataforma completa."],
      ["Caída de objetos", "Amarre de herramientas, delimitación del área inferior, rodapiés."],
      ["Trauma por suspensión tras una caída", "Plan de rescate con equipo disponible; rescate en menos de 15 minutos."],
      ["Contacto con líneas energizadas", "Distancias de seguridad; escaleras dieléctricas; LOTO."],
    ],
    steps: [
      { title: "Antes de subir", items: ["PETAR de trabajo en altura firmado y ATS de la cuadrilla.", "Verificar el EMO vigente con aptitud para altura.", "Inspeccionar el arnés y las líneas (costuras, ganchos, absorbedor) y el andamio (tarjeta verde)."] },
      { title: "Durante el trabajo", items: ["Mantener tres puntos de apoyo al subir escaleras; herramientas en bolsa.", "Anclarse antes de exponerse al borde y mantenerse anclado (doble línea al desplazarse).", "No sobrecargar plataformas; no trabajar con viento fuerte o lluvia intensa."] },
      { title: "Al terminar", items: ["Bajar herramientas con soga; desmontar en orden inverso.", "Guardar el arnés limpio y seco."] },
    ],
    acceptance: [
      ["Permiso", "PETAR vigente y firmado en el frente"],
      ["Andamio", "Tarjeta verde del día"],
      ["Anclaje", "Puntos de anclaje identificados y adecuados"],
    ],
    records: ["PETAR de altura", "Checklist de arnés y andamio", "ATS"],
    petar: ["ALTURA"],
  },
  {
    code: "PETS-MEC-001",
    title: "Izaje de cargas con grúa y montaje de equipos",
    specialty: "Mecánica",
    docType: "PETS",
    version: "2",
    summary: "Plan de izaje, rigger, inspección de accesorios, distancias a líneas eléctricas, maniobra y montaje.",
    objective: "Izar y posicionar equipos (tableros, transformadores, motores, estructuras) sin daños a personas ni a la carga.",
    scope: "Izajes con camión grúa, grúa móvil o tecle, en obra y en planta del cliente.",
    references: ["ASME B30.5 – Grúas móviles", "ASME B30.9 – Eslingas", "Norma G.050", "Tabla de carga del fabricante de la grúa"],
    responsibilities: [
      ["Supervisor de izaje", "Elabora el plan de izaje, verifica capacidades y dirige la maniobra."],
      ["Operador de grúa (certificado)", "Opera según la tabla de carga y solo obedece las señales del rigger."],
      ["Rigger (certificado)", "Selecciona e inspecciona accesorios, estroba la carga y da las señales."],
      ["Vigías", "Controlan el área de exclusión y los vientos."],
    ],
    ppe: [...PPE_BASE, "Guantes de cuero para manipular cables y eslingas"],
    tools: ["Grúa con certificado de operatividad vigente", "Eslingas sintéticas o de cable, grilletes y cáncamos con código de color del mes", "Vientos (sogas guía)", "Conos y cinta de delimitación", "Radios"],
    hazards: [
      ["Volcadura de la grúa", "Terreno compactado, estabilizadores extendidos sobre tacos; carga dentro de la tabla de carga."],
      ["Caída de la carga", "Accesorios inspeccionados; ángulo de eslingas ≥ 60° con la horizontal; nadie debajo de la carga."],
      ["Contacto con líneas eléctricas", "Distancia mínima 3,05 m para líneas de hasta 50 kV (mayor a más tensión); vigía dedicado."],
      ["Golpes por balanceo", "Uso de vientos; movimientos lentos; no guiar la carga con las manos."],
    ],
    steps: [
      { title: "Planificación", items: ["Plan de izaje con peso de la carga + accesorios, radio, altura y capacidad de la grúa.", "Izaje crítico (≥ 75 % de la capacidad, cerca de líneas o con dos grúas): plan firmado por el residente y el cliente.", "Verificar certificados de la grúa, el operador y el rigger."] },
      { title: "Preparación", items: ["Delimitar el área de exclusión (radio de giro + 1 m).", "Inspeccionar eslingas, grilletes y ganchos (pestillo de seguridad).", "Charla de 5 minutos con todo el equipo; acordar las señales."] },
      { title: "Maniobra", items: ["Izar 20–30 cm y detener para verificar estabilidad y frenos (prueba de carga).", "Mover lentamente con vientos; un solo rigger da las señales.", "Suspender si el viento supera el límite del fabricante (referencia 32 km/h) o si se pierde visibilidad."] },
      { title: "Montaje", items: ["Posicionar sobre la base y anclar antes de liberar la carga.", "Retirar accesorios solo con la carga estable y asegurada."] },
    ],
    acceptance: [
      ["Capacidad", "Carga total ≤ capacidad de la tabla al radio de trabajo"],
      ["Accesorios", "Inspeccionados y con código de color vigente"],
      ["Área", "Delimitada y sin personal bajo la carga"],
    ],
    records: ["Plan de izaje", "Checklist de grúa y accesorios", "PETAR / ATS", "Parte diario con fotos"],
  },
  {
    code: "PETS-MEC-002",
    title: "Montaje mecánico de estructuras, soportes y placas de anclaje",
    specialty: "Mecánica",
    docType: "PETS",
    version: "1",
    summary: "Replanteo, perforación, anclaje químico o mecánico, nivelación, torque de pernos y grouting de placas y soportes.",
    objective: "Montar estructuras metálicas livianas, soportes y placas de anclaje en su posición, nivel y torque de diseño, sin lesiones al personal.",
    scope: "Placas de anclaje, bases de equipos, soportes de bandejas y tuberías, pórticos y estructuras livianas (< 1 t por pieza) en obra o planta del cliente.",
    references: ["Norma E.090 Estructuras metálicas (RNE)", "Norma G.050 Seguridad durante la construcción", "AISC 303 – Código de práctica para acero estructural (referencia)", "Hoja técnica del fabricante del anclaje químico / mecánico"],
    responsibilities: RESP_BASE,
    ppe: [...PPE_BASE, "Careta facial y respirador para perforar concreto (sílice)", "Guantes anticorte para manipular planchas"],
    tools: ["Rotomartillo con broca del diámetro del anclaje", "Sopladora / bomba de aire y escobillas para limpiar perforaciones", "Torquímetro calibrado", "Nivel, wincha y cordel", "Tecle o polipasto para piezas > 25 kg", "Barretas y cuñas de nivelación"],
    hazards: [
      ["Atrapamiento y golpes al manipular piezas", "Manipulación entre dos personas o con tecle sobre 25 kg; guantes anticorte; no poner manos bajo la carga."],
      ["Proyección de partículas y polvo de sílice al perforar", "Careta facial, respirador con filtro P100 y aspiración o humectación."],
      ["Sobreesfuerzo", "Ayudas mecánicas; peso máximo manual 25 kg por persona."],
      ["Caída de objetos durante el montaje en altura", "Herramientas amarradas, área inferior delimitada; PETAR de altura si se trabaja sobre 1,80 m."],
    ],
    steps: [
      { title: "Replanteo", items: ["Ubicar ejes y niveles según plano con wincha, cordel y nivel.", "Verificar interferencias con armaduras (escáner o cateo) antes de perforar."] },
      { title: "Perforación y anclaje", items: ["Perforar al diámetro y profundidad del fabricante del anclaje.", "Limpiar la perforación (soplar–cepillar–soplar) hasta retirar el polvo.", "Inyectar el adhesivo desde el fondo y colocar el espárrago girando; respetar el tiempo de curado antes de cargar."] },
      { title: "Montaje y nivelación", items: ["Presentar la placa o el soporte con tecle o entre dos personas.", "Nivelar con lainas o tuercas de nivelación (tolerancia ≤ 1 mm/m) y aplomar."] },
      { title: "Ajuste y acabado", items: ["Torquear los pernos con torquímetro al valor del diseño o del fabricante, en secuencia cruzada; marcar con pintura de torque.", "Colocar grout sin retracción bajo la placa cuando lo indique el plano; curar según su hoja técnica.", "Retocar la pintura de las zonas dañadas."] },
    ],
    acceptance: [
      ["Posición", "± 3 mm respecto a ejes del plano"],
      ["Nivel", "≤ 1 mm/m o lo que fije el plano"],
      ["Torque", "100 % de pernos al valor de diseño, marcados"],
      ["Anclaje químico", "Tiempo de curado cumplido antes de cargar"],
    ],
    records: ["Protocolo de montaje y torque", "Fotos antes / después", "ATS y PETAR (si hay trabajo en altura o en caliente)", "Parte diario"],
  },
  {
    code: "PETS-ELE-007",
    title: "Instalación de bandejas portacables y soportería (canalizaciones)",
    specialty: "Electricidad",
    docType: "PETS",
    version: "1",
    summary: "Soportería, montaje de tramos y accesorios, continuidad de tierra y protección de bordes en bandejas escalera, canal y malla.",
    objective: "Instalar canalizaciones de bandeja portacables alineadas, soportadas y aterradas según plano, de forma segura para el personal.",
    scope: "Bandejas tipo escalera, canal y malla en interiores y exteriores, con soportes en muro, losa o estructura, generalmente en altura.",
    references: ["Código Nacional de Electricidad – Utilización (CNE-U 2006), sección 070", "NEMA VE 1 / VE 2 – Bandejas portacables (instalación y cargas)", "Norma G.050", "Catálogo del fabricante de la bandeja"],
    responsibilities: RESP_BASE,
    ppe: [...PPE_BASE, "Arnés de cuerpo entero con línea doble sobre 1,80 m", "Guantes anticorte para manipular bandeja"],
    tools: ["Andamio certificado o plataforma elevadora", "Rotomartillo y anclajes", "Sierra de corte en frío o amoladora con guarda", "Lima para desbarbar", "Llaves y torquímetro", "Puentes de tierra y conductor de tierra"],
    hazards: [
      ["Caída de personas desde andamio o escalera", "PETAR de altura, anclaje al 100 %, andamio con tarjeta verde."],
      ["Cortes con bordes de bandeja", "Desbarbar los cortes; guantes anticorte; tapas en extremos."],
      ["Caída de tramos o herramientas", "Izar tramos con soga; amarre de herramientas; delimitar el área inferior."],
      ["Proyección de partículas al cortar", "Corte en frío preferente; careta facial; guarda en la amoladora."],
    ],
    steps: [
      { title: "Soportería", items: ["Replantear la ruta y la ubicación de soportes (distancia máxima según carga y fabricante; referencia 1,5 m).", "Instalar soportes nivelados y alineados con anclajes adecuados al soporte."] },
      { title: "Montaje de bandeja", items: ["Izar los tramos con soga, sin cargar sobre la escalera.", "Unir tramos con planchas de unión y pernos con la cabeza hacia el interior.", "Instalar curvas, tees y reducciones de fábrica; los cortes de campo se desbarban y se protegen con pintura."] },
      { title: "Puesta a tierra", items: ["Asegurar la continuidad eléctrica entre tramos (planchas de unión o puentes).", "Tender el conductor de tierra a lo largo de la bandeja y conectarlo a cada tramo cuando lo pida el proyecto."] },
      { title: "Cierre", items: ["Verificar alineamiento, nivel y separaciones entre bandejas de fuerza y control.", "Retirar residuos; registrar metrado y fotos en el parte diario."] },
    ],
    acceptance: [
      ["Alineamiento", "Sin desniveles visibles; ± 5 mm entre soportes"],
      ["Soportes", "A la distancia del plano / fabricante, firmes"],
      ["Tierra", "Continuidad verificada en toda la ruta"],
      ["Bordes", "Sin rebabas en cortes de campo"],
    ],
    records: ["Metrado instalado por tipo y ancho", "Checklist de soportería y continuidad de tierra", "PETAR de altura / ATS", "Fotos del recorrido"],
  },
  {
    code: "PETS-SEG-003",
    title: "Trabajos en caliente: corte, esmerilado y soldadura",
    specialty: "Seguridad",
    docType: "PETS",
    version: "1",
    summary: "PETAR en caliente, retiro de combustibles en 11 m, vigía contra incendios, extintor, equipos y EPP de soldador.",
    objective: "Prevenir incendios, quemaduras y exposición a humos en soldadura, oxicorte, corte con plasma y esmerilado en obra.",
    scope: "Todo trabajo que genere llama, chispas o calor fuera del taller: soldadura eléctrica y oxiacetilénica, oxicorte, plasma, esmerilado y corte con disco.",
    references: ["Ley 29783 y DS 005-2012-TR", "Norma G.050 Seguridad durante la construcción", "NFPA 51B – Prevención de incendios en trabajos en caliente", "ANSI Z49.1 – Seguridad en soldadura y corte"],
    responsibilities: [
      ...RESP_BASE,
      ["Vigía contra incendios", "Permanece con el extintor durante el trabajo y 30 minutos después; puede detener la tarea."],
    ],
    ppe: [...PPE_BASE, "Careta de soldar con filtro adecuado / careta facial para esmerilar", "Casaca, pantalón, escarpines y guantes de cuero", "Respirador para humos metálicos"],
    tools: ["Máquina de soldar con cables y pinza en buen estado", "Equipo oxiacetilénico con válvulas antirretorno y mangueras sin fugas", "Amoladora con guarda y disco del RPM correcto", "Extintor PQS de 6 kg o más", "Mantas ignífugas y biombos", "Detector de gases (LEL)"],
    hazards: [
      ["Incendio o explosión por chispas", "Retirar o cubrir combustibles en 11 m; extintor a menos de 3 m; vigía; medir LEL si hay inflamables."],
      ["Quemaduras y radiación UV", "EPP de cuero completo; biombos para proteger a terceros; careta con filtro adecuado."],
      ["Inhalación de humos metálicos", "Ventilación o extracción localizada; respirador para humos."],
      ["Proyección de partículas y rotura de disco", "Guarda instalada; disco del RPM de la máquina; careta facial."],
      ["Contacto eléctrico con la máquina de soldar", "Cables sin empalmes, pinza de tierra cerca del punto de trabajo, trabajo en seco."],
    ],
    steps: [
      { title: "Antes de iniciar", items: ["PETAR de trabajo en caliente firmado por el supervisor SSOMA y el residente.", "Inspeccionar máquina, cables, mangueras, válvulas y amoladora (cinta del mes).", "Retirar o cubrir combustibles en 11 m; tapar drenajes y aberturas; ubicar el extintor y el vigía."] },
      { title: "Durante el trabajo", items: ["Mantener el área delimitada y los biombos en posición.", "Cilindros en posición vertical, asegurados y a distancia de la zona de chispas.", "Suspender si aparecen gases inflamables, viento fuerte o se retira el vigía."] },
      { title: "Al terminar", items: ["Cerrar válvulas, purgar mangueras y desconectar la máquina.", "El vigía permanece 30 minutos verificando que no haya puntos calientes.", "Cerrar el PETAR con la hora de término."] },
    ],
    acceptance: [
      ["Permiso", "PETAR en caliente vigente y firmado"],
      ["Área", "Sin combustibles en 11 m; extintor a < 3 m"],
      ["Vigía", "Presente durante el trabajo y 30 min después"],
    ],
    records: ["PETAR de trabajo en caliente", "Checklist de equipos de soldadura / oxicorte", "ATS", "Parte diario"],
    petar: ["CALIENTE"],
  },
  {
    code: "PETS-SEG-004",
    title: "Trabajos en espacios confinados",
    specialty: "Seguridad",
    docType: "PETS",
    version: "1",
    summary: "Identificación del espacio, aislamiento de energías, medición de gases, ventilación, vigía y plan de rescate.",
    objective: "Ingresar y trabajar en espacios confinados sin exposición a atmósferas peligrosas, atrapamiento ni demoras de rescate.",
    scope: "Tanques, cisternas, buzones, cámaras subterráneas, ductos y fosos con acceso restringido y ventilación natural insuficiente.",
    references: ["Ley 29783 y DS 005-2012-TR", "Norma G.050", "OSHA 29 CFR 1910.146 – Espacios confinados con permiso (referencia)", "Procedimiento de espacios confinados del cliente"],
    responsibilities: [
      ...RESP_BASE,
      ["Vigía", "Permanece en el acceso, controla el registro de entrada y salida, mantiene la comunicación y activa el rescate; nunca ingresa."],
    ],
    ppe: [...PPE_BASE, "Arnés con argolla dorsal y línea de rescate", "Respirador o equipo autónomo según la medición", "Linterna antiexplosiva"],
    tools: ["Detector multigás calibrado (O₂, LEL, CO, H₂S)", "Ventilador o extractor con manga", "Trípode con winche de rescate", "Candados y tarjetas de bloqueo", "Radios o sistema de comunicación"],
    hazards: [
      ["Atmósfera deficiente de oxígeno o tóxica", "Medición antes de ingresar y continua: O₂ 19,5–23,5 %, LEL < 10 %, CO < 25 ppm, H₂S < 10 ppm; ventilación forzada."],
      ["Atmósfera inflamable", "LEL < 10 %; herramientas antichispa; sin trabajos en caliente sin PETAR adicional."],
      ["Ingreso de energía o fluidos (atrapamiento, ahogamiento)", "Aislar, bloquear y etiquetar líneas y equipos; cegar tuberías."],
      ["Demora en el rescate", "Trípode y winche en el acceso; vigía permanente; plan de rescate ensayado."],
    ],
    steps: [
      { title: "Preparación", items: ["Identificar el espacio y sus peligros; PETAR de espacio confinado firmado.", "Aislar y bloquear energías y fluidos (LOTO).", "Ventilar y medir gases desde el exterior, por niveles."] },
      { title: "Ingreso", items: ["Ingresar solo con lectura aceptable, arnés conectado a la línea de rescate y comunicación probada.", "El vigía registra entradas y salidas y mantiene contacto permanente.", "Medir gases de forma continua; evacuar ante cualquier alarma."] },
      { title: "Salida y cierre", items: ["Retirar personal, herramientas y materiales; verificar el conteo.", "Retirar bloqueos según el PETS de LOTO; cerrar el PETAR."] },
    ],
    acceptance: [
      ["Atmósfera", "Lecturas dentro de límites antes y durante el trabajo"],
      ["Vigía y rescate", "Vigía en el acceso; trípode y winche instalados"],
      ["Registro", "Ingresos y salidas anotados con hora"],
    ],
    records: ["PETAR de espacio confinado", "Registro de mediciones de gases", "Registro de ingreso / salida", "ATS"],
    petar: ["ESPACIO_CONFINADO"],
  },
];

export const SPECIALTIES: Specialty[] = ["Electricidad", "Instrumentación", "Mecánica", "Seguridad"];

export function findProcedure(code: string) {
  return PROCEDURES.find((p) => p.code.toLowerCase() === code.toLowerCase()) ?? null;
}

/**
 * Instrucciones operativas estándar por actividad de los APU cotizados: qué
 * documentos aplican, los puntos de control y los registros que el supervisor
 * debe dejar en el parte diario.
 */
export interface ActivityGuide {
  activity: string;
  /** Palabras de la descripción de la partida que la identifican */
  keywords: RegExp;
  documents: string[];
  keyPoints: string[];
  records: string;
}

export const ACTIVITY_GUIDES: ActivityGuide[] = [
  {
    activity: "Tendido de cable (fuerza, control, instrumentación)",
    keywords: /cable|conductor|tendido|alimentador|nyy|n2xoh|thw|lszh/i,
    documents: ["PETS-ELE-001", "PRT-ELE-003", "PETS-SEG-002"],
    keyPoints: ["Rodillos cada 3–4 m y en curvas", "Tensión y radio de curvatura dentro del límite", "Megado antes de conectar"],
    records: "Metros tendidos por circuito, fotos del recorrido, protocolo de megado",
  },
  {
    activity: "Montaje de tableros y CCM",
    keywords: /tablero|ccm|celda|gabinete|panel/i,
    documents: ["PETS-ELE-002", "PETS-MEC-001", "PRT-ELE-005"],
    keyPoints: ["Recepción con fotos", "Nivelación ≤ 1 mm/m y anclaje", "Torque marcado al 100 %"],
    records: "Unidades montadas, acta de recepción, checklist de montaje",
  },
  {
    activity: "Conexionado y terminaciones",
    keywords: /conexionado|terminal|empalme|terminaci|ponchado/i,
    documents: ["PETS-ELE-006", "PETS-SEG-001"],
    keyPoints: ["Matriz correcta y compresiones completas", "Identificación en ambos extremos", "Torque y marcado"],
    records: "Terminaciones ejecutadas (und), fotos de muestra, hoja de torque",
  },
  {
    activity: "Canalizaciones conduit",
    keywords: /conduit|tuber[ií]a|emt|imc|canaliz/i,
    documents: ["PETS-ELE-004", "PETS-SEG-002"],
    keyPoints: ["Escariado de cortes", "Soportes a ≤ 0,90 m de cajas y cada 3 m", "≤ 360° de curvas entre cajas"],
    records: "Metros por diámetro, fotos del recorrido",
  },
  {
    activity: "Bandejas portacables",
    keywords: /bandeja|escalerilla|canaleta/i,
    documents: ["PETS-ELE-007", "PETS-SEG-002"],
    keyPoints: ["Soportería según plano", "Continuidad de tierra entre tramos", "Protección de bordes"],
    records: "Metros instalados, fotos, checklist de soportería",
  },
  {
    activity: "Pruebas eléctricas y puesta en servicio",
    keywords: /megado|prueba|protocolo|puesta en servicio|comisionamiento|energizaci/i,
    documents: ["PRT-ELE-003", "PRT-ELE-005", "PETS-SEG-001"],
    keyPoints: ["Megómetro calibrado", "LOTO y descarga después de cada prueba", "Protocolo firmado por el cliente"],
    records: "Protocolos firmados, certificados de calibración, acta de energización",
  },
  {
    activity: "Izaje y montaje de equipos",
    keywords: /izaje|gr[uú]a|montaje de (equipo|motor|transformador)|transformador|motor/i,
    documents: ["PETS-MEC-001"],
    keyPoints: ["Plan de izaje (crítico ≥ 75 % de capacidad)", "Accesorios inspeccionados", "Área de exclusión"],
    records: "Plan de izaje, checklist de grúa, fotos de la maniobra",
  },
  {
    activity: "Mantenimiento eléctrico con equipos energizables",
    keywords: /mantenimiento|desmontaje|reparaci|cambio de/i,
    documents: ["PETS-SEG-001", "PRT-ELE-003"],
    keyPoints: ["Bloqueo personal de cada trabajador", "Verificación de ausencia de tensión", "Liberación de energía residual"],
    records: "Registro de bloqueo, PETAR, protocolo de pruebas",
  },
  {
    activity: "Montaje de estructuras, soportes y placas de anclaje",
    keywords: /placas? de anclaje|anclajes?\b|estructura met[aá]lica|soporter[ií]a|montaje de (placa|estructura|soporte|base)|pernos? de anclaje|nivelaci[oó]n de base/i,
    documents: ["PETS-MEC-002"],
    keyPoints: ["Limpieza de perforaciones (soplar–cepillar–soplar)", "Nivel ≤ 1 mm/m", "Torque al 100 % y marcado"],
    records: "Unidades montadas, protocolo de torque, fotos",
  },
  {
    activity: "Corte, esmerilado y soldadura en obra (trabajo en caliente)",
    keywords: /soldadura|soldar|oxicorte|esmerila|amolad|plasma|trabajos? en caliente|biselado/i,
    documents: ["PETS-SEG-003"],
    keyPoints: ["PETAR en caliente firmado", "Sin combustibles en 11 m y extintor a < 3 m", "Vigía 30 min después"],
    records: "PETAR en caliente, checklist de equipos de soldadura, fotos",
  },
  {
    activity: "Trabajos en espacios confinados",
    keywords: /espacio confinado|tanque|cisterna|buz[oó]n|c[aá]mara subterr[aá]nea|foso|interior de ducto/i,
    documents: ["PETS-SEG-004", "PETS-SEG-001"],
    keyPoints: ["Medición de gases antes y durante", "Vigía y trípode de rescate", "Aislamiento de energías y fluidos"],
    records: "PETAR, registro de gases y de ingreso / salida",
  },
];

/** Documentos aplicables a una partida según su descripción (para el parte diario y la OT). */
export function guidesFor(description: string): ActivityGuide[] {
  return ACTIVITY_GUIDES.filter((g) => g.keywords.test(description));
}
