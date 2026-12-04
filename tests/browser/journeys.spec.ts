import { expect, test } from "@playwright/test";
import { scriptWorker, type ScriptedState } from "./scripted";

declare global { interface Window { scripted: ScriptedState } }

const wideFonts = 'Verdana, "DejaVu Sans", sans-serif';

test("camera denied, then allowed, then stopped, at 320 px with 200% text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  // The first request is refused. The second one succeeds with a clocked canvas as a stand-in camera.
  await page.addInitScript(() => {
    let calls = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      if (++calls === 1) throw new DOMException("", "NotAllowedError");
      const canvas = document.createElement("canvas");
      canvas.width = 320; canvas.height = 240;
      const context = canvas.getContext("2d")!;
      const stream = canvas.captureStream(20);
      const timer = setInterval(() => {
        context.fillStyle = Math.floor(performance.now() / 100) % 2 ? "#333" : "#888";
        context.fillRect(0, 0, 320, 240);
        if (stream.getTracks()[0].readyState === "ended") clearInterval(timer);
      }, 50);
      return stream;
    };
  });
  await page.goto("/");
  const start = page.getByRole("button", { name: "Start camera" });
  await start.click();
  await expect(page.getByText(/permission was denied/i)).toBeVisible();
  await expect(start).toBeEnabled();
  await page.evaluate(fonts => {
    document.documentElement.style.fontSize = "200%";
    document.documentElement.style.fontFamily = fonts;
  }, wideFonts);
  expect(await page.evaluate(() => document.documentElement.scrollWidth), "denied message").toBe(320);

  await start.click();
  await expect(page.getByText("Camera on", { exact: true })).toBeVisible({ timeout: 30_000 });
  const track = await page.locator("video").evaluateHandle(v => (v.srcObject as MediaStream).getVideoTracks()[0]);
  await page.getByRole("button", { name: "Stop camera" }).click();
  await expect(page.getByText("Camera stopped.")).toBeVisible();
  expect(await track.evaluate(t => t.readyState)).toBe("ended");
  await expect(page.getByRole("button", { name: "Start camera" })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth), "stopped state").toBe(320);
});

test("a file analysis canceled part-way stops its worker, keeps the form and can be rerun", async ({ page }) => {
  await scriptWorker(page, "standing", 120);
  await page.goto("/");
  await page.getByLabel("Exercise video").setInputFiles("fixtures/blank.mp4");
  await page.getByRole("checkbox", { name: /I have permission/ }).check();
  const analyze = page.getByRole("button", { name: "Analyze clip" });
  await analyze.click();
  await expect.poll(() => page.evaluate(() => window.scripted.frames), { timeout: 20_000 }).toBeGreaterThanOrEqual(3);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Analysis canceled.");
  await expect(page.getByRole("heading", { name: "Session results" })).toHaveCount(0);
  expect(await page.evaluate(() => window.scripted.terminated), "worker stopped").toBeGreaterThanOrEqual(1);
  const framesAtCancel = await page.evaluate(() => window.scripted.frames);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => window.scripted.frames), "no frames after cancel").toBe(framesAtCancel);
  await expect(analyze).toBeEnabled();
  await expect(page.getByLabel("Exercise video")).toBeEnabled();

  await page.evaluate(() => { window.scripted.latencyMs = 0; });
  await analyze.click();
  await expect(page.getByRole("heading", { name: "Session results" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".metric").first()).toHaveText("0");
});
