// File chosen by the person (JPG, PNG or PDF) -> the signature in it, cropped and framed, as a data URL that fits the
// signature size cap. Everything happens on the device; the server checks the resulting image again.
import { COLOR_FONDO, COLOR_TINTA, elegirExportacion, LIENZO_ALTO, LIENZO_ANCHO } from "../domain/lienzo";
import { detectarFirma, SIN_FIRMA, type FirmaDetectada } from "../domain/recorte";

export class ErrorFirma extends Error {}

/** Files the browser offers to choose. */
export const TIPOS_ARCHIVO_FIRMA = "image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf";
const MAX_BYTES = 25 * 1024 * 1024;
/** Working size of a sheet: enough for a thin stroke on a full page, light enough for a phone. */
const LADO = 1600;
/** Pages of a PDF that are looked at. */
const MAX_PAGINAS = 10;
/** White margin around the signature, as a share of the frame. */
const MARGEN = 0.08;

const ILEGIBLE = "No se pudo leer el archivo. Suba una imagen JPG o PNG, o un PDF sin contraseña.";

function lienzo(ancho: number, alto: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(ancho));
  c.height = Math.max(1, Math.round(alto));
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new ErrorFirma(ILEGIBLE);
  ctx.fillStyle = COLOR_FONDO; // a transparent PNG is read on white
  ctx.fillRect(0, 0, c.width, c.height);
  return { c, ctx };
}

const buscar = ({ c, ctx }: ReturnType<typeof lienzo>) => detectarFirma(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);

async function enImagen(archivo: Blob) {
  const img = await createImageBitmap(archivo);
  const escala = Math.min(1, LADO / Math.max(img.width, img.height));
  const hoja = lienzo(img.width * escala, img.height * escala);
  hoja.ctx.imageSmoothingQuality = "high";
  hoja.ctx.drawImage(img, 0, 0, hoja.c.width, hoja.c.height);
  img.close();
  return buscar(hoja);
}

/** The largest signature among the pages of the PDF. The PDF engine is only downloaded when a PDF is chosen. */
async function enPdf(datos: Uint8Array) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // public/pdfjs: worker and image decoders copied from pdfjs-dist (npm run copiar:pdfjs after upgrading it).
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
  const tarea = pdfjs.getDocument({ data: datos, wasmUrl: "/pdfjs/" });
  try {
    const doc = await tarea.promise;
    let mejor: ReturnType<typeof detectarFirma> = { ok: false, mensaje: SIN_FIRMA };
    for (let i = 1; i <= Math.min(doc.numPages, MAX_PAGINAS); i++) {
      const pagina = await doc.getPage(i);
      const base = pagina.getViewport({ scale: 1 });
      const viewport = pagina.getViewport({ scale: LADO / Math.max(base.width, base.height) });
      const hoja = lienzo(viewport.width, viewport.height);
      await pagina.render({ canvas: hoja.c, canvasContext: hoja.ctx, viewport }).promise;
      const r = buscar(hoja);
      if (r.ok && (!mejor.ok || r.caja.ancho * r.caja.alto > mejor.caja.ancho * mejor.caja.alto)) mejor = r;
    }
    return mejor;
  } finally {
    await tarea.destroy();
  }
}

/** The ink of the signature on a clean white frame with the proportions of the signature pad, centred. */
function encuadrar({ caja, tinta }: FirmaDetectada): string {
  const { c: recorte, ctx } = lienzo(caja.ancho, caja.alto);
  const pixeles = ctx.createImageData(caja.ancho, caja.alto);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(COLOR_TINTA.slice(i, i + 2), 16));
  for (let i = 0; i < tinta.length; i++) pixeles.data.set([r, g, b, tinta[i]], i * 4);
  ctx.putImageData(pixeles, 0, 0);
  const url = elegirExportacion((e) => {
    const marco = lienzo(LIENZO_ANCHO * e.escala, LIENZO_ALTO * e.escala);
    const escala = Math.min((marco.c.width * (1 - 2 * MARGEN)) / caja.ancho, (marco.c.height * (1 - 2 * MARGEN)) / caja.alto);
    const w = caja.ancho * escala;
    const h = caja.alto * escala;
    marco.ctx.imageSmoothingQuality = "high";
    marco.ctx.drawImage(recorte, (marco.c.width - w) / 2, (marco.c.height - h) / 2, w, h);
    return marco.c.toDataURL(e.mime, e.calidad);
  });
  if (!url) throw new ErrorFirma("La firma quedó demasiado pesada. Intente con otra foto.");
  return url;
}

/** Throws ErrorFirma with a message for the person when there is no usable signature in the file. */
export async function leerFirma(archivo: File): Promise<string> {
  if (archivo.size > MAX_BYTES) throw new ErrorFirma("El archivo es demasiado pesado (máximo 25 MB).");
  let r: ReturnType<typeof detectarFirma>;
  try {
    // The content decides, not the name nor the declared type.
    const cabecera = new Uint8Array(await archivo.slice(0, 1024).arrayBuffer());
    const esPdf = new TextDecoder("latin1").decode(cabecera).includes("%PDF-");
    r = esPdf ? await enPdf(new Uint8Array(await archivo.arrayBuffer())) : await enImagen(archivo);
  } catch {
    throw new ErrorFirma(ILEGIBLE);
  }
  if (!r.ok) throw new ErrorFirma(r.mensaje);
  return encuadrar(r);
}
