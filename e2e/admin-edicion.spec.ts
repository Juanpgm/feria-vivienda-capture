// Editing a postulación against the REAL backend: every field, the photos, the signature and the document number; what
// is missing leads to its place; a validated one is reopened with a warning. The record is created with the test admin
// (test series, never a real consecutive) and deleted at the end; it changes no global setting.
// E2E_USUARIO_ESTADO: session file of an approved account with the role "Usuario", the one that edits (the admin otherwise).
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ESTADO_AUTH, hayEstadoAuth, MENSAJE_SIN_SESION } from "./auth";
import { entradaFoto } from "./ayudas";
import { dibujarFirma } from "./ayudas-envio";
import { autorizar, fotos, llenarIntegrante, llenarTitular } from "./ayudas-postulacion";
import { hojaConFirma, imagenPequena } from "./imagenes";

const ex = { exact: true } as const;
const n = String(Date.now() % 1000).padStart(3, "0");
const DOC = `9990003${n}`;
const DOC_NUEVO = `9990004${n}`;
let id = "";
let admin: APIRequestContext;
const PDF = { name: "soporte.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n") };

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.use({ storageState: process.env.E2E_USUARIO_ESTADO ?? ESTADO_AUTH });
test.beforeAll(async ({ playwright }) => {
  if (!hayEstadoAuth()) throw new Error(MENSAJE_SIN_SESION);
  admin = await playwright.request.newContext({ storageState: ESTADO_AUTH, baseURL: test.info().project.use.baseURL });
});
test.afterAll(async () => {
  if (id) expect((await admin.delete(`/api/postulaciones/${id}`, { data: { motivo: "Registro de prueba e2e" } })).status()).toBe(200);
  await admin.dispose();
});

const guardar = async (page: Page, boton: string) => {
  const r = page.waitForResponse((x) => x.request().method() === "PUT" && x.url().endsWith(`/api/postulaciones/${id}`), { timeout: 60_000 });
  await page.getByRole("button", { name: boton, ...ex }).click();
  expect((await r).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Documentos de la postulación" })).toBeVisible({ timeout: 30_000 });
};
const abierta = async (page: Page, ruta: string) => {
  await page.goto(ruta);
  await page.waitForLoadState("networkidle"); // typing before hydration would be overwritten
};
const cargada = (page: Page, nombre: string) =>
  expect.poll(() => page.getByRole("img", { name: nombre }).evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 30_000 }).toBeGreaterThan(0);

test("a postulación is created without its project data", async ({ browser }) => {
  const contexto = await browser.newContext({ storageState: ESTADO_AUTH, baseURL: test.info().project.use.baseURL });
  const page = await contexto.newPage();
  await page.goto("/postulaciones/nueva");
  const modal = page.getByRole("dialog", { name: "Nueva postulación" });
  await modal.getByLabel("Número de documento", ex).fill(DOC);
  await modal.getByRole("button", { name: "Continuar" }).click();
  await autorizar(page);
  await llenarTitular(page, { nombre: "PRUEBA E2E Edición" });
  await fotos(page);
  await page.getByRole("button", { name: "Siguiente", ...ex }).click();
  await page.getByRole("button", { name: "+ Agregar integrante" }).click();
  await llenarIntegrante(page, 0, { documento: `1100003${n}` });
  await page.getByRole("button", { name: "Siguiente", ...ex }).click();
  await page.getByRole("radio", { name: "Adquisición de vivienda nueva" }).check();
  await page.getByRole("checkbox", { name: /Declaro bajo la gravedad de juramento/ }).check();
  await dibujarFirma(page); // received as drawn: no other button
  const creada = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/api/postulaciones"), { timeout: 60_000 });
  await page.getByRole("button", { name: "Enviar postulación" }).click();
  id = (await (await creada).json()).id;
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  await contexto.close();
});

test("the missing data leads to its field, and a missing document to its place in the list", async ({ page }) => {
  await abierta(page, `/postulaciones?q=${DOC}`);
  await page.getByRole("link", { name: /^Completar lo que falta en PSE-/ }).click();
  await page.waitForURL((u) => u.pathname === `/postulaciones/${id}`);
  await cargada(page, "Firma del solicitante"); // seen on opening the postulación, whatever the tab
  await page.getByRole("link", { name: /^Adjuntar: Documento: / }).first().click();
  await expect(page.getByRole("tab", { name: "Documentos aportados", ...ex })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('li[data-campo^="documentos."]:focus')).toBeVisible({ timeout: 15_000 });
  await page.getByRole("tab", { name: "Datos del postulante", ...ex }).click();
  await page.getByRole("link", { name: "Completar: Nombre de la constructora" }).click();
  await expect(page.getByLabel("Nombre de la constructora", ex)).toBeFocused({ timeout: 20_000 });
});

