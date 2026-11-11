import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { ImageError, decodePng, downscale, readJpegInfo, sniffImage, toPdfImage } from "../pdf/image";
import { png, rand, scanlines } from "./png-fixture";

// --- PNG -------------------------------------------------------------------------------

describe("decodePng", () => {
  it("RGBA 8 bits: deshace los cinco filtros y separa el alfa", () => {
    const next = rand(7);
    const w = 5, h = 6;
    const px = Array.from({ length: w * h }, () => [next(), next(), next(), next()]);
    const rows = Array.from({ length: h }, (_, y) => px.slice(y * w, (y + 1) * w).flat());
    const r = decodePng(png({ width: w, height: h, colorType: 6, depth: 8 }, Buffer.from(scanlines(rows, 4))));
    expect(r.channels).toBe(3);
    expect([...r.color]).toEqual(px.flatMap((p) => p.slice(0, 3)));
    expect([...r.alpha!]).toEqual(px.map((p) => p[3]));
  });

  it("entrelazado Adam7 (como el logo de SAT en su FCC de Excel)", () => {
    const next = rand(11);
    const w = 11, h = 9;
    const px = Array.from({ length: w * h }, () => [next(), next(), next()]);
    const passes = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
    const data: number[] = [];
    passes.forEach(([x0, y0, dx, dy], k) => {
      const rows: number[][] = [];
      for (let y = y0!; y < h; y += dy!) {
        const row: number[] = [];
        for (let x = x0!; x < w; x += dx!) row.push(...px[y * w + x]!);
        if (row.length) rows.push(row);
      }
      data.push(...scanlines(rows, 3, k));
    });
    const r = decodePng(png({ width: w, height: h, colorType: 2, depth: 8, interlace: 1 }, Buffer.from(data)));
    expect([...r.color]).toEqual(px.flat());
    expect(r.alpha).toBeNull();
  });

  it("paleta de 2 bits con transparencia tRNS", () => {
    const indices = [0, 1, 2, 3, 2, 1];
    const pack = (row: number[]) => [row.reduce((b, v, i) => b | (v << (6 - i * 2)), 0)];
    const lines = Buffer.from([0, ...pack(indices.slice(0, 3)), 0, ...pack(indices.slice(3))]);
    const plte = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120];
    const r = decodePng(png({ width: 3, height: 2, colorType: 3, depth: 2, plte, trns: [0, 128] }, lines));
    expect([...r.color]).toEqual(indices.flatMap((i) => plte.slice(i * 3, i * 3 + 3)));
    expect([...r.alpha!]).toEqual(indices.map((i) => [0, 128][i] ?? 255));
  });

  it("gris de 16 bits: toma el byte alto y respeta el color clave tRNS", () => {
    const lines = Buffer.from([0, 0x12, 0x34, 0xff, 0x00]);
    const r = decodePng(png({ width: 2, height: 1, colorType: 0, depth: 16, trns: [0x12, 0x34] }, lines));
    expect(r.channels).toBe(1);
    expect([...r.color]).toEqual([0x12, 0xff]);
    expect([...r.alpha!]).toEqual([0, 255]);
  });

  it("gris de 1 bit se lleva a 0/255", () => {
    const r = decodePng(png({ width: 4, height: 1, colorType: 0, depth: 1 }, Buffer.from([0, 0b10100000])));
    expect([...r.color]).toEqual([255, 0, 255, 0]);
  });

  it("rechaza imágenes enormes antes de descomprimir y datos dañados", () => {
    expect(() => decodePng(png({ width: 7000, height: 10, colorType: 2, depth: 8 }, Buffer.alloc(0)))).toThrow(/demasiado grande/);
    const good = png({ width: 2, height: 2, colorType: 2, depth: 8 }, Buffer.alloc(2 * 7));
    const broken = Buffer.from(good);
    broken.fill(0xaa, 41, 47); // dentro del IDAT
    expect(() => decodePng(broken)).toThrow(ImageError);
    expect(() => decodePng(png({ width: 2, height: 2, colorType: 2, depth: 8 }, Buffer.alloc(3)))).toThrow(/incompleto/);
  });
});

describe("downscale", () => {
  it("promedia con alfa premultiplicado (sin halos oscuros en bordes transparentes)", () => {
    const r = downscale({ width: 2, height: 1, channels: 3, color: new Uint8Array([255, 0, 0, 0, 0, 255]), alpha: new Uint8Array([0, 255]) }, 1, 1);
    expect([...r.color]).toEqual([0, 0, 255]);
    expect([...r.alpha!]).toEqual([128]);
  });
});

describe("toPdfImage", () => {
  it("PNG opaco: sin máscara, datos Flate y reducido al máximo indicado", () => {
    const rows = Array.from({ length: 20 }, () => Array.from({ length: 40 * 4 }, (_, i) => (i % 4 === 3 ? 255 : 90)));
    const img = toPdfImage(png({ width: 40, height: 20, colorType: 6, depth: 8 }, Buffer.from(scanlines(rows, 4))), { maxWidth: 10 });
    expect(img).toMatchObject({ format: "png", width: 10, height: 5, colorSpace: "DeviceRGB", filter: "FlateDecode", alpha: null });
    expect(inflateSync(img.data).length).toBe(10 * 5 * 3);
  });

  it("JPEG: se incrusta tal cual (DCTDecode) leyendo el tamaño del SOF", () => {
    const jpeg = (sof: number, comps: number) =>
      Buffer.from([
        0xff, 0xd8,
        0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
        0xff, sof, 0x00, 8 + comps * 3, 0x08, 0x00, 0xf0, 0x01, 0x40, comps, ...Array(comps * 3).fill(1),
        0xff, 0xd9,
      ]);
    const rgb = jpeg(0xc0, 3);
    expect(sniffImage(rgb)).toBe("jpeg");
    expect(readJpegInfo(rgb)).toEqual({ width: 320, height: 240, components: 3 });
    const img = toPdfImage(rgb);
    expect(img).toMatchObject({ format: "jpeg", width: 320, height: 240, colorSpace: "DeviceRGB", filter: "DCTDecode", alpha: null });
    expect(img.data.equals(rgb)).toBe(true);
    expect(toPdfImage(jpeg(0xc2, 1)).colorSpace).toBe("DeviceGray"); // progresivo, gris
    expect(() => toPdfImage(jpeg(0xc0, 4))).toThrow(/CMYK/);
    expect(() => toPdfImage(jpeg(0xc3, 3))).toThrow(/no admitido/);
  });

  it("rechaza lo que no es PNG ni JPG", () => {
    expect(() => toPdfImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toThrow(/PNG o JPG/);
    expect(() => toPdfImage(Buffer.from("GIF89a"))).toThrow(ImageError);
  });
});

