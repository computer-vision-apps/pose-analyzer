import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { existsSync } from "node:fs";

const root = "/api/v1/pose-sessions";
const key = "a".repeat(64);
const mediaPath = process.env.POSE_TEST_VIDEO ?? "fixtures/blank.mp4";

test("health, owner-scoped API, validated correction, deletion and local boundary", async ({ request }) => {
  const health = await request.get("/health/live");
  expect(await health.json()).toEqual({ project: "pose-analyzer", status: "ok" });
  expect((await request.post(`${root}?source=demo`)).status()).toBe(401);
  expect((await request.post(`${root}?source=demo`, { headers: { Origin: "https://example.org", "X-Pose-Key": key } })).status()).toBe(403);
  expect((await request.post(`${root}?source=demo`, { headers: { Host: "example.org", "X-Pose-Key": key } })).status()).toBe(403);
  expect((await request.post(`${root}?source=demo`, {
    headers: { "Sec-Fetch-Site": "cross-site", "X-Pose-Key": key },
  })).status()).toBe(403);

  const headers = { "X-Pose-Key": key };
  const created = await request.post(`${root}?source=demo`, { headers });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  expect((await request.get(`${root}/${id}/metrics`)).status()).toBe(401);
  expect((await request.get(`${root}/${id}/metrics`, { headers: { "X-Pose-Key": "b".repeat(64) } })).status()).toBe(404);
  expect((await request.delete(`${root}/${id}`, { headers: { "X-Pose-Key": "b".repeat(64) } })).status()).toBe(404);
  expect((await request.patch(`${root}/${id}/correction`, { headers, data: { count: true } })).status()).toBe(422);
  expect((await request.patch(`${root}/${id}/correction`, { headers, data: { count: -1 } })).status()).toBe(422);
  const updated = await request.patch(`${root}/${id}/correction`, { headers, data: { count: 0 } });
  expect(await updated.json()).toMatchObject({ rep_count: 1, count_status: "partial", correction: 0 });
  expect((await request.get(`${root}/${id}`, { headers })).headers()["cache-control"]).toBe("no-store");
  expect((await request.delete(`${root}/${id}`, { headers })).status()).toBe(204);
  expect((await request.get(`${root}/${id}/metrics`, { headers })).status()).toBe(404);
});

test("synthetic review, chart alternative, controls, correction and delete", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try synthetic sample" }).click();
  await expect(page.getByRole("heading", { name: "Session results" })).toBeFocused();
  await expect(page.getByText("5.1 of 6 seconds")).toBeVisible();
  const overlay = page.getByRole("checkbox", { name: "Skeleton overlay" });
  await overlay.uncheck();
  await expect(overlay).not.toBeChecked();
  await overlay.check();
  const play = page.getByRole("button", { name: "Play", exact: true });
  await play.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "4.2–5.1 s" }).click();
  await expect(page.locator(".stage-status")).toHaveText("Cannot assess");
  await page.getByRole("slider").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("slider")).toHaveValue("4250");
  await page.getByRole("button", { name: "4.2–5.1 s" }).click();
  await expect(page.getByRole("slider")).toHaveValue("4200");
  await page.getByText("Show angle measurements", { exact: true }).click();
  await expect(page.getByRole("table", { name: "Joint angles" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "4.2Unavailable" }).first()).toContainText("Cannot assess");
  await page.getByRole("spinbutton", { name: "Reviewed count" }).fill("2");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText("Reviewed count: 2")).toBeVisible();
  await expect(page.locator(".metric").first()).toHaveText("1");
  await page.getByRole("button", { name: "Clear correction" }).click();
  await expect(page.getByText("Reviewed count: 2")).toHaveCount(0);
  await page.getByRole("button", { name: "Delete session", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Delete session", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: "Delete session" }).click();
  await expect(page.getByRole("status")).toHaveText("Session deleted.");
  await expect(page.getByLabel("Exercise video")).toBeFocused();
});

test("narrow reflow, keyboard focus and axe", async ({ page,baseURL }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const errors: string[] = [];
  const outside: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    if (!request.url().startsWith(baseURL+"/")) outside.push(request.url());
  });
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to session" })).toBeFocused();
  await page.getByRole("button", { name: "Try synthetic sample" }).click();
  await expect(page.getByRole("heading", { name: "Session results" })).toBeVisible();
  await page.getByText("Show angle measurements", { exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze()).violations).toEqual([]);
  expect(errors).toEqual([]);
  expect(outside).toEqual([]);
  await page.getByRole("button", { name: "Delete session", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete session" }).click();
});

