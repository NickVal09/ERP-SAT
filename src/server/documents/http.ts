import "server-only";

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Respuesta PDF con nombre de archivo seguro (ASCII + RFC 5987 para tildes). */
export function pdfResponse(bytes: Buffer, fileName: string, disposition: "inline" | "attachment"): Response {
  return fileResponse(bytes, fileName, "application/pdf", disposition);
}

/** Archivo para descargar o ver en línea, con nombre seguro (ASCII + RFC 5987 para tildes). */
export function fileResponse(bytes: Buffer, fileName: string, contentType: string, disposition: "inline" | "attachment"): Response {
  const ascii = fileName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\]/g, "'");
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(bytes.length),
      "Content-Disposition": `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const textResponse = (status: number, message: string) =>
  new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
