export type Smoothing = "off" | "ema" | "median";
export type Reason = "assessable" | "missing_joints" | "low_visibility" | "invalid_geometry" | "invalid_joints" | "sampling_gap" | "frontal_view";
export type Sample = {
  ms: number;
  knee: number | null;
  hip: number | null;
  confidence: number;
  reason: Reason;
  overlay: [number, number][] | null;
};
export type QualityWindow = { start_ms: number; end_ms: number; reason: Reason };
export type Run = {
  source: "demo" | "video";
  rep_count: number;
  duration_ms: number;
  assessable_ms: number;
  correction: number | null;
  model: { name: string } | null;
  media: { width: number; height: number };
  samples: Sample[];
  quality_windows: QualityWindow[];
  reps: { start_ms: number; bottom_ms: number; end_ms: number }[];
};
export type Session = {
  id: string;
  correction: number | null;
  expires_in_seconds: number;
};

const base = "/api/v1/pose-sessions";
let key: string | undefined;

function resource(id: string): string {
  return `${base}/${encodeURIComponent(id)}`;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  key ??= Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
  const headers = new Headers(options.headers);
  headers.set("X-Pose-Key", key);
  const timeout = AbortSignal.timeout(85_000);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  let response: Response;
  try {
    response = await fetch(path, { ...options, headers, signal, cache: "no-store", credentials: "omit" });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error("offline");
  }
  if (response.status === 204) return undefined as T;
  const payload = await response.json();
  if (!response.ok) throw new Error(typeof payload.detail === "string" ? payload.detail : "error");
  return payload as T;
}

export function createSession(file: File | null, smoothing: Smoothing, signal: AbortSignal) {
  const source = file ? "video" : "demo";
  return request<Session>(`${base}?source=${source}&smoothing=${smoothing}`, {
    method: "POST",
    headers: file ? { "Content-Type": ["video/mp4", "video/webm"].includes(file.type) ? file.type : "application/octet-stream" } : {},
    body: file,
    signal,
  });
}

export function getMetrics(id: string, signal: AbortSignal) {
  return request<Run>(`${resource(id)}/metrics`, { signal });
}

export function correctSession(id: string, count: number | null) {
  return request<Session>(`${resource(id)}/correction`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ count }),
  });
}

export function deleteSession(id: string) {
  return request<void>(resource(id), { method: "DELETE" });
}
