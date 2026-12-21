// The signature of the postulación: drawn (finger on a phone included) or taken from a JPG, PNG or PDF, found and framed.
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { dibujarFirma, pad } from "./ayudas-envio";
import { abrir, autorizar, llenarTitular, servidor } from "./ayudas-postulacion";
import { hojaConFirma } from "./imagenes";

const ex = { exact: true } as const;
test.setTimeout(150_000);

async function hastaLaFirma(page: Page) {
  const envios = await servidor(page);
  await abrir(page);
  await autorizar(page);
  await llenarTitular(page);
  await page.getByRole("button", { name: "Siguiente", ...ex }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Grupo familiar" })).toBeVisible();
  await page.getByRole("button", { name: "Siguiente", ...ex }).click();
  await page.getByRole("radio", { name: "Adquisición de vivienda nueva" }).check();
  return envios;
}
const declarar = (page: Page) => page.getByRole("checkbox", { name: /Declaro bajo la gravedad de juramento/ }).check();
const enviar = (page: Page) => page.getByRole("button", { name: "Enviar postulación" }).click();
const adjuntos = (envios: Record<string, unknown>[]) => (envios.at(-1) as { adjuntos: Record<string, string> }).adjuntos;

test("a drawn signature is received without another button, even when the declaration is accepted afterwards", async ({ page }) => {
  const envios = await hastaLaFirma(page);
  await dibujarFirma(page);
  await declarar(page);
  await enviar(page);
  await expect.poll(() => envios.length, { timeout: 20_000 }).toBe(1);
  expect(adjuntos(envios).firma).toMatch(/^data:image\/png;base64,/);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 393, height: 727 }, hasTouch: true, isMobile: true });
  test("signing with the finger right after typing an amount keeps the signature", async ({ page }) => {
    const envios = await hastaLaFirma(page);
    await declarar(page);
    await page.getByRole("checkbox", { name: "Cesantías" }).check();
    // The amount is normalized when the field loses the focus, and drawing with a finger does not take the focus away.
    await page.getByLabel("Valor de cesantías", ex).fill("1.000.000");
    await pad(page).evaluate((el) => el.scrollIntoView({ block: "center" }));
    const c = (await pad(page).boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const toque = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    await toque("touchStart", c.x + c.width * 0.2, c.y + c.height * 0.5);
    for (let i = 1; i <= 20; i++) await toque("touchMove", c.x + c.width * (0.2 + 0.03 * i), c.y + c.height * (0.5 + 0.25 * Math.sin(i)));
    await toque("touchEnd");
    // Not tap(): emulated Chromium swallows the first tap after a drag, on a bare page too.
    await enviar(page);
    await expect.poll(() => envios.length, { timeout: 20_000 }).toBe(1);
    expect(adjuntos(envios).firma).toMatch(/^data:image\/png;base64,/);
  });
});

test("a signature in a photo, a PNG or a PDF is found on the sheet, cropped and framed", async ({ page }) => {
  const envios = await hastaLaFirma(page);
  await declarar(page);
  await page.getByRole("radio", { name: "Subir archivo de la firma" }).click();
  const archivo = page.getByLabel("Archivo de la firma");
  const registrada = page.getByText("Firma registrada (archivo).", ex);

  // Not a picture nor a PDF, and an empty sheet: explained, nothing stored.
  await archivo.setInputFiles({ name: "firma.pdf", mimeType: "application/pdf", buffer: Buffer.from("no soy un pdf") });
  await expect(page.getByText("No se pudo leer el archivo.", { exact: false })).toBeVisible();
  await archivo.setInputFiles(await hojaConFirma(page, "image/png", { firma: false }));
  await expect(page.getByText("No encontramos una firma en el archivo.", { exact: false })).toBeVisible();

  const jpg = await hojaConFirma(page, "image/jpeg");
  const doc = await PDFDocument.create();
  const imagen = await doc.embedJpg(jpg.buffer);
  doc.addPage([400, 200]).drawText("Primera hoja, sin firma", { x: 20, y: 100, size: 9 });
  doc.addPage([imagen.width / 2, imagen.height / 2]).drawImage(imagen, { x: 0, y: 0, width: imagen.width / 2, height: imagen.height / 2 });
  const pdf = { name: "firma.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };

  for (const f of [jpg, await hojaConFirma(page, "image/png"), pdf]) {
    await archivo.setInputFiles(f);
    await expect(registrada).toBeVisible({ timeout: 30_000 });
    // Framed: the ink fills most of the 2:1 frame, on a clean white background, whatever the sheet looked like.
    const m = await page.getByAltText("Firma del solicitante").evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let x0 = c.width, x1 = 0, y0 = c.height, y1 = 0, tinta = 0, blanco = 0;
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        const v = d[(y * c.width + x) * 4];
        if (v > 250) blanco++;
        if (v < 128) { tinta++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      }
      const n = c.width * c.height;
      return { razon: c.width / c.height, llena: Math.max((x1 - x0) / c.width, (y1 - y0) / c.height), tinta: tinta / n, blanco: blanco / n };
    });
    expect(m.razon, f.name).toBeCloseTo(2, 1);
    expect(m.llena, f.name).toBeGreaterThan(0.7);
    expect(m.tinta, f.name).toBeGreaterThan(0.005);
    expect(m.blanco, f.name).toBeGreaterThan(0.7);
    if (f !== pdf) {
      await page.getByRole("button", { name: "Firmar de nuevo" }).click();
      await page.getByRole("radio", { name: "Subir archivo de la firma" }).click();
    }
  }
  await enviar(page);
  await expect.poll(() => envios.length, { timeout: 20_000 }).toBe(1);
  expect(adjuntos(envios).firma).toMatch(/^data:image\/(png|jpeg);base64,/);
});
