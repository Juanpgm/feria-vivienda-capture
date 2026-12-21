// Staff flow of the postulaciones against the REAL backend (authorized 2026-11-18): create -> missing data -> edit ->
// signed validation -> list, public status and metrics. Test data: documents 99900001xx, names "PRUEBA E2E"; it is
// deleted afterwards with context/limpiar-postulaciones.mjs. Needs .auth/state.json of an approved admin.
import { writeFile } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { ESTADO_AUTH, hayEstadoAuth, MENSAJE_SIN_SESION } from "./auth";
import { dibujarFirma } from "./ayudas-envio";
import { autorizar, fotos, llenarIntegrante, llenarTitular } from "./ayudas-postulacion";

const ex = { exact: true } as const;
const DOC = `99900001${String(Date.now() % 100).padStart(2, "0")}`;
const MIEMBRO = `11000001${String(Date.now() % 100).padStart(2, "0")}`;
let detalle = "";

test.describe.configure({ mode: "serial" });
// These tests are about the data flow, and the documents are demanded by default: a stored convocatoria without a
// documents profile asks for none while they run, and it is withdrawn afterwards so production goes back to the default.
const conConvocatoria = async (browser: Browser, convocatoria: object | null) => {
  const contexto = await browser.newContext({ storageState: ESTADO_AUTH, baseURL: test.info().project.use.baseURL });
  const r = await contexto.request.put("/api/postulaciones/convocatoria", { data: { convocatoria } });
  await contexto.close();
  return r.status();
};
test.beforeAll(async ({ browser }) => {
  if (!hayEstadoAuth()) throw new Error(MENSAJE_SIN_SESION);
  expect(await conConvocatoria(browser, { nombre: "PRUEBA E2E sin documentos", apertura: "2026-10-29", cierre: "2099-12-31", perfil_documentos: null, exigir_documentos: false })).toBe(200);
});
test.afterAll(async ({ browser }) => {
  expect(await conConvocatoria(browser, null), "the test convocatoria must be withdrawn").toBe(200);
});

async function firmar(page: Page) {
  await dibujarFirma(page);
  await page.getByRole("button", { name: "Usar esta firma", ...ex }).click();
}

// The switch is the live public form in production: the test leaves it as it found it.
test("the form switch turns the public form on and off (left as found)", async ({ page }) => {
  await page.goto("/admin/postulaciones");
  const boton = page.getByRole("button", { name: /^(Habilitar|Deshabilitar) formulario$/ });
  const estabaHabilitado = (await boton.textContent()) === "Deshabilitar formulario";
  if (!estabaHabilitado) await boton.click();
  await expect(page.getByText("Habilitado", ex)).toBeVisible();
  await page.getByRole("button", { name: "Deshabilitar formulario" }).click();
  await expect(page.getByText("Deshabilitado", ex)).toBeVisible();
  await expect(page.getByRole("link", { name: "Descargar QR en PDF" })).toBeVisible();
  if (estabaHabilitado) {
    await page.getByRole("button", { name: "Habilitar formulario" }).click();
    await expect(page.getByText("Habilitado", ex)).toBeVisible();
  }
});

test("a staff member creates an incomplete postulación: it cannot be validated yet", async ({ page }) => {
  await page.goto("/postulaciones/nueva");
  const modal = page.getByRole("dialog", { name: "Nueva postulación" });
  await modal.getByLabel("Número de documento", ex).fill(DOC);
  await modal.getByRole("button", { name: "Continuar" }).click();
  await autorizar(page);
  // All titular data is required; the REAL geocoder of the Alcaldía locates the address (barrio, estrato, coordinates).
  await llenarTitular(page, { nombre: "PRUEBA E2E Postulación Uno" });
  await expect(page.getByText("Ubicamos la dirección en el barrio Santa Isabel (geocodificador de la Alcaldía)", { exact: false })).toBeVisible();
  await fotos(page);
  await page.getByRole("button", { name: "Siguiente", ...ex }).click();
  // One member: every field is required (no phone or email).
  await page.getByRole("button", { name: "+ Agregar integrante" }).click();
  await llenarIntegrante(page, 0, { documento: MIEMBRO });
  await page.getByRole("button", { name: "Siguiente", ...ex }).click();
  // Modality 1 without its project and resources: the record is created but cannot be validated yet.
  await page.getByRole("radio", { name: "Adquisición de vivienda nueva" }).check();
  await page.getByRole("checkbox", { name: /Declaro bajo la gravedad de juramento/ }).check();
  // Signed on screen (the other way is uploading an image of a valid signature; no manual verification).
  await expect(page.getByRole("radio", { name: "Subir archivo de la firma" })).toBeVisible();
  await expect(page.getByText("verificación manual", { exact: false })).toHaveCount(0);
  await firmar(page);
  await page.getByRole("button", { name: "Enviar postulación" }).click();
  // Created with the test account: numbered from the test series, never a real consecutive. The documents come first.
  await page.getByRole("button", { name: "Dejar la carga para después", ...ex }).click({ timeout: 30_000 });
  await expect(page.getByTestId("radicado")).toHaveText(/^PSE-02\d{4}$/, { timeout: 30_000 });

  await page.getByRole("link", { name: "Ver la postulación" }).click();
  await page.waitForURL(/\/postulaciones\/[0-9a-f-]{36}$/);
  detalle = new URL(page.url()).pathname;
  await expect(page.getByText("Sin validar", ex)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Faltan \d+ dato\(s\) obligatorios para validar/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Validar registro" })).toBeDisabled();
  // Both photos are served to the official, under the documents tab.
  await page.getByRole("tab", { name: "Documentos aportados", exact: true }).click();
  for (const alt of ["Frente del documento de identidad", "Reverso del documento de identidad"])
    await expect.poll(() => page.getByRole("img", { name: alt }).evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 30_000 }).toBeGreaterThan(0);
});

