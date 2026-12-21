import type { Worker } from "tesseract.js";
// Browser side of the document reading: both photos go through Tesseract on this device (nothing is sent anywhere) and
// the text is handed to the pure interpreter. The engine, its worker and the Spanish data are served by this app from
// /ocr (copied from tesseract.js, tesseract.js-core and @tesseract.js-data/spa), so the CSP needs no third party.
import { interpretarDocumento, type LecturaDocumento } from "../domain/lecturaDocumento";

/**
 * Tesseract reads the small print of a card only when it is enlarged, gray and with the contrast stretched. The front
 * is read at two sizes: its holograms add words that change with the size, and only what both readings share is kept.
 * Sizes and smoothing were chosen by measuring a real yellow cédula (a loose photo and one cropped to the card): the
 * back reads best with plain enlargement, the front with the smooth one.
 * ponytail: tuned on one document; measure again with more samples (and with the cédula digital) before trusting it further.
 */
type Pasada = readonly [ancho: number, suavizado: ImageSmoothingQuality];
const FRENTE: readonly Pasada[] = [[2400, "high"], [2000, "high"]];
const REVERSO: Pasada = [2400, "low"];

async function preparar(blob: Blob, [ancho, suavizado]: Pasada): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
  try {
    const canvas = document.createElement("canvas");
    canvas.width = ancho;
    canvas.height = Math.max(1, Math.round((bmp.height * ancho) / bmp.width));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("sin canvas");
    ctx.imageSmoothingQuality = suavizado;
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const imagen = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imagen.data;
    const cuenta = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) cuenta[(d[i] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8)]++;
    // Stretch between the 1st and 99th percentiles, so a glare or a shadow does not flatten the text.
    const corte = d.length / 400;
    let min = 0;
    let max = 255;
    for (let n = 0; min < 255 && (n += cuenta[min]) < corte; min++);
    for (let n = 0; max > min + 1 && (n += cuenta[max]) < corte; max--);
    const k = 255 / (max - min);
    for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, (d[i] - min) * k));
    ctx.putImageData(imagen, 0, 0);
    return canvas;
  } finally {
    bmp.close();
  }
}

/** Longest the person waits for a reading before typing the data. */
const LIMITE_MS = 45_000;

/** Reads the document of the person whose number is `numero` from its two photos. Throws when the engine cannot run or takes too long. */
export function leerDocumento(frente: Blob, reverso: Blob, numero: string): Promise<LecturaDocumento> {
  let worker: Worker | undefined;
  let vencida = false;
  let reloj: ReturnType<typeof setTimeout>;
  const limite = new Promise<never>((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new Error("timeout")), LIMITE_MS);
  });
  const lectura = (async () => {
    const [{ createWorker }, municipios] = await Promise.all([import("tesseract.js"), import("@/shared/catalogo/municipios.json").then((m) => m.default)]);
    // A worker file of this origin (not a blob: URL), so `script-src 'self'` covers it.
    worker = await createWorker("spa", 1, { workerPath: "/ocr/worker.min.js", corePath: "/ocr", langPath: "/ocr", workerBlobURL: false });
    if (vencida) void worker.terminate(); // it arrived after the limit: nobody else will stop it
    const motor = worker;
    const leer = async (foto: Blob, pasada: Pasada) => (await motor.recognize(await preparar(foto, pasada))).data.text;
    const frentes: string[] = [];
    for (const pasada of FRENTE) frentes.push(await leer(frente, pasada));
    return interpretarDocumento(frentes, await leer(reverso, REVERSO), numero, municipios);
  })();
  lectura.catch(() => undefined); // a reading abandoned at the limit may still fail later
  return Promise.race([lectura, limite]).finally(() => {
    vencida = true;
    clearTimeout(reloj);
    void worker?.terminate();
  });
}
