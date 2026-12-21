import { expect, test, type Page } from "@playwright/test";
import { fakeCamera, scriptWorker, type ScriptedState } from "./scripted";

const unavailable = /Tracking unavailable/;
const angles = /Knee \d+° · Hip \d+°/;
const liveCount = /(Estimated|Observed complete) reps ·/;

async function begin(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Start camera" }).click();
  await expect(page.getByText(angles)).toBeVisible({ timeout: 20_000 });
}
const freeze = (page: Page, paused: boolean) => page.evaluate(value => {
  (window as unknown as { camera: { paused: boolean } }).camera.paused = value;
}, paused);
const pose = async (page: Page, name: ScriptedState["pose"], ms: number) => {
  await page.evaluate(value => { (window as unknown as { scripted: ScriptedState }).scripted.pose = value; }, name);
  await page.waitForTimeout(ms);
};
const trackEvent = (page: Page, type: "mute" | "unmute") => page.locator("video").evaluate((video, name) => {
  ((video as HTMLVideoElement).srcObject as MediaStream).getVideoTracks()[0].dispatchEvent(new Event(name));
}, type);

test.beforeEach(async ({ page }) => {
  await scriptWorker(page, "standing");
  await fakeCamera(page);
});

test("a frozen stream shows tracking unavailable without stale values, then recovers", async ({ page }) => {
  await begin(page);
  await expect(page.locator(".camera-stage polyline")).toHaveCount(1);
  await freeze(page, true);
  await expect(page.getByText(unavailable)).toBeVisible({ timeout: 4_000 });
  await expect(page.getByText(angles)).toHaveCount(0);
  await expect(page.getByText(/fps · Inference/)).toHaveCount(0);
  await expect(page.getByText(liveCount)).toHaveCount(0);
  await expect(page.locator(".camera-stage polyline")).toHaveCount(0);
  await expect(page.getByText("Camera on", { exact: true })).toHaveCount(0);
  await freeze(page, false);
  await expect(page.getByText("Camera on", { exact: true })).toBeVisible({ timeout: 4_000 });
  await expect(page.getByText(angles)).toBeVisible();
  await expect(page.getByText("Observed complete reps · 0")).toBeVisible();
});

for (const fault of ["freeze", "mute"] as const) {
  test(`an in-flight frame from before ${fault} cannot restore tracking`, async ({ page }) => {
    await begin(page);
    const submitted = await page.evaluate(delay => {
      window.scripted.latencyMs = delay;
      return window.scripted.submitted;
    }, fault === "freeze" ? 2_400 : 900);
    await expect.poll(() => page.evaluate(() => window.scripted.submitted)).toBeGreaterThan(submitted);
    await freeze(page, true);
    if (fault === "mute") {
      await trackEvent(page, "mute");
      await expect(page.getByText(unavailable)).toBeVisible();
      await trackEvent(page, "unmute");
    }
    await expect(page.getByText(unavailable)).toBeVisible({ timeout: 2_000 });
    await expect.poll(() => page.evaluate(() => window.scripted.frames)).toBeGreaterThan(submitted);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(page.getByText(angles)).toHaveCount(0, { timeout: 400 });
    await expect(page.getByText(unavailable)).toBeVisible();
    await page.evaluate(() => { window.scripted.latencyMs = 0; });
    await freeze(page, false);
    await expect(page.getByText(angles)).toBeVisible({ timeout: 4_000 });
  });
}

test("a squat counts, but the two halves around a gap are never joined", async ({ page }) => {
  await begin(page);
  await pose(page, "standing", 600);
  await pose(page, "squat", 500);
  await pose(page, "standing", 600);
  await expect(page.getByText("Estimated reps · 1")).toBeVisible();
  await pose(page, "squat", 500);
  await freeze(page, true);
  await page.waitForTimeout(4_500);
  await pose(page, "standing", 0);
  await freeze(page, false);
  await page.waitForTimeout(1_000);
  await expect(page.getByText("Observed complete reps · 1")).toBeVisible();
});