// Linux runners fall back to DejaVu Sans, which is wider than Segoe UI. A fixed wide stack
// makes the 200% text check fail the same way on every platform when a row cannot wrap.
const wideFonts = 'Verdana, "DejaVu Sans", sans-serif';

test("200% text in a wide font keeps intake and review inside 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/");
  const widen = () => page.evaluate(fonts => {
    document.documentElement.style.fontSize = "200%";
    document.documentElement.style.fontFamily = fonts;
  }, wideFonts);
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  await widen();
  expect(await width(), "intake").toBe(320);
  await page.getByRole("button", { name: "Try synthetic sample" }).click();
  await expect(page.getByRole("heading", { name: "Session results" })).toBeVisible();
  await page.getByText("Show angle measurements", { exact: true }).click();
  expect(await width(), "review with angle table").toBe(320);
  await page.getByRole("button", { name: "4.2–5.1 s" }).click();
  await page.getByRole("spinbutton", { name: "Reviewed count" }).fill("2");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText("Reviewed count: 2")).toBeVisible();
  expect(await width(), "review with reviewed count and gap selected").toBe(320);
  await page.getByRole("button", { name: "Delete session", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete session" }).click();
});

test("the overlay and chart use the full canvas at 200% zoom", async ({ page }) => {
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto("/");
  await page.getByRole("button", { name: "Try synthetic sample" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Session results" })).toBeFocused();
  await page.evaluate(() => { document.documentElement.style.zoom = "2"; });
  await page.getByRole("slider").press("ArrowRight");
  for (const selector of [".stage canvas", ".angles canvas"]) {
    await expect.poll(() => page.locator(selector).evaluate((canvas: HTMLCanvasElement) => {
      const transform = canvas.getContext("2d")?.getTransform();
      if (!transform) return Number.POSITIVE_INFINITY;
      return Math.max(Math.abs(transform.a * canvas.clientWidth - canvas.width),
        Math.abs(transform.d * canvas.clientHeight - canvas.height));
    })).toBeLessThan(1);
  }
});

test("bad upload is recoverable and user can cancel a pending transfer", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Exercise video").setInputFiles({
    name: "bad.mp4", mimeType: "video/mp4", buffer: Buffer.from("not a video"),
  });
  const button = page.getByRole("button", { name: "Analyze clip" });
  await expect(button).toBeDisabled();
  await page.getByRole("checkbox", { name: /I have permission/ }).check();
  await button.click();
  await expect(page.getByRole("alert")).toContainText("Choose an upright");
  // Hold the local model load until the cancel button interrupts it.
  if (!existsSync(mediaPath)) return;
  await page.getByLabel("Exercise video").setInputFiles(mediaPath);
  let release!: () => void;
  const delay = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/assets/vision/**", async route => {
    await delay;
    await route.abort().catch(() => {});
  });
  await button.click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Analysis canceled.");
  release();
  await expect(button).toBeEnabled();
});

test("prerecorded bytes reach CPU model and the same-origin review", async ({ page }) => {
  test.skip(!existsSync(mediaPath), "Generate the integration clip and install the optional local model.");
  test.setTimeout(90_000);
  await page.goto("/");
  await page.getByLabel("Exercise video").setInputFiles(mediaPath);
  await page.getByRole("checkbox", { name: /I have permission/ }).check();
  const sent:string[]=[];
  page.context().on("request", r=>{
    if(r.method()!=="GET" || (r.url().startsWith("http") && new URL(r.url()).origin!==new URL(page.url()).origin))
      sent.push(r.url());
  });
  await page.getByRole("button", { name: "Analyze clip" }).click();
  await expect(page.getByText(/Inference [0-9]+ fps/)).toBeVisible({timeout:60000});
  if(process.env.POSE_EXPECTED_REPS || !process.env.POSE_TEST_VIDEO)
    await expect(page.locator(".metric").first()).toHaveText(process.env.POSE_EXPECTED_REPS??"Not assessable");
  if(!process.env.POSE_TEST_VIDEO) await expect(page.locator(".metric").nth(1)).toHaveText("0%");
  expect(sent).toEqual([]);
  await expect(page.getByText("Prerecorded clip")).toBeVisible();
  await expect(page.locator("video")).toHaveAttribute("src", /^blob:/);
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect.poll(() => page.locator("video").evaluate(video => video.currentTime)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Delete session", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete session" }).click();
  await expect(page.locator("video[src]")).toHaveCount(0);
});
