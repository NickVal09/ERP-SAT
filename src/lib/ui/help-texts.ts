/**
 * Textos de las ayudas emergentes (components/ui/tooltip.tsx → <Hint>).
 * Describen las reglas que el sistema aplica de verdad (quién firma, qué dispara
 * cada acción); si cambia una regla en los servicios, cambie aquí su texto.
 * Sin dependencias: sirven en servidor y cliente.
 */

export interface HelpText {
  title?: string;
  text: string;
  /** Línea secundaria (siguiente paso, quién actúa). */
  note?: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// --- Órdenes de trabajo ------------------------------------------------------------

export const WORK_ORDER_STATUS_HELP: Record<string, HelpText> = {
  PLANIFICADA: {
    title: "Planificada",
    text: "OT generada al adjudicarse la cotización, con su línea base por partida, las reservas de stock y la SolPed de los materiales faltantes.",
    note: "Pasa a «En ejecución» con el primer parte diario enviado o cuando el residente pulsa «Iniciar ejecución».",
  },
  LIBERADA: {
    title: "Liberada",
    text: "OT lista para movilizarse a obra; aún no registra avance.",
    note: "Pasa a «En ejecución» con el primer parte diario enviado o al iniciar la ejecución.",
  },
  EN_EJECUCION: {
    title: "En ejecución",
    text: "Proyecto activo en campo. El supervisor debe registrar partes diarios con metrados y horas hombre para alimentar la Curva S.",
    note: "Los partes cuentan en el avance y el costo real cuando el residente o Gerencia Técnica los aprueba.",
  },
  SUSPENDIDA: {
    title: "Suspendida",
    text: "Trabajos detenidos temporalmente. No suma avance mientras siga suspendida.",
  },
  TERMINADA: {
    title: "Concluida",
    text: "Trabajos terminados en obra. Pendiente de cierre administrativo y facturación final.",
    note: "Finanzas registra la factura (la OT pasa a «Facturada») o Gerencia Técnica la cierra antes.",
  },
  CERRADA: {
    title: "Cerrada",
    text: "Cierre administrativo hecho por Gerencia Técnica: se liberaron las reservas de almacén y la cotización pasó a «Cerrada». Ya no admite partes ni despachos.",
    note: "Falta registrar la factura al cliente.",
  },
  ANULADA: {
    title: "Anulada",
    text: "OT anulada: no registra avance, costos ni movimientos de almacén.",
  },
  FACTURADA: {
    title: "Facturada",
    text: "Finanzas registró la factura al cliente: fin del ciclo de la OT. Ya no admite partes nuevos, despachos ni cambios de cronograma.",
    note: "La cotización asociada también figura como «Facturada».",
  },
};

/** Estados del parte diario (Informe Diario de Obra). */
export const DAILY_LOG_STATUS_HELP: Record<string, HelpText> = {
  BORRADOR: { title: "Borrador", text: "Guardado sin enviar; todavía no entra a revisión. Se puede modificar." },
  ENVIADO: {
    title: "Enviado",
    text: "Pendiente de revisión: lo aprueba u observa el residente de obra, el Gerente Técnico o el Administrador.",
    note: "Aún se puede modificar: al guardarlo como borrador vuelve a «Borrador» y hay que reenviarlo. Mientras esté enviado no cuenta en el avance ni en el costo real.",
  },
  OBSERVADO: { title: "Observado", text: "Devuelto con observaciones: se corrige con «Modificar» y se vuelve a enviar (conserva su número)." },
  APROBADO: {
    title: "Aprobado",
    text: "Cuenta en la Curva S, el avance y el costo real. Registró el consumo de los materiales despachados y el tareo del personal. Ya no se modifica.",
  },
};

/** Informe diario de campo (formato SAT-CPP-IF-1026-003): ayudas del formulario y del detalle. */
export const DAILY_LOG_HELP = {
  edit: {
    title: "Modificar parte",
    text: "Corrija textos, horas, recursos y fotos antes de la aprobación. Pueden hacerlo quien lo registró, el supervisor o el residente de la OT y el Administrador.",
    note: "Si el parte estaba enviado y lo guarda como borrador, vuelve a «Borrador» y debe reenviarse. Al reenviarlo conserva su número.",
  },
  equipmentTag: { title: "TAG / equipo intervenido", text: "Código del equipo del cliente en el que se trabajó (p. ej. MTR-101, FT-205). Por defecto, el TAG de la OT." },
  maintenanceType: { title: "Tipo de mantenimiento", text: "Preventivo: programado (plan de mantenimiento). Correctivo: reparación de una falla." },
  workshop: { title: "Taller", text: "Especialidad responsable del trabajo: eléctrico o instrumentación." },
  checklist: {
    title: "Checklist rápido",
    text: "Toque «Sí» o «No» en cada pregunta; tóquelo otra vez para dejarla sin responder.",
    note: "Sale en el informe tal como lo marque. LOTO: bloqueo y etiquetado de energías antes de intervenir.",
  },
  activities: {
    title: "Resumen de actividades",
    text: "Una actividad por línea, en el orden en que se ejecutaron. Enter agrega la siguiente; use las flechas para reordenar.",
  },
  findings: { title: "Observaciones y hallazgos", text: "Condiciones encontradas, fallas, recomendaciones y pendientes para el cliente o el siguiente turno." },
  measurements: {
    title: "Mediciones y pruebas",
    text: "Opcional. Registre parámetro, unidad, valor medido y la referencia (valor esperado o del patrón).",
    note: "Error % = (medido − referencia) ÷ referencia × 100; se calcula solo cuando ambos valores son numéricos (acepta coma o punto decimal).",
  },
  crew: {
    title: "Personal de la cuadrilla",
    text: "Solo trabajadores asignados a la cuadrilla de esta OT en la fecha del parte, con SCTR y EMO vigentes.",
    note: "Para agregar a alguien, asígnelo en el panel de la OT › Cuadrilla.",
  },
  equipment: {
    title: "Equipos e instrumentos",
    text: "Solo equipos e instrumentos despachados a esta OT (Almacén › Equipos), incluidos los de calibración (p. ej. Fluke 726 / 744).",
  },
  materials: {
    title: "Materiales y repuestos",
    text: "Solo lo despachado a esta OT con vale de salida. Indique lo consumido en la jornada: no puede superar el saldo sin consumir en otros partes.",
    note: "El stock salió del almacén con el vale de salida; el parte registra el consumo y no genera otra salida en el kardex.",
  },
  photos: { title: "Evidencias fotográficas", text: "Hasta 6 fotos con pie de foto obligatorio. Se comprimen en el teléfono (WebP, o JPEG si el navegador no lo admite) antes de subir." },
} satisfies Record<string, HelpText>;

/** Insignia «N por aprobar» del listado de OT. */
export function logsToReviewHelp(n: number): HelpText {
  return {
    title: "Pendiente de aprobación",
    text: n === 1
      ? "Existe 1 parte diario registrado por el supervisor que requiere la aprobación del residente de obra, del Gerente Técnico o del Administrador para consolidar costos y validar el avance físico."
      : `Existen ${n} partes diarios registrados por el supervisor que requieren la aprobación del residente de obra, del Gerente Técnico o del Administrador para consolidar costos y validar el avance físico.`,
    note: "Hasta aprobarse no cuentan en la Curva S, las HH ni el costo real, y bloquean el registro de la factura.",
  };
}

export const TO_INVOICE_HELP: HelpText = {
  title: "Por facturar",
  text: "Paso siguiente: la orden está concluida en campo. Requiere que Finanzas ingrese el número y la fecha del comprobante para liquidar la cobranza.",
  note: "Se registra desde el detalle de la OT con el botón «Registrar factura».",
};

export function invoicedHelp(ref: string, date?: string | null): HelpText {
  const when = date ? ` el ${date.split("-").reverse().join("/")}` : "";
  return { title: "Facturada", text: `Factura ${ref} emitida${when}, registrada por Finanzas. Fin del ciclo de la OT.` };
}

export const CPI_LOW_HELP: HelpText = {
  title: "Alerta de Costo",
  text: "El costo real incurrido supera el valor ganado presupuestado (Sobrecosto operativo).",
  note: "CPI = valor ganado ÷ costo real. Por debajo de 1,00 cada sol gastado produce menos de un sol de avance presupuestado.",
};

export const CPI_OK_HELP: HelpText = {
  title: "Costo bajo control",
  text: "El valor ganado cubre o supera el costo real incurrido.",
  note: "CPI = valor ganado ÷ costo real (1,00 = según presupuesto).",
};

export const CPI_EMPTY_HELP: HelpText = {
  text: "Sin costo real todavía: el CPI se calcula cuando hay partes diarios aprobados.",
};

// --- Acciones de la OT --------------------------------------------------------------

export const START_HELP: HelpText = {
  title: "Iniciar ejecución",
  text: "Marca el inicio real de la obra; desde entonces la OT recibe partes diarios para la Curva S.",
  note: "También se inicia sola con el primer parte diario enviado.",
};

export const CONCLUDE_HELP: HelpText = {
  title: "Concluir OT",
  text: "Acción del residente de obra: finaliza formalmente los trabajos en obra con la fecha de término real. La OT pasa a «Concluida».",
  note: "Habilita la factura (Finanzas) y el cierre (Gerencia Técnica). Las reservas de almacén se liberan al cerrar.",
};

export const CLOSE_HELP: HelpText = {
  title: "Cerrar OT",
  text: "Acción de Gerencia Técnica: cierre administrativo de la OT. Libera las reservas no consumidas en almacén, pasa la cotización a «Cerrada» y bloquea nuevos partes y despachos.",
  note: "No se puede deshacer. La factura puede registrarse antes o después del cierre.",
};

export const INVOICE_HELP: HelpText = {
  title: "Registrar factura",
  text: "Acción exclusiva de Finanzas: registrar número de factura electrónica y fecha de emisión para habilitar el cobro.",
  note: "La OT y su cotización pasan a «Facturada» (si la OT estaba solo concluida, también se cierra y se liberan sus reservas). La fecha de emisión no puede ser futura.",
};

export const INVOICE_FIX_HELP: HelpText = {
  title: "Corregir factura",
  text: "Acción exclusiva de Finanzas: corrige el número o la fecha de la factura registrada. El cambio queda en la auditoría.",
};

/** Aviso (no bloquea): partes enviados sin revisar al momento de facturar. */
export function invoicePendingLogsHelp(pendingLogs: number): HelpText {
  return {
    title: "Partes pendientes de revisión",
    text: "Puede registrar la factura igual. Los partes enviados siguen pudiendo aprobarse u observarse después; hasta entonces no cuentan en el costo real ni en el avance.",
    note: `${plural(pendingLogs, "parte enviado espera", "partes enviados esperan")} revisión del residente de obra o de Gerencia Técnica.`,
  };
}

// --- Cotizaciones ---------------------------------------------------------------------

export const QUOTE_STATUS_HELP: Record<string, HelpText> = {
  BORRADOR: {
    title: "Borrador",
    text: "Presupuesto en elaboración: se editan partidas, APU y precios.",
    note: "Al enviarlo a aprobación queda en solo lectura y se piden las firmas Comercial → Gerencia Técnica → Finanzas.",
  },
  EN_REVISION: {
    title: "En aprobación",
    text: "Firmas secuenciales: Comercial → Gerencia Técnica → Finanzas. Cada etapa la firma una persona distinta y el presupuesto queda en solo lectura.",
    note: "Si una etapa rechaza, la cotización pasa a «Rechazada».",
  },
  APROBADA: {
    title: "Aprobada",
    text: "Las tres etapas firmaron: la revisión queda bloqueada y lista para enviarse al cliente.",
    note: "Cualquier cambio de precios requiere crear la revisión siguiente.",
  },
  ENVIADA: {
    title: "Enviada al cliente",
    text: "Oferta entregada al cliente. Registre el resultado cuando responda: «Adjudicada» genera la OT; «No adjudicada» pide el motivo.",
  },
  ADJUDICADA: {
    title: "Adjudicada",
    text: "Cotización ganada. Dispara automáticamente la Orden de Trabajo, reserva stock en almacén y emite la SolPed de insumos faltantes.",
  },
  NO_ADJUDICADA: {
    title: "No adjudicada",
    text: "El cliente no otorgó la buena pro. Se conserva con el motivo registrado para el análisis de ofertas.",
  },
  RECHAZADA: {
    title: "Rechazada",
    text: "Una etapa de aprobación rechazó la revisión; su comentario explica el motivo.",
    note: "Reábrala para corregir el presupuesto y volver a enviarla a aprobación.",
  },
  EN_EJECUCION: {
    title: "En ejecución",
    text: "La Orden de Trabajo de esta cotización está en ejecución en obra.",
  },
  CERRADA: {
    title: "Cerrada",
    text: "La Orden de Trabajo se cerró: obra terminada y cierre administrativo hecho por Gerencia Técnica.",
  },
  SUPERADA: {
    title: "Superada",
    text: "Reemplazada por una revisión posterior de la misma cotización. Sus firmas se conservan como registro.",
  },
  FACTURADA: {
    title: "Facturada",
    text: "Su Orden de Trabajo fue facturada al cliente: el proyecto completó el ciclo Cotizada → Facturada.",
  },
};

/** Etapas de firma, en el orden de APPROVAL_SEQUENCE (Comercial → Gerencia Técnica → Finanzas). */
export const APPROVAL_STAGE_HELP: Record<string, { title: string; pending: string }> = {
  COMERCIAL: { title: "Etapa 1 · Comercial", pending: "Pendiente de firma del rol Comercial." },
  GERENCIA_TECNICA: { title: "Etapa 2 · Gerencia Técnica", pending: "Pendiente de revisión técnica y firma del Gerente Técnico." },
  FINANZAS: { title: "Etapa 3 · Finanzas", pending: "Pendiente de aprobación económica y firma de Finanzas. Con esta firma la cotización queda «Aprobada» y bloqueada." },
};

const SEGREGATION = "Cada etapa la firma una persona distinta; el Administrador puede suplir el rol.";

export type StageState = "Pendiente" | "En espera" | "Aprobado" | "Rechazado" | "No aplica";

/** Ayuda de una etapa de firma según su estado en la ronda actual. */
export function stageHelp(stage: string, state: StageState): HelpText {
  const h = APPROVAL_STAGE_HELP[stage] ?? { title: stage, pending: "Pendiente de firma." };
  switch (state) {
    case "Pendiente":
      return { title: h.title, text: h.pending, note: SEGREGATION };
    case "En espera":
      return { title: h.title, text: `En espera: se firma cuando apruebe la etapa anterior. ${h.pending}`, note: SEGREGATION };
    case "Aprobado":
      return { title: h.title, text: "Firmada: la firma cubre el total con IGV y la huella del contenido del presupuesto." };
    case "Rechazado":
      return { title: h.title, text: "Esta etapa rechazó la revisión; las etapas siguientes ya no firman en esta ronda." };
    case "No aplica":
      return { title: h.title, text: "Una etapa anterior rechazó la revisión: esta ya no se firma en la ronda actual." };
  }
}

export const SIGNATURE_VALID_HELP: HelpText = {
  title: "Firma válida",
  text: "La firma recalculada coincide con la registrada: el total y el contenido firmados no fueron alterados.",
};

export const SIGNATURE_INVALID_HELP: HelpText = {
  title: "Firma no válida",
  text: "La firma recalculada NO coincide con la registrada: los datos firmados fueron alterados después de firmar.",
};

export const CONTENT_CHANGED_HELP: HelpText = {
  title: "Contenido distinto",
  text: "El presupuesto actual no es el que se firmó en esta etapa.",
};

/** Estado de la cotización en el listado (con la etapa que espera firma, si está en aprobación). */
export function quoteStatusHint(status: string, nextStage?: string | null, myTurn = false): HelpText {
  const stage = status === "EN_REVISION" && nextStage ? APPROVAL_STAGE_HELP[nextStage] : undefined;
  if (stage) {
    return {
      title: `En aprobación · ${stage.title}`,
      text: stage.pending,
      note: myTurn ? "Le toca firmar: abra las aprobaciones para revisar y firmar." : "Clic para ver las firmas y el historial.",
    };
  }
  const base = QUOTE_STATUS_HELP[status] ?? { text: status };
  return { ...base, note: base.note ? `${base.note} Clic para ver las aprobaciones.` : "Clic para ver las aprobaciones." };
}

/** Botones del flujo de la cotización. */
export const QUOTE_ACTION_HELP: Record<string, HelpText> = {
  EN_REVISION: {
    title: "Enviar a aprobación",
    text: "Congela el presupuesto (solo lectura) y pide las firmas Comercial → Gerencia Técnica → Finanzas.",
  },
  REABRIR: {
    title: "Reabrir para corrección",
    text: "Devuelve la cotización a «Borrador» para corregirla. El motivo del rechazo sigue visible hasta el próximo envío.",
  },
  RETIRAR: {
    title: "Retirar de aprobación",
    text: "Vuelve a «Borrador» y anula las firmas de esta ronda; el presupuesto vuelve a ser editable.",
  },
  ENVIADA: {
    title: "Marcar como enviada",
    text: "Registra la fecha de entrega de la oferta aprobada al cliente.",
  },
  ADJUDICADA: QUOTE_STATUS_HELP.ADJUDICADA!,
  NO_ADJUDICADA: {
    title: "No adjudicada",
    text: "El cliente no otorgó la buena pro. Se pide el motivo (precio, plazo, alcance…) para el análisis de ofertas.",
  },
};

// --- Almacén ---------------------------------------------------------------------------

/** Por qué una fila del vale de salida no admite cantidad (máximo 0). */
export function dispatchZeroHelp(x: { pending: number; physical: number; others: number }): HelpText {
  if (x.pending <= 0) {
    return { title: "Nada pendiente", text: "Este material ya se entregó por completo a la OT; no queda cantidad pendiente de despacho." };
  }
  if (x.physical > 0 && x.others >= x.physical) {
    return {
      title: "Stock reservado para otras OT",
      text: "Todo el saldo de este almacén está comprometido con otras órdenes de trabajo.",
      note: "Elija otro almacén, o Logística debe emitir una OC y registrar la Nota de Ingreso para esta OT.",
    };
  }
  return {
    title: "Sin stock disponible",
    text: "Sin stock disponible en almacén para esta OT. Requiere que Logística emita la Orden de Compra y registre la Nota de Ingreso, o que se realice un ajuste de stock inicial.",
  };
}

// --- Cotizaciones: TDR y visita técnica ---------------------------------------------

export const TDR_HELP: HelpText = {
  title: "Términos de referencia (TDR)",
  text: "Cargue el PDF, Word o Excel del cliente: el sistema propone partidas (ítem, unidad, metrado), el plazo de ejecución y las condiciones comerciales que exige.",
  note: "Es una propuesta: revísela y guárdela. Se ve en todas las revisiones de la cotización.",
};

export const FIELD_VISIT_HELP: HelpText = {
  title: "Visita técnica en campo",
  text: "Registro de la inspección en planta: quién fue, con quién se coordinó, accesos, interferencias, andamios, manlift, LOTO, PETAR y fotos.",
  note: "Antecedente para costear rendimientos y cuadrillas; aparece en el presupuesto.",
};

export const TDR_REVIEW_HELP: HelpText = {
  title: "Revisión del análisis",
  text: "Las partidas, el plazo y las condiciones se leen automáticamente del documento y pueden tener errores. «Guardar revisión» deja constancia de quién los verificó.",
};

export const TDR_ADD_TO_BUDGET_HELP: HelpText = {
  title: "Agregar partidas al presupuesto",
  text: "Abre el presupuesto con las partidas de este TDR para elegir cuáles agregar. Entran con su metrado y un APU en blanco; quedan sin guardar hasta que pulse Guardar.",
  note: "Solo en revisiones editables (borrador). Guarde antes los cambios de esta revisión del TDR.",
};
