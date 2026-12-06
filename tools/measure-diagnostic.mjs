// Describe where a browser measurement stopped, using only what the page and the app already show.
export const DEFAULT_WAIT_MS = 180_000;
export const MIN_WAIT_MS = 1_000;
export const MAX_WAIT_MS = 600_000;

export function waitBudget(raw) {
  if (raw === undefined || raw === "") return DEFAULT_WAIT_MS;
  const ms = Number(raw);
  if (!Number.isInteger(ms) || ms < MIN_WAIT_MS || ms > MAX_WAIT_MS)
    throw Error(`POSE_MEASURE_TIMEOUT_MS must be an integer from ${MIN_WAIT_MS} to ${MAX_WAIT_MS}`);
  return ms;
}

// The app builds the pipeline in this order: validate and decode the file, start the worker and
// model, detect the first frame, then step through the clip.
export function stageOf({ workers, ready, decoded }) {
  if (workers === 0) return "validate-and-decode";
  if (!ready) return "model-start";
  if (decoded === 0) return "first-frame";
  return "inference";
}

export function diagnose({ clipId, sha256, outcome, elapsedMs, budgetMs, probe }) {
  return {
    clip_id: clipId,
    sha256_prefix: sha256.slice(0, 12),
    outcome,
    stage: stageOf(probe),
    decoded_frames: probe.decoded,
    workers_started: probe.workers,
    model_ready: probe.ready,
    failure_reason: probe.alert || null,
    status_text: probe.status || null,
    page_errors: probe.errors,
    elapsed_ms: elapsedMs,
    budget_ms: budgetMs,
  };
}
