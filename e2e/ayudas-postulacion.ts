// Fills the postulación form like a person would. Every titular and member field is required (decision 2026-11-19),
// so these helpers fill all of them; the address is located by the geocoder (real or mocked by the spec).
import { expect, type Page } from "@playwright/test";
import { entradaFoto } from "./ayudas";
import { imagenGrande, imagenPequena } from "./imagenes";

const ex = { exact: true } as const;

/** Searchable single select: type, wait for the list, pick the first match. */
export async function combo(page: Page, nombre: string, texto: string) {
  const c = page.getByRole("combobox", { name: nombre, ...ex });
  await page.mouse.move(0, 0);
  await c.fill(texto);
  await expect(page.getByRole("listbox").getByRole("option").first()).toBeVisible();
  await c.press("Enter");
  await c.press("Tab");
}

/** Special conditions: a group of checkboxes (its name may carry the "?" help button after the label). */
export async function condiciones(page: Page, nombre: string, etiquetas: string[]) {
  const g = page.getByRole("group", { name: new RegExp(`^${nombre}(?: Ayuda: .*)?$`) });
  for (const e of etiquetas) await g.getByRole("checkbox", { name: e, ...ex }).check();
}

/** Segmented / radio answer inside a named group. */
export const responder = (page: Page, grupo: string | RegExp, opcion: string) => page.getByRole("group", { name: grupo }).getByText(opcion, ex).click();

export async function autorizar(page: Page) {
  await page.getByRole("checkbox", { name: "El titular autoriza el tratamiento de sus datos personales", ...ex }).check();
  await page.getByRole("checkbox", { name: "Autoriza el tratamiento de datos sensibles", ...ex }).check();
}

/**
 * All titular data of step 1 (after the authorization). `direccion` must be one the geocoder locates, so comuna,
 * barrio and estrato are filled in automatically.
 */
export async function llenarTitular(page: Page, o: { nombre?: string; direccion?: string; ingreso?: string; condiciones?: string[] } = {}) {
  // The identification fields are asked only after the photos of the document were taken and read.
  await fotos(page);
  await page.getByLabel("Nombre completo", ex).fill(o.nombre ?? "Ana María Pérez Gómez");
  await combo(page, "Lugar de expedición", "cali");
  await page.getByLabel("Fecha de expedición", ex).fill("01042003");
  await page.getByLabel("Fecha de nacimiento", ex).fill("15031985");
  await combo(page, "Lugar de nacimiento", "cali");
  await page.getByLabel("Género", ex).selectOption("cis_femenino");
  await page.getByLabel("Teléfono o celular", ex).fill("3001234567");
  await page.getByLabel("Correo electrónico", ex).fill("ana.perez@correo.com");
  await responder(page, "¿Autoriza recibir notificaciones por medios electrónicos?", "Sí");
  const dir = page.getByLabel("Dirección de domicilio actual", ex);
  await dir.fill(o.direccion ?? "Calle 5 # 38-20");
  await expect(page.getByTestId("estrato-automatico")).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("Tiempo de residencia en Cali (años)", ex).fill("20");
  await page.getByLabel("Ocupación", ex).selectOption("independiente");
  await page.getByLabel("Ingreso mensual del solicitante", ex).fill(o.ingreso ?? "1200000");
  await responder(page, "¿Está afiliado a una caja de compensación?", "No");
  await responder(page, "¿Está afiliado al Sisbén?", "No");
  await condiciones(page, "Condición especial del solicitante", o.condiciones ?? ["Ninguna"]);
}

/** Both photos of the document, once (a second call changes nothing). The drawn test images hold no text, so the reading finds nothing and the fields are asked. */
export async function fotos(page: Page) {
  if (await page.getByRole("img", { name: /Vista previa: reverso/ }).count()) return;
  await entradaFoto(page, "frente").setInputFiles(await imagenPequena(page, "frente.jpg"));
  await expect(page.getByRole("img", { name: /Vista previa: frente/ })).toBeVisible();
  // A different scene: two framed pictures of the same layout count as "the same photo" (front = back check).
  await entradaFoto(page, "reverso").setInputFiles(await imagenGrande(page, "reverso.jpg"));
  await expect(page.getByRole("img", { name: /Vista previa: reverso/ })).toBeVisible();
  await expect(page.getByText("No pudimos leer los datos en las fotos.", { exact: false })).toBeVisible({ timeout: 90_000 });
}

