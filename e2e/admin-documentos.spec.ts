// Documents of a postulación (Resolución 386) against the REAL backend and the REAL S3 bucket (authorized 2026-12-20).
// Everything it creates is test data: the postulación is made with the test account (series PSE-02xxxx, `prueba: true`,
// document 99900001xx, name "PRUEBA E2E") and the convocatoria is named "PRUEBA E2E" and withdrawn at the end.
// Deleting the postulación from the app also deletes its files in S3.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { ESTADO_AUTH, hayEstadoAuth, MENSAJE_SIN_SESION } from "./auth";
import { dibujarFirma } from "./ayudas-envio";
import { autorizar, fotos, llenarIntegrante, llenarTitular } from "./ayudas-postulacion";

const ex = { exact: true } as const;
// Four digits of the clock: a rerun on a database that still holds earlier test postulaciones must not collide with them.
const SUFIJO = String(Date.now() % 10_000).padStart(4, "0");
const DOC = `999000${SUFIJO}`;
const MIEMBRO = `110000${SUFIJO}`;
const CONVOCATORIA = "PRUEBA E2E documentos";
const dia = (desplazo: number) => new Date(Date.now() - 5 * 3_600_000 + desplazo * 86_400_000).toISOString().slice(0, 10);
let detalle = "";
let id = "";

test.describe.configure({ mode: "serial" });
test.beforeAll(() => {
  if (!hayEstadoAuth()) throw new Error(MENSAJE_SIN_SESION);
});
// Whatever happens, no convocatoria is left behind: production must keep asking for no documents.
test.afterAll(async ({ browser }) => {
  const contexto = await browser.newContext({ storageState: ESTADO_AUTH, baseURL: test.info().project.use.baseURL });
  const r = await contexto.request.put("/api/postulaciones/convocatoria", { data: { convocatoria: null } });
  await contexto.close();
  expect(r.status(), "the test convocatoria must be withdrawn").toBe(200);
});

