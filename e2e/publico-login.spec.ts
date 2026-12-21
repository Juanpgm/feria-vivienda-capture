// The login on a slow phone: what the person types and sends before the page finishes loading must not be lost.
import { expect, test } from "@playwright/test";

for (const ruta of ["/login", "/registro"]) {
  test(`${ruta}: nothing is sent natively before the page is ready, and what was typed stays`, async ({ page }) => {
    const nativos: string[] = [];
    page.on("request", (r) => {
      if (r.isNavigationRequest() && r.method() === "POST") nativos.push(r.url());
    });
    await page.route("**/_next/static/**/*.js*", async (r) => {
      await new Promise((ok) => setTimeout(ok, 4000));
      await r.continue();
    });
    await page.goto(ruta, { waitUntil: "commit" });
    const correo = page.getByLabel("Correo", { exact: true });
    await correo.fill("ana@example.com");
    await page.getByLabel("Contraseña", { exact: true }).fill("una-clave");
    // Enter in a field submits the form natively when nothing stops it.
    await page.getByLabel("Contraseña", { exact: true }).press("Enter");
    await expect(page.getByRole("button", { name: ruta === "/login" ? "Ingresar" : "Crear cuenta", exact: true })).toBeEnabled({ timeout: 40_000 });
    expect(nativos).toEqual([]);
    await expect(correo).toHaveValue("ana@example.com");
  });
}

test("a wrong address or a disabled account is explained in Spanish", async ({ page }) => {
  let codigo = "INVALID_EMAIL";
  await page.route("**/accounts:signInWithPassword*", (r) => r.fulfill({ status: 400, json: { error: { code: 400, message: codigo } } }));
  await page.goto("/login");
  const ingresar = page.getByRole("button", { name: "Ingresar", exact: true });
  await page.getByLabel("Correo", { exact: true }).fill("ana");
  await page.getByLabel("Contraseña", { exact: true }).fill("x");
  await ingresar.click();
  await expect(page.getByText("Escriba un correo válido, por ejemplo nombre@correo.com.")).toBeVisible();
  codigo = "USER_DISABLED";
  await page.getByLabel("Correo", { exact: true }).fill("ana@example.com");
  await ingresar.click();
  await expect(page.getByText("Esta cuenta está desactivada.", { exact: false })).toBeVisible();
});

test("a forgotten password is recovered by email, without telling whether the account exists", async ({ page }) => {
  let pedido: Record<string, unknown> | undefined;
  await page.route("**/accounts:sendOobCode*", (r) => {
    pedido = r.request().postDataJSON();
    return r.fulfill({ status: 400, json: { error: { code: 400, message: "EMAIL_NOT_FOUND" } } });
  });
  await page.goto("/login");
  const olvido = page.getByRole("button", { name: "¿Olvidó su contraseña?" });
  await olvido.click();
  await expect(page.getByText("Escriba su correo y vuelva a pulsar «¿Olvidó su contraseña?».")).toBeVisible();
  await page.getByLabel("Correo", { exact: true }).fill(" Ana@Example.com ");
  await olvido.click();
  await expect(page.getByText("Si existe una cuenta con ese correo, le enviamos un enlace", { exact: false })).toBeVisible();
  expect(pedido).toMatchObject({ requestType: "PASSWORD_RESET", email: "ana@example.com" });
});