/** All fields of member `i` (0-based) of step 2, a minor child by default. */
export async function llenarIntegrante(page: Page, i: number, o: { nombre?: string; nacimiento?: string; td?: string; documento?: string; ingresos?: string; condiciones?: string[] } = {}) {
  // "+ Agregar integrante" opens the dialog (or Editar on its row); the data goes in and Guardar closes it.
  const tarjeta = page.getByRole("dialog", { name: new RegExp(`integrante ${i + 1}$`) });
  await tarjeta.getByLabel("Nombre completo", ex).fill(o.nombre ?? "Luis Pérez");
  await tarjeta.getByLabel("Fecha de nacimiento", ex).fill(o.nacimiento ?? "01062015");
  await tarjeta.getByLabel("Parentesco", ex).selectOption("hijo");
  await tarjeta.getByLabel("Tipo de documento", ex).selectOption(o.td ?? "ti");
  await tarjeta.getByLabel("Número de documento", ex).fill(o.documento ?? "1100000001");
  await tarjeta.getByLabel("Estado civil", ex).selectOption("soltero");
  await tarjeta.getByLabel("Ocupación", ex).selectOption("estudiante");
  await tarjeta.getByLabel("Identidad de género", ex).selectOption("cis_masculino");
  await condiciones(page, "Condición especial", o.condiciones ?? ["Ninguna"]);
  await tarjeta.getByLabel("Ingresos al mes", ex).fill(o.ingresos ?? "0");
  await tarjeta.getByRole("button", { name: "Guardar", ...ex }).click();
  await expect(tarjeta).toBeHidden();
}

export const DOC = "1144555666";

/** Every API of the public form answered by a double: nothing touches the real Firestore. Returns what was sent. */
export async function servidor(page: Page, { existe = false } = {}) {
  const envios: Record<string, unknown>[] = [];
  await page.route("**/api/postulaciones/consulta", (r) =>
    r.fulfill({ json: existe ? { existe: true, documento: DOC, radicado: "PSE-000007", estado: "sin_validar" } : { existe: false, documento: DOC } }),
  );
  // Geocoder of the Alcaldía (shape captured from the real service): it locates street addresses, not "Avenida Norte" ones.
  await page.route("**/api/postulaciones/ubicar", async (r) => {
    const { direccion } = r.request().postDataJSON() as { direccion: string };
    const ubicada = /^calle 5 /i.test(direccion);
    await new Promise((ok) => setTimeout(ok, 700)); // the real service takes a moment: the form must say it is searching
    await r.fulfill({
      json: {
        ubicacion: ubicada
          ? { direccion_catastral: "CL 5 # 38 - 20", id_barrio_vereda: "1908", nombre_barrio_vereda: "Santa Isabel", codigo_division: "19", estrato: 4, latitud: 3.427998, longitud: -76.545395 }
          : { direccion_catastral: "AV 5 NORTE # 5N - 02 BO CENTENARIO", id_barrio_vereda: null, nombre_barrio_vereda: null, codigo_division: null, estrato: null, latitud: null, longitud: null },
      },
    });
  });
  await page.route("**/api/postulaciones", async (r) => {
    envios.push(r.request().postDataJSON());
    await r.fulfill({ status: 201, json: { id: "00000000-0000-4000-8000-000000000001", radicado: "PSE-000008", carga: { token: "permiso-de-prueba" } } });
  });
  // No convocatoria stored: the checklist still comes, with nothing demanded and no deadlines.
  await page.route("**/api/postulaciones/*/requisitos", (r) =>
    r.fulfill({ json: { convocatoria: null, exigir_documentos: true, editable: true, documentos: [], requisitos: [
      { codigo: "cedula_titular", etiqueta: "Documento de identificación del titular", persona: "titular", numeral: 1, obligatorio: true, motivo: "", estado: "pendiente", opciones: [{ tipo: "cedula_titular", etiqueta: "Cédula de ciudadanía" }] },
    ] } }));
  return envios;
}

export async function abrir(page: Page) {
  await page.goto("/postulacion");
  const modal = page.getByRole("dialog", { name: "Nueva postulación" });
  await expect(modal).toBeVisible();
  await modal.getByLabel("Número de documento", ex).fill(DOC);
  await modal.getByRole("button", { name: "Continuar" }).click();
}