async function pdf(texto: string) {
  const d = await PDFDocument.create();
  d.addPage([400, 200]).drawText(`PRUEBA E2E - ${texto}`, { x: 20, y: 100, size: 14 });
  return { name: `prueba-e2e-${texto}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(await d.save()) };
}
const fila = (page: Page, etiqueta: string | RegExp) => page.locator("li").filter({ has: page.locator('input[type="file"]') }).filter({ hasText: etiqueta });
const adjuntar = async (f: Locator, nombre: string) => f.locator('input[type="file"]').setInputFiles(await pdf(nombre));
// The state of a requirement is its icon (green check, red cross), named by the state.
const estado = (f: Locator, texto: string) => expect(f.getByRole("img", { name: texto, ...ex })).toBeVisible({ timeout: 40_000 });
const pestana = (page: Page, nombre: "Datos del postulante" | "Documentos aportados") => page.getByRole("tab", { name: nombre, ...ex });
const abrirDocumentos = (page: Page) => pestana(page, "Documentos aportados").click();

test("an admin sets the convocatoria that asks for documents", async ({ page }) => {
  await page.goto("/admin/postulaciones");
  const nombre = page.getByLabel("Nombre de la convocatoria", ex);
  // Never overwrite a real convocatoria.
  expect(["", CONVOCATORIA], "a convocatoria that is not of this test is active: stop").toContain(await nombre.inputValue());
  await page.waitForLoadState("networkidle");
  await nombre.fill(CONVOCATORIA);
  await page.getByLabel("Fecha de expedición (opcional)", ex).fill(dia(-30));
  await page.getByLabel("Fecha de apertura", ex).fill(dia(-20));
  await page.getByLabel("Fecha de cierre", ex).fill(dia(10));
  await page.getByLabel("Lista de documentos exigidos").selectOption("vivienda_nueva_damnificados");
  // Demanding the documents is opt-in; this run checks the demanding mode.
  await page.getByRole("checkbox", { name: /Exigir los documentos para validar/ }).check();
  await page.getByRole("button", { name: "Guardar convocatoria" }).click();
  await expect(page.getByText("Convocatoria guardada.", ex)).toBeVisible({ timeout: 20_000 });
});

test("the checklist adapts to the household: minimum documents plus the supports of what each person declares", async ({ page }) => {
  await page.goto("/postulaciones/nueva");
  const modal = page.getByRole("dialog", { name: "Nueva postulación" });
  await modal.getByLabel("Número de documento", ex).fill(DOC);
  await modal.getByRole("button", { name: "Continuar" }).click();
  await autorizar(page);
  await llenarTitular(page, { nombre: "PRUEBA E2E Documentos", condiciones: ["Persona vinculada al sector de la salud"] });
  await fotos(page);
  await page.getByRole("button", { name: "Siguiente", ...ex }).click();
  await page.getByRole("button", { name: "+ Agregar integrante" }).click();
  await llenarIntegrante(page, 0, { documento: MIEMBRO, condiciones: ["Persona con discapacidad"] });
  await page.getByRole("button", { name: "Siguiente", ...ex }).click();
  await page.getByRole("radio", { name: "Adquisición de vivienda nueva" }).check();
  await page.getByRole("checkbox", { name: /Declaro bajo la gravedad de juramento/ }).check();
  await dibujarFirma(page);
  await page.getByRole("button", { name: "Usar esta firma", ...ex }).click();
  await page.getByRole("button", { name: "Enviar postulación" }).click();
  // The documents are asked first, before the receipt; the stepper shows them as its last step.
  await expect(page.getByText("Faltan 10 documento(s) obligatorios.", ex)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("radicado")).toHaveCount(0);
  const pasos = page.getByRole("navigation", { name: "Pasos de la postulación" });
  await expect(pasos.getByText("Documentos", ex)).toBeVisible();
  await expect(pasos.locator("[aria-current=step]")).toHaveText(/Documentos/);
  // Leaving them for later gives the receipt (test series, never a real consecutive) and says the upload is pending.
  await page.getByRole("button", { name: "Dejar la carga para después", ...ex }).click();
  await expect(page.getByTestId("radicado")).toHaveText(/^PSE-02\d{4}$/);
  await expect(page.getByText("Carga de documentos pendiente", ex)).toBeVisible();
  await expect(page.getByText("La postulación no será válida sin los documentos.", { exact: false })).toBeVisible();

  await page.getByRole("link", { name: "Ver la postulación" }).click();
  await page.waitForURL(/\/postulaciones\/[0-9a-f-]{36}$/);
  detalle = new URL(page.url()).pathname;
  id = detalle.split("/").pop()!;
  await expect(pestana(page, "Datos del postulante")).toHaveAttribute("aria-selected", "true");
  await abrirDocumentos(page);
  const esperados: (string | RegExp)[] = [
    "Documento de identificación del titular", /Tarjeta de identidad de /, /Declaración juramentada de ingresos de titular/,
    "Propiedad o posesión del inmueble afectado por el sismo", "Afectación de la vivienda por el sismo del 10 de agosto de 2026", "Recursos para la adquisición de la vivienda",
    "Certificado de vecindad con el tiempo de residencia en Cali", "Autorización de tratamiento de datos personales firmada por el jefe de hogar",
    "Certificado de servidor de la salud de titular", /Certificado de discapacidad de /,
  ];
  for (const e of esperados) await expect(fila(page, e)).toHaveCount(1);
  await expect(page.locator("li").filter({ has: page.locator('input[type="file"]') })).toHaveCount(esperados.length);
  // Nothing nobody declared: no spouse, no Sisbén, no other condition.
  for (const ausente of [/matrimonio/i, /Sisbén IV/, /Certificado de víctima/]) await expect(fila(page, ausente)).toHaveCount(0);
  // The missing documents block the validation; the data tab only says how many and points to the documents tab.
  await pestana(page, "Datos del postulante").click();
  await expect(page.getByRole("link", { name: /^Completar: Documento: / })).toHaveCount(0);
  await expect(page.getByText(/Faltan \d+ documento\(s\) obligatorios para validar/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Validar registro" })).toBeDisabled();
  // That link opens the documents tab; the arrow keys move between the two tabs.
  await page.getByRole("link", { name: "Verlos en Documentos aportados" }).click();
  await page.waitForURL(/#documentos$/); // the jump of the link is over: it also opens the tab
  await expect(pestana(page, "Documentos aportados")).toHaveAttribute("aria-selected", "true");
  await pestana(page, "Documentos aportados").press("ArrowLeft");
  await expect(pestana(page, "Datos del postulante")).toHaveAttribute("aria-selected", "true");
});

test("a file goes to S3 from the browser and the requirement becomes attached; staff can open it", async ({ page }) => {
  await page.goto(detalle);
  await abrirDocumentos(page);
  const cedula = fila(page, "Documento de identificación del titular");
  await adjuntar(cedula, "cedula-titular");
  await estado(cedula, "Adjunto");
  await expect(cedula.getByText("prueba-e2e-cedula-titular.pdf", ex)).toBeVisible();

  const { documentos } = await (await page.request.get(`/api/postulaciones/${id}/requisitos`)).json();
  expect(documentos).toHaveLength(1);
  expect(documentos[0]).toMatchObject({ tipo: "cedula_titular", fuera_de_termino: false });
  const { url } = await (await page.request.get(`/api/postulaciones/${id}/documentos/${documentos[0].id_documento}`)).json();
  const archivo = await page.request.get(url);
  expect(archivo.status()).toBe(200);
  expect((await archivo.body()).subarray(0, 5).toString()).toBe("%PDF-");
});

test("an admin opens the document in a modal (no new tab), validates it, and rejects it only with a justification of 100 characters", async ({ page }) => {
  await page.goto(detalle);
  await abrirDocumentos(page);
  const cedula = fila(page, "Documento de identificación del titular");
  await cedula.getByRole("button", { name: "Ver", ...ex }).click();
  const visor = page.getByRole("dialog", { name: "Documento de identificación del titular" });
  await expect(visor.locator("iframe")).toBeVisible();
  expect(page.context().pages()).toHaveLength(1);

  await visor.getByRole("button", { name: "Rechazar", ...ex }).click();
  const caja = page.getByRole("dialog", { name: "Rechazar el documento" });
  const enviar = caja.getByRole("button", { name: "Rechazar documento", ...ex });
  const motivo = caja.getByLabel("Justificación del rechazo");
  await motivo.fill("Demasiado corta");
  await expect(enviar).toBeDisabled();
  await motivo.fill("PRUEBA E2E: ".concat("el documento no se alcanza a leer. ".repeat(3)));
  await expect(caja.getByText(/\d+ \/ 100 caracteres/)).toBeVisible();
  await enviar.click();
  await expect(visor.getByText("Documento rechazado", ex)).toBeVisible();

  await visor.getByRole("button", { name: "Validar", ...ex }).click();
  await page.getByRole("dialog", { name: "Validar el documento" }).getByRole("button", { name: "Validar documento", ...ex }).click();
  await expect(visor.getByText("Documento validado", ex)).toBeVisible();
  await visor.getByRole("button", { name: "Cerrar", ...ex }).last().click();
  await expect(cedula.getByText("Validado", ex)).toBeVisible();
});

test("replacing or deleting a document asks first, removes the old file from S3 and leaves who and when in the historial", async ({ page }) => {
  await page.goto(detalle);
  await abrirDocumentos(page);
  const propiedad = fila(page, "Propiedad o posesión del inmueble afectado por el sismo");
  await propiedad.getByLabel("Fecha de expedición").fill(dia(-10));
  await adjuntar(propiedad, "folio-viejo");
  await estado(propiedad, "Adjunto");
  const enlaces = async (nombre: string) => {
    const { documentos } = await (await page.request.get(`/api/postulaciones/${id}/requisitos`)).json();
    const d = documentos.find((x: { nombre: string }) => x.nombre === nombre);
    return d ? { id: d.id_documento as string, url: (await (await page.request.get(`/api/postulaciones/${id}/documentos/${d.id_documento}`)).json()).url as string } : null;
  };
  const viejo = (await enlaces("prueba-e2e-folio-viejo.pdf"))!;
  expect((await page.request.get(viejo.url)).status()).toBe(200);

  // Cancelling the warning keeps everything.
  await propiedad.getByRole("button", { name: "Eliminar", ...ex }).click();
  const aviso = page.getByRole("dialog", { name: "Eliminar el documento" });
  await expect(aviso.getByText("No se puede deshacer", { exact: false })).toBeVisible();
  await aviso.getByRole("button", { name: "Cancelar", ...ex }).click();
  await expect(propiedad.getByText("prueba-e2e-folio-viejo.pdf", ex)).toBeVisible();

  // Replacing: warning first, then the file picker; the old one goes once the new one is in.
  await propiedad.getByRole("button", { name: "Reemplazar", ...ex }).click();
  const [selector] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("dialog", { name: "Reemplazar el documento" }).getByRole("button", { name: "Elegir el archivo nuevo", ...ex }).click(),
  ]);
  await selector.setFiles(await pdf("folio-nuevo"));
  await expect(propiedad.getByText("prueba-e2e-folio-nuevo.pdf", ex)).toBeVisible({ timeout: 40_000 });
  await expect(propiedad.getByText("prueba-e2e-folio-viejo.pdf", ex)).toHaveCount(0);
  expect(await enlaces("prueba-e2e-folio-viejo.pdf")).toBeNull();
  expect([403, 404], "the old file must be gone from S3").toContain((await page.request.get(viejo.url)).status());

  // Deleting: the requirement is open again and the file is gone from S3 too.
  const nuevo = (await enlaces("prueba-e2e-folio-nuevo.pdf"))!;
  await propiedad.getByRole("button", { name: "Eliminar", ...ex }).click();
  await page.getByRole("dialog", { name: "Eliminar el documento" }).getByRole("button", { name: "Eliminar definitivamente", ...ex }).click();
  await estado(propiedad, "Pendiente");
  expect([403, 404]).toContain((await page.request.get(nuevo.url)).status());

  await page.reload();
  await pestana(page, "Datos del postulante").click();
  const historial = page.getByRole("region", { name: "Historial" });
  await expect(historial.getByText("Documento reemplazado", ex)).toBeVisible();
  await expect(historial.getByText("Documento eliminado", ex)).toBeVisible();
});

test("a file whose content is not what it says is refused and does not count", async ({ page }) => {
  await page.goto(detalle);
  await abrirDocumentos(page);
  const dano = fila(page, "Afectación de la vivienda por el sismo");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  await dano.locator('input[type="file"]').setInputFiles({ name: "prueba-e2e-falso.pdf", mimeType: "application/pdf", buffer: png });
  await expect(dano.getByRole("alert")).toBeVisible({ timeout: 40_000 });
  await estado(dano, "Pendiente");
});

test("a document with a deadline needs its issue date: expired, then valid", async ({ page }) => {
  await page.goto(detalle);
  await abrirDocumentos(page);
  const vecindad = fila(page, "Certificado de vecindad con el tiempo de residencia en Cali");
  await adjuntar(vecindad, "vecindad-sin-fecha");
  await expect(vecindad.getByRole("alert")).toHaveText("Escriba primero la fecha de expedición del documento.");
  await vecindad.getByLabel("Fecha de expedición").fill(dia(-200));
  await adjuntar(vecindad, "vecindad-vencido");
  await estado(vecindad, "Fecha vencida");
  await vecindad.getByLabel("Fecha de expedición").fill(dia(-15));
  await adjuntar(vecindad, "vecindad-vigente");
  await estado(vecindad, "Adjunto");
});

test("an alternative document meets the requirement; deleting a document reopens it", async ({ page }) => {
  await page.goto(detalle);
  await abrirDocumentos(page);
  const propiedad = fila(page, "Propiedad o posesión del inmueble afectado por el sismo");
  await propiedad.getByLabel("Documento que adjunta").selectOption("prueba_posesion");
  await adjuntar(propiedad, "posesion");
  await estado(propiedad, "Adjunto");
  await expect(propiedad.locator("span", { hasText: "Prueba de posesión material (Ley 1561 de 2012, artículo 11)" })).toBeVisible();

  await propiedad.getByRole("button", { name: "Eliminar", ...ex }).click();
  await page.getByRole("dialog", { name: "Eliminar el documento" }).getByRole("button", { name: "Eliminar definitivamente", ...ex }).click();
  await estado(propiedad, "Pendiente");
});

test("with every document attached nothing about documents blocks the validation", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto(detalle);
  await abrirDocumentos(page);
  const pendientes = page.locator("li").filter({ has: page.locator('input[type="file"]') }).filter({ has: page.getByRole("img", { name: "Pendiente", ...ex }) });
  await expect(pendientes.first()).toBeVisible({ timeout: 20_000 });
  for (let quedan = await pendientes.count(); quedan > 0; quedan--) {
    const f = pendientes.first();
    const fecha = f.getByLabel("Fecha de expedición");
    if (await fecha.count()) await fecha.fill(dia(-10));
    await adjuntar(f, `documento-${quedan}`);
    await expect(pendientes).toHaveCount(quedan - 1, { timeout: 40_000 });
  }
  await expect(page.getByText("Todos los documentos obligatorios están adjuntos.", ex)).toBeVisible();
  await page.reload();
  await expect(pestana(page, "Documentos aportados")).toBeVisible();
  await expect(page.getByRole("link", { name: "Verlos en Documentos aportados" })).toHaveCount(0);
});

test("with the demand turned off, a missing document is shown but no longer blocks the validation", async ({ page }) => {
  await page.goto("/admin/postulaciones");
  await page.waitForLoadState("networkidle");
  await page.getByRole("checkbox", { name: /Exigir los documentos para validar/ }).uncheck();
  await page.getByRole("button", { name: "Guardar convocatoria" }).click();
  await expect(page.getByText("Convocatoria guardada.", ex)).toBeVisible({ timeout: 20_000 });

  await page.goto(detalle);
  await abrirDocumentos(page);
  const cedula = fila(page, "Documento de identificación del titular");
  await cedula.getByRole("button", { name: "Eliminar", ...ex }).click();
  await page.getByRole("dialog", { name: "Eliminar el documento" }).getByRole("button", { name: "Eliminar definitivamente", ...ex }).click();
  await estado(cedula, "Pendiente");
  await expect(page.getByText("Por ahora no impiden validar la postulación.", { exact: false })).toBeVisible();
  await page.reload();
  await expect(pestana(page, "Documentos aportados")).toBeVisible();
  await expect(page.getByRole("link", { name: "Verlos en Documentos aportados" })).toHaveCount(0);
});

test("with no convocatoria at all the documents are still asked, demanded and without dates", async ({ page }) => {
  await page.goto("/admin/postulaciones");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Retirar convocatoria" }).click();
  await expect(page.getByText("Convocatoria retirada: se exigen los documentos de siempre, sin fechas.", ex)).toBeVisible({ timeout: 20_000 });

  await page.goto(detalle);
  await abrirDocumentos(page);
  const propiedad = fila(page, "Propiedad o posesión del inmueble afectado por el sismo");
  await expect(propiedad).toHaveCount(1);
  // No opening or closing to measure against: no issue date asked, even for a document with a deadline.
  await expect(propiedad.getByLabel("Fecha de expedición")).toHaveCount(0);
  await expect(page.getByText("Adjuntarlos es opcional", { exact: false })).toHaveCount(0);
  // It already reads "Adjunto" from an earlier test: wait for the new upload itself, or the reload cuts it short.
  const confirmado = page.waitForResponse((r) => r.url().endsWith("/confirmar"), { timeout: 40_000 });
  await adjuntar(propiedad, "folio-sin-convocatoria");
  expect((await confirmado).ok()).toBe(true);
  await estado(propiedad, "Adjunto");
  await page.reload();
  await expect(page.getByRole("link", { name: "Verlos en Documentos aportados" })).toHaveCount(1); // the rest stay missing
});

test("without a session nobody reads the checklist, uploads or opens a file of this postulación", async ({ playwright, baseURL }) => {
  const anonimo = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  const cabecera = { "x-carga-postulacion": "no-es-un-permiso" };
  expect([401, 403]).toContain((await anonimo.get(`/api/postulaciones/${id}/requisitos`)).status());
  expect([401, 403]).toContain((await anonimo.get(`/api/postulaciones/${id}/requisitos`, { headers: cabecera })).status());
  expect([401, 403]).toContain((await anonimo.post(`/api/postulaciones/${id}/documentos`, { headers: cabecera, data: { tipo: "cedula_titular", nombre: "x.pdf", mime: "application/pdf", bytes: 10 } })).status());
  expect([401, 403]).toContain((await anonimo.get(`/api/postulaciones/${id}/documentos/00000000-0000-4000-8000-000000000000`)).status());
  await anonimo.dispose();
});
