import { test, expect } from "@playwright/test";

test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });

test("phone editors fit, touch steps edit, portable FM plays and survives reload", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Deep kick, paso 2", exact: true }).tap();
  await expect(page.getByRole("button", { name: "Deep kick, paso 2", exact: true })).toHaveAttribute("aria-pressed", "true");
  for (const name of ["Playlist", "Piano roll", "Mezclador", "Secuenciador"]) {
    await page.getByRole("tab", { name, exact: true }).tap();
    expect(await page.locator(".daw-window.focused").evaluate((node) => node.getBoundingClientRect().right <= innerWidth)).toBe(true);
  }
  await page.getByRole("menuitem", { name: "AÑADIR", exact: true }).tap();
  await page.getByRole("menuitem", { name: /Instrumento/ }).tap();
  await page.getByLabel("Preset de StudioWav FM").selectOption("2");
  await page.getByRole("button", { name: /StudioWav FM.*Añadir/ }).tap();
  await page.getByRole("button", { name: "Mostrar navegador", exact: true }).tap();
  await page.getByRole("tab", { name: "Secuenciador", exact: true }).tap();
  await page.getByRole("button", { name: "Mostrar navegador", exact: true }).tap();
  await page.locator(".mini-master > span").evaluate((node: HTMLElement) => {
    node.dataset.peak = "0";
    new MutationObserver(() => node.dataset.peak = String(Math.max(+node.dataset.peak!, parseFloat(node.style.width))))
      .observe(node, { attributes: true, attributeFilter: ["style"] });
  });
  await page.getByRole("button", { name: "Escuchar StudioWav FM", exact: true }).tap();
  await expect.poll(async () => +(await page.locator(".mini-master > span").getAttribute("data-peak"))!).toBeGreaterThan(2);
  await page.waitForTimeout(900);
  await page.reload();
  await expect(page.getByRole("button", { name: "Escuchar StudioWav FM", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