test("the same document cannot start a second postulación", async ({ page }) => {
  await page.goto("/postulaciones/nueva");
  const modal = page.getByRole("dialog", { name: "Nueva postulación" });
  await modal.getByLabel("Número de documento", ex).fill(DOC);
  await modal.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("dialog", { name: "Ya existe una postulación" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("link", { name: "Ver la postulación" })).toHaveAttribute("href", detalle);
});

test("a member of this household cannot start a postulación of their own", async ({ page }) => {
  await page.goto("/postulaciones/nueva");
  const modal = page.getByRole("dialog", { name: "Nueva postulación" });
  await modal.getByLabel("Número de documento", ex).fill(MIEMBRO);
  await modal.getByRole("button", { name: "Continuar" }).click();
  const aviso = page.getByRole("dialog", { name: "Ya hace parte de otra postulación" });
  await expect(aviso).toBeVisible({ timeout: 20_000 });
  await expect(aviso.getByRole("link", { name: /^Ver la postulación PSE-/ })).toHaveAttribute("href", detalle);
});

test("a person already in a household cannot be listed as a member of another postulación", async ({ page }) => {
  await page.goto("/postulaciones/nueva");
  const modal = page.getByRole("dialog", { name: "Nueva postulación" });
  await modal.getByLabel("Número de documento", ex).fill(DOC.replace("99900001", "99900002"));
  await modal.getByRole("button", { name: "Continuar" }).click();
  await autorizar(page);
  await llenarTitular(page, { nombre: "PRUEBA E2E Postulación Dos" });
  await fotos(page);
  await page.getByRole("button", { name: "Siguiente", ...ex }).click();
  await page.getByRole("button", { name: "+ Agregar integrante" }).click();
  await llenarIntegrante(page, 0, { documento: MIEMBRO });
  await page.getByRole("button", { name: "Siguiente", ...ex }).click();
  await page.getByRole("radio", { name: "Adquisición de vivienda nueva" }).check();
  await page.getByRole("checkbox", { name: /Declaro bajo la gravedad de juramento/ }).check();
  await firmar(page);
  await page.getByRole("button", { name: "Enviar postulación" }).click();
  await expect(page.getByText(`El integrante con documento ${MIEMBRO} ya hace parte de otra postulación.`, { exact: false })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("radicado")).toHaveCount(0);
});

test("Completar opens the edit on the missing field; the panel jumps between fields", async ({ page }) => {
  await page.goto(detalle);
  await page.getByRole("link", { name: "Completar: Nombre del proyecto de vivienda" }).click();
  await page.waitForURL((u) => u.pathname.endsWith("/editar") && u.searchParams.get("campo") === "postulacion.proyecto_nombre");
  await expect(page.getByLabel("Nombre del proyecto habitacional", ex)).toBeFocused({ timeout: 10_000 });
  const panel = page.getByRole("region", { name: /Por completar/ });
  await expect(panel).toBeVisible();
  // From another step, the panel opens the step of the field and focuses it.
  await page.getByRole("button", { name: "Atrás", ...ex }).click();
  await panel.getByRole("button", { name: "Nombre de la constructora" }).click();
  await expect(page.getByLabel("Nombre de la constructora", ex)).toBeFocused({ timeout: 10_000 });
});

test("Subsanar fills the missing data; saving updates the same record (no duplicate)", async ({ page }) => {
  await page.goto(detalle);
  await page.getByRole("link", { name: "Subsanar datos faltantes" }).click();
  await page.waitForURL((u) => u.pathname.endsWith("/editar"));
  await page.waitForLoadState("networkidle"); // typing before hydration would be overwritten
  await page.getByLabel("Nombre del proyecto habitacional", ex).fill("Altos de Prueba");
  await page.getByLabel("Nombre de la constructora", ex).fill("Constructora E2E");
  await page.getByText("VIS (vivienda de interés social)", ex).click();
  await page.getByLabel("Valor de la solución de vivienda VIS", ex).fill("150000000");
  await page.getByRole("checkbox", { name: "Ahorro programado" }).check();
  await page.getByLabel("Valor de ahorro programado", ex).fill("5000000");
  await expect(page.getByText("Ya no falta ningún dato obligatorio. Guarde los cambios para poder validar la postulación.")).toBeVisible();
  await page.getByRole("button", { name: "Guardar y continuar" }).click();
  // Saved: the form goes on to the documents step, and "Finalizar" returns to the record.
  await expect(page.getByRole("heading", { name: "Documentos de la postulación" })).toBeVisible();
  await page.getByRole("button", { name: "Finalizar" }).click();
  await page.waitForURL((u) => u.pathname === detalle);
  await expect(page.getByText("Todos los datos obligatorios están completos.")).toBeVisible();
  await expect(page.getByText("CL 5 # 38 - 20")).toBeVisible();
  await expect(page.getByText("Santa Isabel", { exact: true })).toBeVisible();
  await expect(page.getByText(/^3\.42\d+, -76\.54\d+$/)).toBeVisible();
  await expect(page.getByText("Santiago de Cali (Valle del Cauca)").first()).toBeVisible();
  await expect(page.getByText("Datos editados")).toBeVisible(); // history timeline
});

test("an official validates it with signature and confirmation of the document package", async ({ page }) => {
  await page.goto(detalle);
  await page.getByRole("button", { name: "Validar registro" }).click();
  const d = page.getByRole("dialog", { name: /Validar la postulación PSE-/ });
  await expect(d.getByText(/se hace responsable de la información validada/)).toBeVisible();
  const confirmar = d.getByRole("button", { name: "Confirmar validación" });
  await expect(confirmar).toBeDisabled();
  await d.getByRole("checkbox", { name: "Confirmo la recepción del paquete de documentación completo del postulante" }).check();
  await d.getByRole("checkbox", { name: "Me hago responsable de la información validada" }).check();
  await d.getByLabel("No. de folios anexos (opcional)").fill("3");
  await firmar(page);
  await confirmar.click();
  await expect(page.getByText("Válido", ex)).toBeVisible();
  await expect(page.getByTestId("codigo-validacion")).toHaveText(/^VAL-\d{6}-[A-Z0-9]{6}$/);
  await expect(page.getByText(/^PRUEBA E2E Funcionario \(prueba\.e2e/)).toBeVisible();
  await expect(page.getByText(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}-05:00$/)).toBeVisible();
  // Editing a validated one warns first (admin-edicion.spec.ts): it is a button, not a direct link.
  await expect(page.getByRole("link", { name: "Editar postulación" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Editar postulación" })).toBeVisible();
  await expect.poll(() => page.getByRole("img", { name: "Firma del funcionario que validó" }).evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 30_000 }).toBeGreaterThan(0);
});

test("the validated postulación prints on the official format, from its detail and from the list", async ({ page }) => {
  await page.goto(detalle);
  const enlace = page.getByRole("link", { name: "Imprimir postulación (PDF)" });
  const ruta = await enlace.getAttribute("href");
  expect(ruta).toMatch(/^\/api\/postulaciones\/[^/]+\/pdf$/);
  const r = await page.request.get(ruta!);
  expect(r.status()).toBe(200);
  expect(r.headers()["content-type"]).toBe("application/pdf");
  expect(r.headers()["content-disposition"]).toMatch(/^inline; filename="postulacion-PSE-\d{6}\.pdf"$/);
  const pdf = await r.body();
  if (process.env.E2E_PDF_SALIDA) await writeFile(process.env.E2E_PDF_SALIDA, pdf);
  const doc = await PDFDocument.load(pdf);
  expect(doc.getPageCount()).toBe(4);
  expect(doc.getTitle()).toMatch(/^Postulación PSE-\d{6}$/);
  await page.goto(`/postulaciones?q=${DOC}`);
  await expect(page.getByRole("row", { name: /PRUEBA E2E/i }).getByRole("link", { name: /^Imprimir la postulación PSE-\d{6} \(PDF\)$/ })).toHaveAttribute("href", ruta!);
});

test("list, public status and metrics reflect the validated postulación", async ({ page }) => {
  await page.goto(`/postulaciones?q=${DOC}`);
  await expect(page.getByRole("row", { name: /PRUEBA E2E/i }).getByText("Válido", ex)).toBeVisible();
  // A staff member can reach the documents of any postulación straight from the list.
  await expect(page.getByRole("row", { name: /PRUEBA E2E/i }).getByRole("link", { name: /^Documentos de la postulación PSE-/ })).toBeVisible();
  // Editing updated the same record: still one postulación for the document (no duplicate).
  await expect(page.getByText("1 postulación(es)")).toBeVisible();
  await page.goto("/dashboard/postulaciones");
  await expect(page.getByRole("heading", { name: "Validaciones por funcionario" })).toBeVisible();
  // Test-account postulaciones (PSE-020001 series) are left out of the metrics.
  await expect(page.getByText("PRUEBA E2E Funcionario")).toHaveCount(0);
  // The public lookup (dev server with E2E_POSTULACION_ABIERTA=1) only tells the status.
  await page.context().clearCookies();
  await page.goto("/postulacion");
  const modal = page.getByRole("dialog", { name: "Nueva postulación" });
  await modal.getByLabel("Número de documento", ex).fill(DOC);
  await modal.getByRole("button", { name: "Continuar" }).click();
  const existente = page.getByRole("dialog", { name: "Ya existe una postulación" });
  await expect(existente.getByText("Válido", ex)).toBeVisible();
  await expect(existente.getByRole("link")).toHaveCount(0);
});

test("the QR of the postulación opens the record for staff and only its status for the public", async ({ page, browser }) => {
  test.setTimeout(150_000); // two browser contexts on the dev server
  const id = detalle.split("/").pop();
  await page.goto(detalle);
  await expect(page.getByTestId("qr-postulacion")).toBeVisible();
  await page.goto(`/postulacion/estado/${id}`);
  await page.waitForURL((u) => u.pathname === detalle); // logged-in official: straight to the record
  // An explicit empty state: the project would otherwise hand the official session to this context too.
  const anonimo = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const p2 = await anonimo.newPage();
  await p2.goto(new URL(`/postulacion/estado/${id}`, page.url()).href, { waitUntil: "domcontentloaded" });
  await expect(p2.getByTestId("estado")).toHaveText("Válido");
  await expect(p2.getByTestId("radicado")).toHaveText(/^PSE-\d{6}$/);
  await expect(p2.getByText(/Prueba E2e/i)).toHaveCount(0); // no personal data
  await anonimo.close();
});

test("the QR poster downloads as a PDF and does not show the link", async ({ page, browser }) => {
  await page.goto("/postulaciones/qr");
  await expect(page.getByTestId("qr-formulario")).toBeVisible();
  await expect(page.getByTestId("vigencia-qr")).toHaveText(/^Vigente hasta el /);
  // The code in the QR opens the form for anyone, without leaving the code in the address bar; a tampered one is refused.
  const { token } = await (await page.request.post("/api/postulaciones/qr", { data: { dias: 1 } })).json();
  const anonimo = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const p2 = await anonimo.newPage();
  await p2.goto(new URL(`/postulacion/ingreso?t=${token}`, page.url()).href, { waitUntil: "domcontentloaded" });
  await p2.waitForURL((u) => u.pathname === "/postulacion" && !u.search);
  expect((await anonimo.cookies()).some((c) => c.name === "acceso_postulacion" && c.httpOnly)).toBe(true);
  await p2.goto(new URL(`/postulacion/ingreso?t=${token.slice(0, -2)}xx`, page.url()).href, { waitUntil: "domcontentloaded" });
  await p2.waitForURL((u) => u.searchParams.get("acceso") === "invalido");
  await anonimo.close();
  await expect(page.getByText(/https?:\/\//)).toHaveCount(0);
  const [descarga] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar PDF para imprimir" }).click()]);
  expect(descarga.suggestedFilename()).toBe("postulacion-subsidio-qr.pdf");
  const ruta = await descarga.path();
  const { readFileSync } = await import("node:fs");
  const pdf = readFileSync(ruta!);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdf.toString("latin1")).not.toContain("/postulacion");
});

test("an admin deletes the postulación with a reason; it is gone and the document is free again", async ({ page }) => {
  await page.goto(`/postulaciones?q=${DOC}`);
  await page.getByRole("button", { name: /^Borrar la postulación PSE-/ }).click();
  const d = page.getByRole("dialog", { name: /^Borrar la postulación PSE-/ });
  const confirmar = d.getByRole("button", { name: "Borrar definitivamente" });
  await expect(confirmar).toBeDisabled();
  await d.getByLabel("Motivo del borrado").fill("Registro de prueba e2e");
  await expect(confirmar).toBeDisabled();
  await d.getByRole("checkbox", { name: "Entiendo que el borrado es definitivo" }).check();
  await confirmar.click();
  await expect(page.getByText("0 postulación(es)")).toBeVisible({ timeout: 30_000 }); // recursive delete of the record and its files
  await page.goto("/postulaciones/nueva");
  const modal = page.getByRole("dialog", { name: "Nueva postulación" });
  await modal.getByLabel("Número de documento", ex).fill(DOC);
  await modal.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Datos del solicitante" })).toBeVisible();
});
