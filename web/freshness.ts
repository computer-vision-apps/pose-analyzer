import type { CountStatus } from "./api";
import type { Analyzer } from "./pose";

/** With no analyzed frame for this long, what the camera panel last showed is out of date. */
export const STALE_MS = 1500;
const CHECK_MS = 250;

type PendingFrame = { capturedAt: number; revision: number; gapMs: number | null };

/** Checks on a timer, so a camera that stops delivering frames (and frame callbacks) is still noticed. */
export function watchFreshness(onChange: (stale: boolean) => void, now = () => performance.now()) {
  let last = now(), stale = false, muted = false, revision = 0;
  function set(next: boolean) {
    if (next !== stale) { stale = next; onChange(next); }
  }
  function invalidate() { revision++; set(true); }
  const timer = setInterval(() => { if (!stale && now() - last > STALE_MS) invalidate(); }, CHECK_MS);
  return {
    get muted() { return muted; },
    capture(): PendingFrame {
      const capturedAt = now();
      return { capturedAt, revision, gapMs: stale ? Math.round(capturedAt - last) : null };
    },
    /** An inference from an earlier interval cannot restore tracking, even if the track has already unmuted. */
    present(frame: PendingFrame): boolean {
      if (muted || frame.revision !== revision) return false;
      if (now() - frame.capturedAt > STALE_MS) { invalidate(); return false; }
      last = frame.capturedAt;
      set(false);
      return true;
    },
    mute(value: boolean) {
      muted = value;
      if (value) invalidate();
    },
    stop: () => clearInterval(timer),
  };
}

export type SetSummary = {
  frames: number;
  reps: number;
  status: CountStatus;
  duration_ms: number;
  assessable_ms: number;
};

/** What was observed in the `elapsed` ms of a set. Counts and times only: no video or landmarks. */
export function summarizeSet(analyzer: Analyzer, elapsed: number): SetSummary {
  const last = analyzer.samples.at(-1);
  if (!last) return { frames: 0, reps: 0, status: "unassessable", duration_ms: 0, assessable_ms: 0 };
  const run = analyzer.finish(Math.max(last.ms + 1, Math.round(elapsed)));
  return { frames: run.samples.length, reps: run.rep_count, status: run.count_status,
    duration_ms: run.duration_ms, assessable_ms: run.assessable_ms };
}
