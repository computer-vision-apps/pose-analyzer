import { expect, test } from "@playwright/test";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Result = { code: number; stdout: string; stderr: string };

// The measurement tool drives its own browser against the preview server that this suite starts.
function measure(clip: string, env: Record<string, string>): Promise<Result> {
  return new Promise(resolve => {
    execFile(process.execPath, ["tools/measure-browser.mjs", clip], { env: { ...process.env, ...env }, timeout: 120_000 },
      (error, stdout, stderr) => resolve({ code: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr }));
  });
}
const lastJson = (text: string) => JSON.parse(text.trim().split("\n").filter(line => line.startsWith("{")).at(-1) ?? "{}");

test.describe("measurement tool diagnostics", () => {
  test.skip(!process.env.POSE_STATIC, "Needs the static preview on port 5180.");
  test.setTimeout(150_000);

  test("a stalled analysis names the clip, stage and decoded frames on a bounded timeout", async () => {
    const started = Date.now();
    const result = await measure("fixtures/blank.mp4", { POSE_MEASURE_TIMEOUT_MS: "1000", POSE_CLIP_ID: "blank-control" });
    expect(result.code).not.toBe(0);
    const diagnostic = lastJson(result.stderr);
    expect(diagnostic).toMatchObject({ clip_id: "blank-control", outcome: "timeout", budget_ms: 1000 });
    expect(["validate-and-decode", "model-start", "first-frame", "inference"]).toContain(diagnostic.stage);
    expect(Number.isInteger(diagnostic.decoded_frames)).toBe(true);
    expect(Date.now() - started).toBeLessThan(60_000);
  });

  test("a clip the app rejects returns its visible failure text without waiting for the budget", async () => {
    const folder = await mkdtemp(join(tmpdir(), "pose-measure-"));
    try {
      const bad = join(folder, "not-a-video.mp4");
      await writeFile(bad, "not a video");
      const result = await measure(bad, { POSE_MEASURE_TIMEOUT_MS: "60000" });
      expect(result.code).not.toBe(0);
      expect(lastJson(result.stderr)).toMatchObject({
        clip_id: "not-a-video", outcome: "app-failure", stage: "validate-and-decode",
        failure_reason: expect.stringContaining("Choose an upright"),
      });
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  test("a finished measurement separates wall-clock time from worker time", async () => {
    const result = await measure("fixtures/blank.mp4", { POSE_CLIP_ID: "blank-control" });
    expect(result.code).toBe(0);
    const summary = lastJson(result.stdout);
    expect(summary).toMatchObject({ clip_id: "blank-control", count_status: "unassessable" });
    expect(summary.timing.wall_ms).toBeGreaterThan(summary.timing.worker_ms);
    expect(summary.timing.decoded_frames).toBe(summary.frames);
    expect(summary.timing.wall_fps).toBeLessThan(summary.fps);
  });
});
