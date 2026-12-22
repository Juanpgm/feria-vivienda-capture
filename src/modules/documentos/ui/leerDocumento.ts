import type { Worker } from "tesseract.js";
// Browser side of the document reading: both photos go through Tesseract on this device (nothing is sent anywhere) and
// what each reading says is handed to the pure interpreter, which combines them. The engine, its worker and the Spanish
// data are served by this app from /ocr (copied from tesseract.js, tesseract.js-core and @tesseract.js-data/spa), so the
// CSP needs no third party.
import { analizarTarjeta, type Rect } from "../domain/detectarTarjeta";
import { etiquetasLeidas, inclinacion, interpretarDocumento, type LecturaDocumento, type Palabra, type Pasada } from "../domain/lecturaDocumento";

/**
 * No single treatment reads every photo: a blurred, shaded or low-resolution one is read wrong in different places by
 * each. These were chosen by measuring real photos (the three kinds of card) and worse versions of them.
 * `parejo` evens out the light first (shadows, glares). `franjas` reads the card in horizontal strips, which finds the
 * lines a noisy background hides from the engine. Three more treatments were tried and added almost nothing.
 * `modo` is Tesseract's page segmentation: 6 one block, 11 loose text.
 */
type Receta = { ancho: number; modo: "6" | "11"; parejo?: boolean; franjas?: boolean };
const RECETAS: readonly Receta[] = [
  { ancho: 1600, modo: "6", parejo: true },
  { ancho: 1600, modo: "11" },
  { ancho: 1600, modo: "11", parejo: true },
  { ancho: 1200, modo: "6", parejo: true, franjas: true },
];
/** Height of a strip, as a share of the width of the card: two printed lines. */
const FRANJA = 0.12;

/** What part of the photo is read, and turned how much (radians, clockwise). */
type Encuadre = { recorte: Rect; giro: number };

function lienzo(ancho: number, alto: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(ancho));
  canvas.height = Math.max(1, Math.round(alto));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("sin canvas");
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
}

/** Where the card is in the photo: read enlarged, its small print is worth far more than the table around it. */
function buscarTarjeta(foto: ImageBitmap): Rect {
  const entera = { x: 0, y: 0, w: foto.width, h: foto.height };
  const f = 320 / Math.max(foto.width, foto.height);
  const { canvas, ctx } = lienzo(foto.width * f, foto.height * f);
  const { width: w, height: h } = canvas;
  ctx.drawImage(foto, 0, 0, w, h);
  const ancho = Math.min(w, h * 1.586) * 0.9;
  const a = analizarTarjeta(ctx.getImageData(0, 0, w, h).data, w, h, { x: (w - ancho) / 2, y: (h - ancho / 1.586) / 2, w: ancho, h: ancho / 1.586 });
  if (!("rect" in a)) return entera;
  const m = Math.max(a.rect.w, a.rect.h) * 0.04;
  const [x, y] = [Math.max(0, a.rect.x - m), Math.max(0, a.rect.y - m)];
  return { x: x / f, y: y / f, w: (Math.min(w, a.rect.x + a.rect.w + m) - x) / f, h: (Math.min(h, a.rect.y + a.rect.h + m) - y) / f };
}

/** Mean of the square around each point, sides cut at the border: the light there. Two running sums, any radius. */
function promedioLocal(g: Float32Array, w: number, h: number, radio: number): Float32Array {
  const pasar = (de: Float32Array, n: number, m: number, paso: number, salto: number) => {
    const a = new Float32Array(de.length);
    for (let j = 0; j < m; j++) {
      const o = j * salto;
      let suma = 0;
      let cuantos = 0;
      for (let i = -radio; i < n; i++) {
        if (i + radio < n) {
          suma += de[o + (i + radio) * paso];
          cuantos++;
        }
        if (i > radio) {
          suma -= de[o + (i - radio - 1) * paso];
          cuantos--;
        }
        if (i >= 0) a[o + i * paso] = suma / cuantos;
      }
    }
    return a;
  };
  return pasar(pasar(g, w, h, 1, w), h, w, w, 1);
}

/** The card as the engine reads it best: enlarged, gray, straight and with the contrast stretched. */
function preparar(foto: ImageBitmap, { recorte: r, giro }: Encuadre, { ancho, parejo }: Receta): HTMLCanvasElement {
  const deLado = Math.abs(Math.sin(giro)) > 0.7;
  const f = ancho / (deLado ? r.h : r.w);
  const { canvas, ctx } = lienzo(ancho, (deLado ? r.w : r.h) * f);
  ctx.fillStyle = "#808080"; // the corners a turn leaves empty
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(giro);
  ctx.drawImage(foto, r.x, r.y, r.w, r.h, (-r.w * f) / 2, (-r.h * f) / 2, r.w * f, r.h * f);
  const imagen = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imagen.data;
  const g = new Float32Array(canvas.width * canvas.height);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  if (parejo) {
    const radio = Math.round(canvas.width / 12);
    const luz = promedioLocal(promedioLocal(g, canvas.width, canvas.height, radio), canvas.width, canvas.height, radio);
    for (let i = 0; i < g.length; i++) g[i] = Math.min(255, (200 * g[i]) / (luz[i] + 4));
  }
  // Stretch between the 1st and 99th percentiles, so a glare or a stain does not flatten the text.
  const cuenta = new Uint32Array(256);
  for (const v of g) cuenta[v | 0]++;
  const corte = g.length / 100;
  let min = 0;
  let max = 255;
  for (let n = 0; min < 255 && (n += cuenta[min]) < corte; min++);
  for (let n = 0; max > min + 1 && (n += cuenta[max]) < corte; max--);
  for (let i = 0; i < g.length; i++) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = ((g[i] - min) * 255) / (max - min);
  ctx.putImageData(imagen, 0, 0);
  return canvas;
}

