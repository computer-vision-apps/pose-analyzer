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
export type CountStatus = "counted" | "partial" | "unassessable";
export type Run = {
  source: "demo" | "video";
  inference_fps?: number;
  rep_count: number;
  count_status: CountStatus;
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
