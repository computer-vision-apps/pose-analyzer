import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import demo from "../../fixtures/demo.json";
import { summarizeSet, watchFreshness, STALE_MS } from "../../web/freshness";
import { Analyzer, type Frame } from "../../web/pose";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function watched() {
  let clock = 0;
  const changes: boolean[] = [];
  const watch = watchFreshness(stale => changes.push(stale), () => clock);
  const pass = (ms: number) => { for (let spent = 0; spent < ms; spent += 250) { clock += 250; vi.advanceTimersByTime(250); } };
  return { watch, changes, pass };
}

describe("camera freshness", () => {
  it("turns stale on a timer when no frame is analyzed, once, and reports the gap", () => {
    const { watch, changes, pass } = watched();
    pass(STALE_MS);
    expect([changes, watch.capture().gapMs]).toEqual([[], null]);
    pass(3_000);
    expect(changes).toEqual([true]);
    expect(watch.capture().gapMs).toBe(STALE_MS + 3_000);
    expect(watch.present(watch.capture())).toBe(true);
    expect([changes, watch.capture().gapMs]).toEqual([[true, false], null]);
    watch.stop();
  });

  it("is stale at once while muted and ignores frames until unmuted", () => {
    const { watch, changes, pass } = watched();
    const captured = watch.capture();
    watch.mute(true);
    expect(watch.present(captured)).toBe(false);
    expect([changes, watch.muted]).toEqual([[true], true]);
    watch.mute(false);
    expect(changes).toEqual([true]);
    pass(250);
    expect(watch.present(captured)).toBe(false);
    expect(watch.present(watch.capture())).toBe(true);
    expect(changes).toEqual([true, false]);
    watch.stop();
  });

  it("leaves no timer behind", () => {
    const { watch, changes, pass } = watched();
    watch.stop();
    pass(10_000);
    expect([changes, vi.getTimerCount()]).toEqual([[], 0]);
  });
});

describe("end-of-set summary", () => {
  it("a short camera interruption breaks the rep even when frame timestamps are close", () => {
    const continuous = new Analyzer(1, "off"), interrupted = new Analyzer(1, "off");
    for (const frame of demo as Frame[]) {
      continuous.step(frame);
      interrupted.step(frame, false, frame.ms === 1600);
    }
    expect(continuous.finish(6000).rep_count).toBe(1);
    const result = interrupted.finish(6000);
    expect(result.rep_count).toBe(0);
    expect(result.quality_windows).toContainEqual({ start_ms: 1550, end_ms: 1600, reason: "sampling_gap" });
  });

  it("counts the time after the last frame as lost and keeps only counts and times", () => {
    const analyzer = new Analyzer(1, "off");
    for (const frame of demo as Frame[]) analyzer.step(frame);
    const full = summarizeSet(analyzer, 6_000);
    const frozen = summarizeSet(analyzer, 16_000);
    expect(Object.keys(frozen).sort()).toEqual(["assessable_ms", "duration_ms", "frames", "reps", "status"]);
    expect([frozen.duration_ms, frozen.reps, frozen.frames]).toEqual([16_000, full.reps, demo.length]);
    expect(frozen.assessable_ms).toBeLessThanOrEqual(full.assessable_ms);
    expect(frozen.status).toBe("partial");
    expect(frozen.duration_ms - frozen.assessable_ms).toBeGreaterThanOrEqual(10_000);
  });

  it("says nothing was assessed when no frame arrived", () => {
    expect(summarizeSet(new Analyzer(1, "off"), 60_000))
      .toEqual({ frames: 0, reps: 0, status: "unassessable", duration_ms: 0, assessable_ms: 0 });
  });
});
