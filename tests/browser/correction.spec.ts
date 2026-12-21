import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function exported(page: Page) {
  const downloaded = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download summary" }).click();
  return JSON.parse(await readFile(await (await downloaded).path(), "utf8")).correction;
}

test("an edited correction is never presented as the saved value in the download", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try synthetic sample" }).click();
  const field = page.getByRole("spinbutton", { name: "Reviewed count" });
  const save = page.getByRole("button", { name: "Save correction" });
  await expect(page.getByText("The download includes no correction.")).toBeVisible();

  await field.fill("3");
  await expect(page.getByText(/Unsaved edit\. The download includes no correction/)).toBeVisible();
  expect(await exported(page)).toBeNull();

  await field.fill("4");
  await save.press("Enter");
  await expect(page.getByRole("status")).toContainText("Correction saved");
  await expect(page.getByText("The download includes the saved correction: 4.")).toBeVisible();

  await field.fill("5");
  await expect(page.getByText(/Unsaved edit\. The download still includes the saved correction, 4\./)).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("");
  await expect(page.getByRole("link", { name: "Download summary" })).toHaveAccessibleDescription(/saved correction, 4/);
  expect(await exported(page)).toBe(4);

  await field.fill("");
  await expect(page.getByText(/Unsaved edit\. The download still includes the saved correction, 4\./)).toBeVisible();
  await field.fill("5");
  await save.press("Enter");
  await expect(page.getByText("The download includes the saved correction: 5.")).toBeVisible();
  expect(await exported(page)).toBe(5);

  await page.getByRole("button", { name: "Clear correction" }).click();
  await expect(page.getByText("The download includes no correction.")).toBeVisible();
  expect(await exported(page)).toBeNull();
});

test("saving 4 and then editing to 5 does not leave a saved notice beside the new number", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try synthetic sample" }).click();
  const field = page.getByRole("spinbutton", { name: "Reviewed count" });
  await field.fill("4");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByRole("status")).toContainText("Correction saved");
  await field.fill("5");
  expect(await exported(page)).toBe(4);
  await expect(page.getByRole("status")).toHaveText("");
});
