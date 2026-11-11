// pdfjs-dist no publica tipos del worker; se importa solo para registrarlo en
// globalThis.pdfjsWorker (ver src/server/quotes/tdr-extract.ts).
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}
