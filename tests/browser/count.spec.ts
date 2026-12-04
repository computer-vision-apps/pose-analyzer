import { expect, test } from "@playwright/test";
import { scriptWorker } from "./scripted";

const clip = "fixtures/blank.mp4";

async function analyze(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByLabel("Exercise video").setInputFiles(clip);
  await page.getByRole("checkbox", { name: /I have permission/ }).check();
  await page.getByRole("button", { name: "Analyze clip" }).click();
  await expect(page.getByRole("heading", { name: "Session results" })).toBeVisible({ timeout: 30_000 });
}

test("a clip with no tracked time shows Not assessable instead of a zero count", async ({ page }) => {
  await scriptWorker(page, "none");
  await analyze(page);
  await expect(page.locator(".metric").first()).toHaveText("Not assessable");
  await expect(page.getByText(/not a count of zero/i)).toBeVisible();
  await expect(page.locator(".metric").nth(1)).toHaveText("0%");
  await expect(page.getByText("Estimated reps")).toBeVisible();
});

test("a fully tracked clip with no squats still shows a true zero", async ({ page }) => {
  await scriptWorker(page, "standing");
  await analyze(page);
  await expect(page.locator(".metric").first()).toHaveText("0");
  await expect(page.getByText(/not a count of zero/i)).toHaveCount(0);
  await expect(page.locator(".metric").nth(1)).toHaveText("100%");
});

test("the Not assessable state fits 320 px at 200% text in a wide font", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await scriptWorker(page, "none");
  await analyze(page);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
    document.documentElement.style.fontFamily = 'Verdana, "DejaVu Sans", sans-serif';
  });
  await expect(page.locator(".metric").first()).toHaveText("Not assessable");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
