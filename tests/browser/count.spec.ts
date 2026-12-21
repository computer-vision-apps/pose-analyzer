import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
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

for (const [name, frames] of [["one tracked frame", [4]], ["disjoint tracked frames", [4, 15, 26, 37, 48, 59]]] as const) {
  test(`${name} cannot support a count`, async ({ page }) => {
    await scriptWorker(page, frames);
    await analyze(page);
    await expect(page.locator(".metric").first()).toHaveText("Not assessable");
    await expect(page.getByText(/lost tracking time/i)).toBeVisible();
  });
}

test("a partial clip reports only observed complete reps and lost time", async ({ page }) => {
  await scriptWorker(page, Array.from({ length: 20 }, (_, i) => i + 4));
  await analyze(page);
  await expect(page.getByText("Observed complete reps", { exact: true })).toBeVisible();
  await expect(page.locator(".metric").first()).toHaveText("0");
  await expect(page.getByText(/lost tracking time/i)).toBeVisible();
});

test("corrections last in this review and the downloaded summary survives a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await scriptWorker(page, [4]);
  await analyze(page);
  await page.getByRole("spinbutton", { name: "Reviewed count" }).fill("2");
  await page.getByRole("button", { name: "Save correction" }).press("Enter");
  await expect(page.getByRole("status")).toContainText("until you reload");

  const downloaded = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download summary" }).press("Enter");
  const file = await downloaded;
  expect(file.suggestedFilename()).toBe("pose-summary.json");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Session results" })).toHaveCount(0);
  await expect(page.getByText("Reviewed count: 2")).toHaveCount(0);
  const summary = JSON.parse(await readFile(await file.path(), "utf8"));
  expect(summary).toEqual({
    schema_version: 1, source: "video", estimate: { status: "unassessable", reps: null, observed_complete_reps: 0 },
    correction: 2, coverage: { duration_ms: 6000, assessable_ms: expect.any(Number), lost_ms: expect.any(Number) },
    limitations: expect.any(String),
  });
  expect(summary.coverage.assessable_ms).toBeGreaterThan(0);
  expect(summary.coverage.assessable_ms + summary.coverage.lost_ms).toBe(6000);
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
