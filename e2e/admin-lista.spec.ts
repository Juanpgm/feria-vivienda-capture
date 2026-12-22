// Read only: the list of postulaciones filters itself while the person types, without pressing "Filtrar".
import { expect, test } from "@playwright/test";
import { hayEstadoAuth, MENSAJE_SIN_SESION } from "./auth";

test.beforeAll(() => {
  if (!hayEstadoAuth()) throw new Error(MENSAJE_SIN_SESION);
});

test("la lista se filtra sola al escribir y al cambiar el estado", async ({ page }) => {
  await page.goto("/postulaciones");
  const filas = page.locator("tbody tr");
  const total = await filas.count();
  expect(total).toBeGreaterThan(1);
  const documento = await filas.last().locator("td").nth(2).innerText();
  const buscar = page.getByRole("search").getByLabel("Buscar");

  await buscar.pressSequentially(documento, { delay: 60 });
  await expect(filas).toHaveCount(1);
  await expect(filas.first()).toContainText(documento);
  await expect(buscar).toBeFocused(); // typing goes on where it was
  await expect(buscar).toHaveValue(documento);

  await buscar.fill("");
  await expect(filas).toHaveCount(total);

  await page.getByRole("combobox", { name: "Estado" }).selectOption("valido");
  await expect(page).toHaveURL(/estado=valido/);
  await buscar.fill("no-existe-nadie-asi");
  await expect(page.getByRole("status").filter({ hasText: "0 postulación(es)" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Estado" })).toHaveValue("valido");
  // The button and the Enter key still work, at once.
  await buscar.fill(documento);
  await buscar.press("Enter");
  await expect(page).toHaveURL(new RegExp(`q=${documento}`));
});
