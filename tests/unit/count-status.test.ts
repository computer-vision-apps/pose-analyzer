import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { Analyzer, type Frame } from "../../web/pose";

const standing = (ms: number): Frame => ({
  ms,
  joints: {
    shoulder: { x: 0.5, y: 0.2, confidence: 0.95 },
    hip: { x: 0.5, y: 0.5, confidence: 0.95 },
    knee: { x: 0.5, y: 0.7, confidence: 0.95 },
    ankle: { x: 0.5, y: 0.9, confidence: 0.95 },
  },
});

function run(frames: Frame[], duration: number) {
  const analyzer = new Analyzer(1, "off");
  for (const frame of frames) analyzer.step(frame);
  return analyzer.finish(duration);
}

test("a set with no tracked time is unassessable, not a zero count", () => {
  const result = run(Array.from({ length: 10 }, (_, i) => ({ ms: i * 100, joints: {} })), 1000);
  expect(result.assessable_ms).toBe(0);
  expect(result.rep_count).toBe(0);
  expect(result.count_status).toBe("unassessable");
});

test("a tracked set with zero reps is a true zero count", () => {
  const result = run(Array.from({ length: 10 }, (_, i) => standing(i * 100)), 1000);
  expect(result.assessable_ms).toBeGreaterThan(0);
  expect(result.rep_count).toBe(0);
  expect(result.count_status).toBe("counted");
});

test("short fragments, partial coverage and adequate standing produce different results", () => {
  const samples = Array.from({ length: 60 }, (_, i) => standing(i * 100));
  const withTracking = (hasTracking: (ms: number) => boolean) => run(
    samples.map(frame => hasTracking(frame.ms) ? frame : { ms: frame.ms, joints: {} }), 6000,
  );
  expect(withTracking(ms => ms === 300)).toMatchObject({ count_status: "unassessable", assessable_ms: 100 });
  expect(withTracking(ms => ms % 1000 === 300).count_status).toBe("unassessable");
  expect(withTracking(ms => ms < 1000)).toMatchObject({ count_status: "partial", rep_count: 0 });
  expect(withTracking(ms => ms !== 1000).count_status).toBe("partial");
  expect(withTracking(ms => ms >= 100).count_status).toBe("counted");
  expect(withTracking(ms => ms >= 300).count_status).toBe("partial");
});

test("frozen fixtures preserve observed reps while exposing gaps", () => {
  const cases: { id: string; aspect: number; duration: number; frames: Frame[]; frontal_ms?: number[] }[] =
    ["golden", "recorded"].flatMap(name => JSON.parse(readFileSync("fixtures/" + name + ".json", "utf8")));
  for (const c of cases) {
    const analyzer = new Analyzer(c.aspect, "off");
    for (const frame of c.frames) analyzer.step(frame, c.frontal_ms?.includes(frame.ms));
    const expected = c.id === "obstruction" ? "unassessable"
      : c.id.startsWith("acceptance_") || c.id === "bodyweight-frames" ? "partial" : "counted";
    expect(analyzer.finish(c.duration).count_status, c.id).toBe(expected);
  }
});