async function reconocer(motor: Worker, imagen: HTMLCanvasElement, { modo, franjas }: Receta): Promise<Pasada> {
  await motor.setParameters({ tessedit_pageseg_mode: modo as never });
  const w = imagen.width;
  const leer = async (parte: HTMLCanvasElement, bajo: number): Promise<Palabra[][]> => {
    const { data } = await motor.recognize(parte, {}, { blocks: true, text: false });
    const lineas = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
    return lineas.map((l) => l.words.map((p) => ({ texto: p.text, confianza: p.confidence, x0: p.bbox.x0 / w, x1: p.bbox.x1 / w, y0: (p.bbox.y0 + bajo) / w, y1: (p.bbox.y1 + bajo) / w })));
  };
  if (!franjas) return leer(imagen, 0);
  const lineas: Palabra[][] = [];
  const alto = FRANJA * w;
  for (let y = 0; y < imagen.height; y += alto) {
    const arriba = Math.round(y);
    const abajo = Math.min(imagen.height, Math.round(y + alto));
    if (abajo - arriba < alto / 4) continue;
    const { canvas, ctx } = lienzo(w, abajo - arriba);
    ctx.drawImage(imagen, 0, -arriba);
    lineas.push(...(await leer(canvas, arriba)));
  }
  return lineas;
}

const GRADO = Math.PI / 180;
/** Labels that make sure the photo is the right way up. */
const ETIQUETAS_CLARAS = 3;

/** Finds the card, puts it the right way up and straightens it. `pasada`: what was read on the way, if it still counts. */
async function encuadrar(motor: Worker, foto: ImageBitmap): Promise<Encuadre & { pasada?: Pasada }> {
  const recorte = buscarTarjeta(foto);
  let mejor = { giro: 0, etiquetas: -1, pasada: [] as Pasada };
  // A card on its side makes a tall picture; a wide one can only be upside down.
  for (const grados of recorte.h > recorte.w ? [0, 90, 270] : [0, 180]) {
    const pasada = await reconocer(motor, preparar(foto, { recorte, giro: grados * GRADO }, RECETAS[0]), RECETAS[0]);
    const etiquetas = etiquetasLeidas(pasada);
    if (etiquetas > mejor.etiquetas) mejor = { giro: grados * GRADO, etiquetas, pasada };
    if (etiquetas >= ETIQUETAS_CLARAS) break;
  }
  const chueca = inclinacion(mejor.pasada);
  if (Math.abs(chueca) < GRADO || Math.abs(chueca) > 20 * GRADO) return { recorte, giro: mejor.giro, pasada: mejor.pasada };
  return { recorte, giro: mejor.giro - chueca };
}

/** Longest the person waits for a reading before typing what is missing. */
const LIMITE_MS = 45_000;
const CAMPOS = ["tipo_documento", "nombre_completo", "fecha_nacimiento", "fecha_expedicion", "lugar_expedicion"] as const;
const completa = (l: LecturaDocumento) => l.coincide && CAMPOS.every((c) => l[c]);

/**
 * Reads the document of the person whose number is `numero` from its two photos: one treatment after another until
 * nothing is missing and one more reading confirms it. Past the limit it gives what it has. Throws when the engine
 * cannot run or nothing was read in time.
 */
export async function leerDocumento(frente: Blob, reverso: Blob, numero: string): Promise<LecturaDocumento> {
  const motores: Worker[] = [];
  let vencida = false;
  let reloj: ReturnType<typeof setTimeout>;
  let hasta: LecturaDocumento | undefined;
  const limite = new Promise<LecturaDocumento>((resolver, rechazar) => {
    reloj = setTimeout(() => (hasta ? resolver(hasta) : rechazar(new Error("timeout"))), LIMITE_MS);
  });
  const lectura = (async () => {
    const [{ createWorker }, municipios] = await Promise.all([import("tesseract.js"), import("@/shared/catalogo/municipios.json").then((m) => m.default)]);
    // One engine per photo, so both are read at the same time.
    const lados = await Promise.all(
      [frente, reverso].map(async (blob) => {
        // A worker file of this origin (not a blob: URL), so `script-src 'self'` covers it.
        const motor = await createWorker("spa", 1, { workerPath: "/ocr/worker.min.js", corePath: "/ocr", langPath: "/ocr", workerBlobURL: false });
        motores.push(motor);
        if (vencida) void motor.terminate(); // it arrived after the limit: nobody else will stop it
        const foto = await createImageBitmap(blob, { imageOrientation: "from-image" });
        return { motor, foto, encuadre: await encuadrar(motor, foto), pasadas: [] as Pasada[] };
      }),
    );
    for (const [i, receta] of RECETAS.entries()) {
      await Promise.all(
        lados.map(async ({ motor, foto, encuadre, pasadas }) => {
          pasadas.push((i === 0 && encuadre.pasada) || (await reconocer(motor, preparar(foto, encuadre, receta), receta)));
        }),
      );
      const antes = hasta;
      hasta = interpretarDocumento(lados[0].pasadas, lados[1].pasadas, numero, municipios);
      if (antes && completa(antes) && CAMPOS.every((c) => antes[c] === hasta?.[c])) break;
    }
    return hasta!;
  })();
  lectura.catch(() => undefined); // a reading abandoned at the limit may still fail later
  return Promise.race([lectura, limite]).finally(() => {
    vencida = true;
    clearTimeout(reloj);
    for (const motor of motores) void motor.terminate();
  });
}
