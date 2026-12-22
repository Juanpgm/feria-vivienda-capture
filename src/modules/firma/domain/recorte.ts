// Finds a handwritten signature in the picture of a sheet of paper and cuts it out (pure: RGBA pixels in, ink mask out).
// The paper may be grey, shadowed or lie on a dark table, the ink of any colour, the sheet may carry printed text.
//   1. ink = clearly darker than the paper AROUND it (never a fixed threshold);
//   2. ink is grouped in connected strokes; rules, frames, solid blocks and specks are discarded;
//   3. the largest stroke group is the signature, plus the strokes next to it.
// ponytail: geometry, not handwriting recognition. A logo larger than the signature wins; the person sees the result
// before sending and can choose another file. Move to a trained detector if that turns out to be common.

export type Caja = { x: number; y: number; ancho: number; alto: number };
/** `tinta`: opacity of the ink (0-255) of each pixel of `caja`, nothing else of the sheet. */
export type FirmaDetectada = { ok: true; caja: Caja; tinta: Uint8ClampedArray };

export const SIN_FIRMA = "No encontramos una firma en el archivo. Use una foto o un escaneo donde la firma se vea completa y nítida.";
export const NO_ES_FIRMA = "El archivo no parece una firma. Debe ser la firma en tinta sobre una hoja clara.";

/** How much darker than the paper a pixel must be to be ink (share of the paper's brightness). */
const CONTRASTE = 0.2;
/** Softer ink that still belongs to a stroke, when some of the stroke reaches CONTRASTE (a pen that barely marked). */
const CONTRASTE_SUAVE = 0.08;
/** Paper is the lightest thing in the picture: darker zones (the table) hold no ink. */
const PAPEL_MIN = 0.45;
/** Brightness (0-255) of the darkest sheet accepted: below it there is no paper in the picture. */
const CLARO_MIN = 100;
/** More ink than this is a photo of something else. */
const TINTA_MAX = 0.35;

type Trazo = { x0: number; y0: number; x1: number; y1: number; area: number; fuerte: number; borde: boolean };
const w = (t: Trazo) => t.x1 - t.x0 + 1;
const h = (t: Trazo) => t.y1 - t.y0 + 1;

/** Brightness of the paper around each point: the light tone (80th percentile) of a grid of blocks, interpolated. */
function papel(v: Uint8Array, ancho: number, alto: number) {
  const lado = Math.max(8, Math.round(Math.max(ancho, alto) / 36));
  const cols = Math.ceil(ancho / lado);
  const filas = Math.ceil(alto / lado);
  const malla = new Float32Array(cols * filas);
  const histo = new Uint32Array(256);
  for (let f = 0; f < filas; f++)
    for (let c = 0; c < cols; c++) {
      histo.fill(0);
      let n = 0;
      for (let y = f * lado; y < Math.min(alto, (f + 1) * lado); y++)
        for (let x = c * lado; x < Math.min(ancho, (c + 1) * lado); x++, n++) histo[v[y * ancho + x]]++;
      let resto = n * 0.2;
      let nivel = 255;
      while (nivel > 0 && (resto -= histo[nivel]) > 0) nivel--;
      malla[f * cols + c] = nivel;
    }
  const claro = [...malla].sort((a, b) => a - b)[Math.floor(malla.length * 0.95)];
  const en = (f: number, c: number) => malla[Math.min(filas - 1, Math.max(0, f)) * cols + Math.min(cols - 1, Math.max(0, c))];
  return {
    claro,
    de(x: number, y: number) {
      const cx = x / lado - 0.5;
      const cy = y / lado - 0.5;
      const c = Math.floor(cx);
      const f = Math.floor(cy);
      const dx = cx - c;
      const dy = cy - f;
      return (en(f, c) * (1 - dx) + en(f, c + 1) * dx) * (1 - dy) + (en(f + 1, c) * (1 - dx) + en(f + 1, c + 1) * dx) * dy;
    },
  };
}

