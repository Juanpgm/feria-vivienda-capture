import { describe, expect, it } from "vitest";
import { detectarFirma } from "./recorte";

const W = 600;
const H = 800;
type Color = [number, number, number];
/** A sheet with uneven light (from `claro` to `sombra`), to draw on. */
function hoja(claro = 220, sombra = 130) {
  const d = new Uint8ClampedArray(W * H * 4).fill(255);
  const punto = (x: number, y: number, [r, g, b]: Color) => d.set([r, g, b], (Math.round(y) * W + Math.round(x)) * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) punto(x, y, Array(3).fill(claro + ((sombra - claro) * (x + y)) / (W + H)) as Color);
  const rect = (x: number, y: number, w: number, h: number, c: Color = [40, 40, 40]) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) punto(x + i, y + j, c);
  };
  /** A wavy stroke of 160 x 60 starting at (x, y). */
  const firma = (x: number, y: number, c: Color = [40, 60, 150]) => {
    for (let i = 0; i <= 1600; i++) {
      const px = x + i / 10;
      const py = y + 30 + Math.sin(i / 60) * 29;
      rect(px, py, 3, 3, c);
    }
  };
  /** Printed lines: small separate marks. */
  const texto = (x: number, y: number, renglones: number, letras = 30) => {
    for (let r = 0; r < renglones; r++) for (let i = 0; i < letras; i++) rect(x + i * 11, y + r * 20, 6, 9);
  };
  return { d, rect, firma, texto };
}
const cerca = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(8);
function espera(d: Uint8ClampedArray, x: number, y: number, ancho = 163, alto = 61) {
  const r = detectarFirma(d, W, H);
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  cerca(r.caja.x, x);
  cerca(r.caja.y, y);
  cerca(r.caja.ancho, ancho);
  cerca(r.caja.alto, alto);
  return r;
}

describe("detectarFirma", () => {
  it("finds a small blue signature on a grey, shadowed sheet and returns only its ink", () => {
    const h = hoja();
    h.firma(380, 650);
    const r = espera(h.d, 380, 650)!;
    expect(r.tinta).toHaveLength(r.caja.ancho * r.caja.alto);
    const llenos = r.tinta.filter((t) => t > 128).length / r.tinta.length;
    expect(llenos).toBeGreaterThan(0.03);
    expect(llenos).toBeLessThan(0.4);
  });

  it("is not misled by printed text, the rule to sign on, a frame or a dark table around the sheet", () => {
    const h = hoja();
    h.rect(0, 0, W, 40, [70, 50, 40]);
    h.rect(0, 0, 40, H, [70, 50, 40]);
    h.texto(100, 100, 6);
    h.rect(90, 560, 420, 2);
    for (const [x, y, w, a] of [[80, 380, 440, 3], [80, 540, 440, 3], [80, 380, 3, 160], [517, 380, 3, 160]]) h.rect(x, y, w, a);
    h.firma(200, 420);
    espera(h.d, 200, 420);
  });

  it("keeps the separate strokes of one signature together", () => {
    const h = hoja();
    h.firma(100, 300);
    h.firma(290, 310);
    espera(h.d, 100, 300, 353, 71);
  });

  it("keeps a whole name written in separate letters, the short and the faint ones included", () => {
    const h = hoja(250, 235);
    // Capitals of 40, small letters of 14 with wide gaps, and a word that the pen barely marked.
    for (const x of [60, 218, 376]) h.rect(x, 300, 3, 40, [30, 40, 90]);
    for (const x of [80, 105, 130, 155, 180]) h.rect(x, 326, 4, 14, [30, 40, 90]);
    for (const x of [238, 263, 288, 313, 338]) {
      h.rect(x, 326, 4, 14, [222, 212, 218]);
      h.rect(x, 330, 4, 3, [170, 160, 175]);
    }
    for (const x of [396, 421, 446]) h.rect(x, 326, 4, 14, [30, 40, 90]);
    espera(h.d, 60, 300, 390, 40);
  });

  it("keeps the faint tail that a poor scan breaks in dashes", () => {
    const h = hoja(250, 245);
    h.firma(150, 300);
    for (let i = 0; i < 12; i++) h.rect(320 + i * 9, 332 + (i % 3), 5, 2, [185, 185, 190]);
    espera(h.d, 150, 300, 274, 61);
  });

  it("accepts a signature that fills the picture and one in red or light ink", () => {
    for (const c of [[190, 30, 40], [120, 130, 170]] as Color[]) {
      const h = hoja(245, 235);
      h.firma(200, 200, c);
      espera(h.d, 200, 200);
    }
  });

  it("refuses a blank sheet, a page of text without a signature and a dark picture", () => {
    expect(detectarFirma(hoja().d, W, H)).toMatchObject({ ok: false });
    const t = hoja();
    t.texto(100, 100, 12);
    expect(detectarFirma(t.d, W, H)).toMatchObject({ ok: false });
    const foto = hoja();
    for (let i = 0; i < 480; i++) foto.rect((i % 20) * 30, Math.floor(i / 20) * 33, 30, 33, [(i * 40) % 160, 60, (i * 23) % 120]);
    expect(detectarFirma(foto.d, W, H)).toMatchObject({ ok: false });
  });
});
