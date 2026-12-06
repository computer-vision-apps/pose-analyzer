import { expect, test } from "vitest";
import { diagnose, stageOf, waitBudget } from "../../tools/measure-diagnostic.mjs";

const probe = (over: object = {}) => ({ workers: 0, ready: false, decoded: 0, workerMs: 0, alert: "", status: "",
  errors: [] as string[], ...over });

test("stage names where a stalled analysis stopped", () => {
  expect(stageOf(probe())).toBe("validate-and-decode");
  expect(stageOf(probe({ workers: 1 }))).toBe("model-start");
  expect(stageOf(probe({ workers: 1, ready: true }))).toBe("first-frame");
  expect(stageOf(probe({ workers: 1, ready: true, decoded: 12 }))).toBe("inference");
});

test("a timeout diagnostic carries clip id, stage, decoded frames and the visible reason", () => {
  const d = diagnose({
    clipId: "bodyweight", sha256: "ab".repeat(32), outcome: "timeout", elapsedMs: 1003, budgetMs: 1000,
    probe: probe({ workers: 1, ready: true, decoded: 41, status: "Analyzing clip…" }),
  });
  expect(d).toMatchObject({
    clip_id: "bodyweight", sha256_prefix: "abababababab", outcome: "timeout", stage: "inference",
    decoded_frames: 41, failure_reason: null, status_text: "Analyzing clip…", elapsed_ms: 1003, budget_ms: 1000,
  });
});

test("the app's own failure text is surfaced verbatim", () => {
  const d = diagnose({
    clipId: "bad", sha256: "00".repeat(32), outcome: "app-failure", elapsedMs: 80, budgetMs: 180000,
    probe: probe({ alert: "Choose an upright H.264 MP4 or VP8/VP9 WebM clip." }),
  });
  expect(d.failure_reason).toBe("Choose an upright H.264 MP4 or VP8/VP9 WebM clip.");
  expect(d.stage).toBe("validate-and-decode");
});

test("the wait budget is bounded and defaults to three minutes", () => {
  expect(waitBudget(undefined)).toBe(180_000);
  expect(waitBudget("1000")).toBe(1000);
  for (const bad of ["999", "600001", "abc", "1.5", "-1"]) expect(() => waitBudget(bad)).toThrow(/POSE_MEASURE_TIMEOUT_MS/);
});
