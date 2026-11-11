import { describe, expect, it } from "vitest";
import { isWebp, readWebpInfo, WebpError } from "../webp";

/** RIFF....WEBP + un bloque con `payload` (rellena hasta `minPayload` bytes). */
function webp(chunk: string, payload: number[], minPayload = payload.length) {
  const data = [...payload, ...Array(Math.max(0, minPayload - payload.length)).fill(0)];
  if (data.length % 2) data.push(0);
  const body = [..."WEBP"].map((c) => c.charCodeAt(0)).concat([...chunk].map((c) => c.charCodeAt(0)), le32(data.length), data);
  return new Uint8Array([..."RIFF"].map((c) => c.charCodeAt(0)).concat(le32(body.length), body));
}
const le32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
const le24 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff];

describe("WebP: firma y dimensiones", () => {
  it("reconoce la firma RIFF....WEBP", () => {
    expect(isWebp(webp("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 10, 0, 10, 0]))).toBe(true);
    expect(isWebp(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(false);
    expect(isWebp(new TextEncoder().encode("RIFF\0\0\0\0WAVEfmt "))).toBe(false);
  });

  it("lee el ancho y alto de un VP8 (con pérdida)", () => {
    const info = readWebpInfo(webp("VP8 ", [0x10, 0x02, 0x00, 0x9d, 0x01, 0x2a, ...[1600 & 0xff, 1600 >> 8], ...[1200 & 0xff, 1200 >> 8]], 30));
    expect(info).toEqual({ format: "VP8", width: 1600, height: 1200, alpha: false, animated: false });
  });

  it("ignora los 2 bits de escala del VP8", () => {
    const info = readWebpInfo(webp("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 0x40, 0xc0 | 0x01, 0x20, 0x40], 30));
    expect(info.width).toBe(0x0140);
    expect(info.height).toBe(0x0020);
  });

  it("lee el ancho y alto de un VP8L (sin pérdida)", () => {
    // ancho 37, alto 21, con alfa: bits = (37-1) | (21-1) << 14 | 1 << 28
    const bits = (37 - 1) | ((21 - 1) << 14) | (1 << 28);
    const info = readWebpInfo(webp("VP8L", [0x2f, ...le32(bits)], 10));
    expect(info).toEqual({ format: "VP8L", width: 37, height: 21, alpha: true, animated: false });
  });

  it("lee el lienzo de un VP8X (extendido) y sus banderas", () => {
    const info = readWebpInfo(webp("VP8X", [0x10 | 0x02, 0, 0, 0, ...le24(4000 - 1), ...le24(3000 - 1)]));
    expect(info).toEqual({ format: "VP8X", width: 4000, height: 3000, alpha: true, animated: true });
  });

  it("rechaza archivos cortados, dañados o desconocidos", () => {
    const ok = webp("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 10, 0, 10, 0], 30);
    expect(() => readWebpInfo(ok.subarray(0, ok.length - 8))).toThrow(WebpError);
    expect(() => readWebpInfo(webp("VP8 ", [0, 0, 0, 0x00, 0x00, 0x00, 10, 0, 10, 0], 30))).toThrow(/código de inicio/);
    expect(() => readWebpInfo(webp("VP8L", [0x00, 0, 0, 0, 0], 10))).toThrow(/firma/);
    expect(() => readWebpInfo(webp("ABCD", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 20))).toThrow(/desconocido/);
    expect(() => readWebpInfo(new Uint8Array([0xff, 0xd8, 0xff]))).toThrow(/No es un archivo WebP/);
  });
});

// Con imágenes reales del codificador libwebp (sharp viene con Next.js); se omite si no está instalado
const sharp = await import("sharp").then((m) => m.default).catch(() => null);

describe.skipIf(!sharp)("WebP real (libwebp)", () => {
  it("mide VP8, VP8L y VP8X producidos por libwebp", async () => {
    const base = () => sharp!({ create: { width: 37, height: 21, channels: 3, background: "#1e40af" } });
    const lossy = await base().webp({ quality: 80 }).toBuffer();
    const lossless = await base().webp({ lossless: true }).toBuffer();
    const alpha = await sharp!({ create: { width: 64, height: 48, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.5 } } }).webp({ quality: 80 }).toBuffer();
    expect(readWebpInfo(lossy)).toMatchObject({ format: "VP8", width: 37, height: 21 });
    expect(readWebpInfo(lossless)).toMatchObject({ format: "VP8L", width: 37, height: 21 });
    expect(readWebpInfo(alpha)).toMatchObject({ format: "VP8X", width: 64, height: 48, alpha: true, animated: false });
  });
});