test("every kind of missing item gets the focus, a household member's inside its dialog", async ({ page }) => {
  const enfocado = (ruta: string) => page.locator(`:is([name="${ruta}"], [data-campo="${ruta}"]):focus`);
  const campos = "nombre_completo tipo_documento numero_documento lugar_expedicion fecha_expedicion fecha_nacimiento lugar_nacimiento genero telefono correo notificacion_electronica direccion codigo_division id_barrio_vereda anios_residencia ocupacion ingreso_mensual caja_compensacion sisben condiciones_especiales".split(" ");
  const miembro = "nombres_apellidos parentesco fecha_nacimiento tipo_documento numero_documento estado_civil ocupacion identidad_genero ingresos condiciones_especiales".split(" ");
  for (const ruta of [...campos.map((c) => `solicitante.${c}`), ...miembro.map((c) => `hogar.integrantes.0.${c}`), "adjuntos.documento_frente", "adjuntos.documento_reverso", "adjuntos.firma", "postulacion.tipo_vivienda", "postulacion.modalidad"]) {
    await page.goto(`/postulaciones/${id}/editar?campo=${ruta}`);
    await expect.soft(enfocado(ruta), ruta).toHaveCount(1, { timeout: 15_000 });
  }
});

test("any field, the photos, the signature and the document number are changed", async ({ page }) => {
  await abierta(page, `/postulaciones/${id}`);
  await page.getByRole("link", { name: "Editar postulación" }).click();
  await page.waitForURL((u) => u.pathname.endsWith("/editar"));
  await page.waitForLoadState("networkidle");
  await cargada(page, "Foto guardada: frente del documento");
  await cargada(page, "Foto guardada: reverso del documento");
  await page.getByLabel("Nombre completo", ex).fill("PRUEBA E2E Corregida");
  await page.getByLabel("Número de documento", ex).fill(DOC_NUEVO);
  await page.getByLabel("Correo electrónico", ex).fill("corregida@correo.com");
  await entradaFoto(page, "frente").setInputFiles(await imagenPequena(page, "otra.jpg", "#2f7d4f"));
  await expect(page.getByText("Esta foto reemplaza a la guardada cuando guarde los cambios.")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Siguiente", ...ex }).click();
  await page.getByRole("button", { name: "Siguiente", ...ex }).click();
  await page.getByLabel("Nombre del proyecto habitacional", ex).fill("Altos de Prueba");
  await page.getByLabel("Nombre de la constructora", ex).fill("Constructora E2E");
  await page.getByText("VIS (vivienda de interés social)", ex).click();
  await page.getByLabel("Valor de la solución de vivienda VIS", ex).fill("150000000");
  await page.getByRole("checkbox", { name: "Ahorro programado" }).check();
  await page.getByLabel("Valor de ahorro programado", ex).fill("5000000");
  await cargada(page, "Firma guardada del solicitante");
  await page.getByRole("button", { name: "Cargar otra firma" }).click();
  await page.getByRole("radio", { name: "Subir archivo de la firma" }).click();
  await page.getByLabel("Archivo de la firma", ex).setInputFiles(await hojaConFirma(page, "image/jpeg"));
  await expect(page.getByText("Firma registrada (archivo).")).toBeVisible({ timeout: 20_000 });
  const antes = await (await page.request.get(`/api/postulaciones/${id}/adjuntos/firma`)).body();
  await guardar(page, "Guardar y continuar");
  const despues = await (await page.request.get(`/api/postulaciones/${id}/adjuntos/firma`)).body();
  expect(despues.equals(antes)).toBe(false);

  await abierta(page, `/postulaciones/${id}`);
  await expect(page.getByText(DOC_NUEVO).first()).toBeVisible();
  await expect(page.getByText("corregida@correo.com")).toBeVisible();
  await expect(page.getByText("Altos de Prueba")).toBeVisible();
  await page.getByRole("tab", { name: "Documentos aportados", ...ex }).click();
  for (const alt of ["Frente del documento de identidad", "Reverso del documento de identidad", "Firma del solicitante"]) await cargada(page, alt);
  const consulta = async (documento: string) => (await page.request.post("/api/postulaciones/consulta", { data: { documento } })).json();
  expect(await consulta(DOC_NUEVO)).toMatchObject({ existe: true });
  expect(await consulta(DOC)).toMatchObject({ existe: false });
});

test("an official validates it with the signature kept in their account", async ({ page }) => {
  await abierta(page, "/cuenta");
  if (await page.getByRole("button", { name: "Cambiar mi firma" }).isVisible()) await page.getByRole("button", { name: "Cambiar mi firma" }).click();
  await dibujarFirma(page);
  await page.getByRole("button", { name: "Guardar firma", ...ex }).click();
  await expect(page.getByText("Firma guardada.", ex)).toBeVisible({ timeout: 30_000 });
  await cargada(page, "Su firma guardada");
  await page.getByLabel("Archivo de su cédula", ex).setInputFiles(await imagenPequena(page, "cedula.jpg"));
  await expect(page.getByText("Cédula guardada.", ex)).toBeVisible({ timeout: 30_000 });
  expect((await page.request.get("/api/cuenta/cedula")).headers()["content-type"]).toBe("image/jpeg");

  // The bucket accepts uploads from the production address only (CORS): from a local one the test forwards the real file.
  if (new URL(page.url()).hostname === "localhost")
    await page.route(/amazonaws\.com/, async (r) => {
      const res = await r.fetch();
      await r.fulfill({ response: res, headers: { ...res.headers(), "access-control-allow-origin": "*" } });
    });
  await abierta(page, `/postulaciones/${id}#documentos`);
  const pendientes = page.locator('li[data-campo^="documentos."]').filter({ hasNot: page.getByRole("img", { name: "Adjunto", ...ex }) }).filter({ hasNotText: "(opcional)" });
  await expect(page.locator('li[data-campo^="documentos."]').first()).toBeVisible({ timeout: 20_000 });
  for (let quedan = await pendientes.count(); quedan > 0; quedan--) {
    await pendientes.first().locator('input[type="file"]').setInputFiles(PDF);
    await expect(pendientes).toHaveCount(quedan - 1, { timeout: 30_000 });
  }
  await abierta(page, `/postulaciones/${id}`);
  await page.getByRole("button", { name: "Validar registro" }).click();
  const d = page.getByRole("dialog", { name: /Validar la postulación PSE-/ });
  await d.getByRole("checkbox", { name: "Confirmo la recepción del paquete de documentación completo del postulante" }).check();
  await d.getByRole("checkbox", { name: "Me hago responsable de la información validada" }).check();
  await d.getByRole("button", { name: "Usar mi firma guardada" }).click();
  await cargada(page, "Su firma");
  await d.getByRole("button", { name: "Confirmar validación" }).click();
  await expect(page.getByText("Válido", ex)).toBeVisible({ timeout: 30_000 });
});

test("a validated one warns, loses its validation and can be corrected again", async ({ page }) => {
  await abierta(page, `/postulaciones/${id}`);
  await page.getByRole("button", { name: "Editar postulación" }).click();
  const aviso = page.getByRole("dialog", { name: "Modificar una postulación validada" });
  await aviso.getByRole("button", { name: "Cancelar" }).click();
  await expect(aviso).toBeHidden();
  await expect(page.getByText("Válido", ex)).toBeVisible();
  await page.getByRole("button", { name: "Editar postulación" }).click();
  await aviso.getByRole("button", { name: "Anular la validación y modificar" }).click();
  await page.waitForURL((u) => u.pathname.endsWith("/editar"), { timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Correo electrónico", ex).fill("otra@correo.com");
  await guardar(page, "Guardar cambios");
  await abierta(page, `/postulaciones/${id}`);
  await expect(page.getByText("otra@correo.com")).toBeVisible();
  await expect(page.getByText("Sin validar", ex)).toBeVisible();
  await expect(page.getByText("Validación anulada para modificar la postulación")).toBeVisible();
  await expect(page.getByRole("button", { name: "Validar registro" })).toBeEnabled(); // nothing is missing: ready to validate again
});
