/** Resultado de una Server Action consumida desde un formulario cliente. */
export type ActionResult<T extends object = object> = ({ ok: true; message?: string } & T) | { ok: false; error: string };