test("a source whose frame timestamps stand still through a gap still has the gap counted", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLVideoElement.prototype.requestVideoFrameCallback;
    let frames = 0;
    HTMLVideoElement.prototype.requestVideoFrameCallback = function (callback) {
      return original.call(this, (now, meta) => callback(now, { ...meta, mediaTime: ++frames * 0.05 }));
    };
  });
  await begin(page);
  await pose(page, "standing", 600);
  await pose(page, "squat", 500);
  await freeze(page, true);
  await page.waitForTimeout(4_500);
  await pose(page, "standing", 0);
  await freeze(page, false);
  await page.waitForTimeout(1_000);
  await expect(page.getByText("Observed complete reps · 0")).toBeVisible();
});

test("mute hides tracking at once and unmute restores it from new frames", async ({ page }) => {
  await begin(page);
  await trackEvent(page, "mute");
  await expect(page.getByText(unavailable)).toBeVisible({ timeout: 1_000 });
  await page.waitForTimeout(500);
  await expect(page.getByText(angles)).toHaveCount(0);
  await trackEvent(page, "unmute");
  await expect(page.getByText(angles)).toBeVisible({ timeout: 4_000 });
  await expect(page.getByText(unavailable)).toHaveCount(0);
});

test("stopping a frozen set keeps an honest summary and no video; the next set starts clean", async ({ page }) => {
  await page.addInitScript(() => {
    const active = new Set<number>(), set = window.setInterval.bind(window), clear = window.clearInterval.bind(window);
    window.setInterval = ((handler: TimerHandler, ms?: number) => { const id = set(handler, ms); active.add(id); return id; }) as typeof window.setInterval;
    window.clearInterval = ((id?: number) => { active.delete(id!); clear(id); }) as typeof window.clearInterval;
    let urls = 0;
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (value: Blob | MediaSource) => { urls++; return create(value); };
    (window as unknown as { probe: () => number[] }).probe = () => [active.size, urls];
  });
  await begin(page);
  await page.waitForTimeout(1_000);
  await freeze(page, true);
  await expect(page.getByText(unavailable)).toBeVisible({ timeout: 4_000 });
  await page.waitForTimeout(2_000);
  const track = await page.locator("video").evaluateHandle(video => ((video as HTMLVideoElement).srcObject as MediaStream).getVideoTracks()[0]);
  await page.getByRole("button", { name: "Stop camera" }).click();
  await expect(page.getByRole("heading", { name: "Last set" })).toBeVisible();
  await expect(page.getByText("Observed complete reps · 0")).toBeVisible();
  const lost = await page.getByText(/Tracking was unavailable for/).innerText();
  expect(Number(lost.match(/for ([\d.]+) s/)![1])).toBeGreaterThanOrEqual(3);
  await expect(page.getByText("No video was kept.")).toBeVisible();
  await expect(page.getByText(unavailable)).toHaveCount(0);
  expect(await track.evaluate(t => t.readyState)).toBe("ended");
  expect(await page.locator("video").evaluate(video => (video as HTMLVideoElement).srcObject)).toBeNull();
  await freeze(page, false);
  for (let repeat = 0; repeat < 2; repeat++) {
    await page.getByRole("button", { name: "Start camera" }).click();
    await expect(page.getByRole("heading", { name: "Last set" })).toHaveCount(0);
    await expect(page.getByText(angles)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(unavailable)).toHaveCount(0);
    await page.getByRole("button", { name: "Stop camera" }).click();
    await expect(page.getByRole("heading", { name: "Last set" })).toBeVisible();
  }
  await expect.poll(() => page.evaluate(() => (window as unknown as { probe: () => number[] }).probe()))
    .toEqual([0, 0]);
});

test("the one-minute limit ends a frozen set and reports the lost minute", async ({ page }) => {
  await page.clock.install();
  await begin(page);
  await page.clock.runFor(1_000);
  await freeze(page, true);
  await page.clock.fastForward(60_000);
  await expect(page.getByText("Camera stopped.")).toBeVisible();
  const lost = await page.getByText(/Tracking was unavailable for/).innerText();
  expect(Number(lost.match(/for ([\d.]+) s/)![1])).toBeGreaterThanOrEqual(55);
});

test("the unavailable state and summary fit 320 px at 200% text and work from the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/");
  await page.getByRole("button", { name: "Start camera" }).press("Enter");
  await expect(page.getByText(angles)).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await freeze(page, true);
  await expect(page.getByText(unavailable)).toBeVisible({ timeout: 4_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByRole("button", { name: "Stop camera" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Last set" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