export function detectarFirma(rgba: ArrayLike<number>, ancho: number, alto: number): FirmaDetectada | { ok: false; mensaje: string } {
  const n = ancho * alto;
  // The darkest channel: ink of any colour (blue, red) is dark in at least one of them.
  const v = new Uint8Array(n);
  for (let i = 0; i < n; i++) v[i] = Math.min(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
  const fondo = papel(v, ancho, alto);

  if (fondo.claro < CLARO_MIN) return { ok: false, mensaje: NO_ES_FIRMA };

  // Darkness of each pixel relative to its paper (0-255), and the ink it makes.
  const oscuro = new Uint8Array(n);
  let total = 0;
  for (let y = 0; y < alto; y++)
    for (let x = 0; x < ancho; x++) {
      const p = fondo.de(x, y);
      const i = y * ancho + x;
      if (p < fondo.claro * PAPEL_MIN || p < 60) continue;
      oscuro[i] = Math.max(0, Math.round(((p - v[i]) / p) * 255));
      if (oscuro[i] > CONTRASTE * 255) total++;
    }
  if (total > n * TINTA_MAX) return { ok: false, mensaje: NO_ES_FIRMA };

  // Connected strokes (8 neighbours), each pixel labelled with its stroke + 1.
  const etiqueta = new Int32Array(n);
  const trazos: Trazo[] = [];
  const pila: number[] = [];
  for (let i0 = 0; i0 < n; i0++) {
    if (etiqueta[i0] || oscuro[i0] <= CONTRASTE_SUAVE * 255) continue;
    const t: Trazo = { x0: ancho, y0: alto, x1: 0, y1: 0, area: 0, fuerte: 0, borde: false };
    trazos.push(t);
    etiqueta[i0] = trazos.length;
    pila.push(i0);
    while (pila.length) {
      const i = pila.pop()!;
      const x = i % ancho;
      const y = (i - x) / ancho;
      t.area++;
      if (oscuro[i] > CONTRASTE * 255) t.fuerte++;
      if (x < t.x0) t.x0 = x;
      if (x > t.x1) t.x1 = x;
      if (y < t.y0) t.y0 = y;
      if (y > t.y1) t.y1 = y;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(alto - 1, y + 1); yy++)
        for (let xx = Math.max(0, x - 1); xx <= Math.min(ancho - 1, x + 1); xx++) {
          const j = yy * ancho + xx;
          if (!etiqueta[j] && oscuro[j] > CONTRASTE_SUAVE * 255) {
            etiqueta[j] = trazos.length;
            pila.push(j);
          }
        }
    }
    t.borde = t.x0 === 0 || t.y0 === 0 || t.x1 === ancho - 1 || t.y1 === alto - 1;
  }

  // Frames and sheet edges keep their ink on the border of their box; a signature does not.
  const orilla = new Uint32Array(trazos.length);
  for (let i = 0; i < n; i++) {
    const k = etiqueta[i] - 1;
    if (k < 0) continue;
    const t = trazos[k];
    const x = i % ancho;
    const y = (i - x) / ancho;
    const mx = Math.max(3, w(t) * 0.05);
    const my = Math.max(3, h(t) * 0.05);
    if (x - t.x0 < mx || t.x1 - x < mx || y - t.y0 < my || t.y1 - y < my) orilla[k]++;
  }
  const mayor = Math.max(ancho, alto);
  const sirve = trazos.map((t, k) => {
    const largo = Math.max(w(t), h(t));
    const corto = Math.min(w(t), h(t));
    if (largo < mayor * 0.005 || t.area < 6) return false; // speck
    if (t.fuerte < 3) return false; // shadow, or the other side of the sheet showing through
    if (largo > mayor * 0.05 && corto * 12 < largo) return false; // rule to sign on, fold, edge
    if (largo > mayor * 0.1 && orilla[k] > t.area * 0.85) return false; // frame of a form, corner of the sheet
    if (corto > mayor * 0.03 && t.area > w(t) * h(t) * 0.6) return false; // solid block
    return true;
  });

  // The signature: the largest stroke. One that touches the edge of the picture only when nothing else is of its size.
  const tamano = (t: Trazo) => w(t) * h(t) * (t.borde ? 0.25 : 1);
  let semilla = -1;
  trazos.forEach((t, k) => {
    if (sirve[k] && (semilla < 0 || tamano(t) > tamano(trazos[semilla]))) semilla = k;
  });
  if (semilla < 0 || Math.max(w(trazos[semilla]), h(trazos[semilla])) < Math.max(12, mayor * 0.012)) return { ok: false, mensaje: SIN_FIRMA };
  // Many marks of the same height as the largest one: a page of text without a signature.
  const altura = h(trazos[semilla]);
  if (trazos.filter((t, k) => sirve[k] && h(t) > altura * 0.5).length > 60) return { ok: false, mensaje: SIN_FIRMA };

  // Its other strokes: next to it on the same line, whatever their height (a name in separate letters, a tail broken in
  // dashes): to print a label beside the signature is better than to lose part of it. Or inside its box (dots, accents).
  const caja = { ...trazos[semilla] };
  const parte = new Uint8Array(trazos.length);
  parte[semilla] = 1;
  for (let cambio = true; cambio; ) {
    cambio = false;
    trazos.forEach((t, k) => {
      if (parte[k] || !sirve[k]) return;
      const gx = Math.max(0, t.x0 - caja.x1, caja.x0 - t.x1);
      const gy = Math.max(0, t.y0 - caja.y1, caja.y0 - t.y1);
      const seguida = gx < altura && gy < (h(t) > altura * 0.3 ? altura * 0.25 : 1);
      if (!seguida && !(gx <= altura * 0.1 && gy <= altura * 0.1)) return;
      parte[k] = 1;
      cambio = true;
      caja.x0 = Math.min(caja.x0, t.x0);
      caja.y0 = Math.min(caja.y0, t.y0);
      caja.x1 = Math.max(caja.x1, t.x1);
      caja.y1 = Math.max(caja.y1, t.y1);
    });
  }

  // Strokes leave most of their box in white; blocks of a picture do not.
  const area = trazos.reduce((a, t, k) => a + (parte[k] ? t.area : 0), 0);
  if (area > w(caja) * h(caja) * 0.45) return { ok: false, mensaje: NO_ES_FIRMA };

  // One pixel of margin keeps the soft edge of the strokes. Opacity relative to the darkest ink of this signature.
  const r: Caja = { x: Math.max(0, caja.x0 - 1), y: Math.max(0, caja.y0 - 1), ancho: 0, alto: 0 };
  r.ancho = Math.min(ancho - 1, caja.x1 + 1) - r.x + 1;
  r.alto = Math.min(alto - 1, caja.y1 + 1) - r.y + 1;
  const niveles: number[] = [];
  for (let i = 0; i < n; i++) if (etiqueta[i] && parte[etiqueta[i] - 1]) niveles.push(oscuro[i]);
  niveles.sort((a, b) => a - b);
  const pleno = niveles[Math.floor(niveles.length * 0.7)];
  const tinta = new Uint8ClampedArray(r.ancho * r.alto);
  for (let y = 0; y < r.alto; y++)
    for (let x = 0; x < r.ancho; x++) {
      const gx = r.x + x;
      const gy = r.y + y;
      let propio = false;
      for (let yy = Math.max(0, gy - 1); yy <= Math.min(alto - 1, gy + 1) && !propio; yy++)
        for (let xx = Math.max(0, gx - 1); xx <= Math.min(ancho - 1, gx + 1) && !propio; xx++) propio = parte[etiqueta[yy * ancho + xx] - 1] === 1;
      if (propio) tinta[y * r.ancho + x] = ((oscuro[gy * ancho + gx] - 20) / (pleno - 20)) * 255;
    }
  return { ok: true, caja: r, tinta };
}
