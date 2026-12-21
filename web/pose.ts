import raw from "../definitions/squat.json";
import schema from "../definitions/exercise.schema.json";
import type { CountStatus, QualityWindow, Run, Sample, Smoothing } from "./api";

const MAX_GAP_MS = 250;

export type Rules = typeof raw;
export function validate(d: Rules): Rules {
  if (Object.keys(d).sort().join() !== [...schema.required].sort().join() || typeof d.id !== "string" || !d.id)
    throw Error("Invalid exercise definition");
  for (const key of ["joints", "left", "right"] as const) {
    const values = d[key];
    if (!Array.isArray(values) || values.length !== 4 || new Set<string | number>(values).size !== 4 ||
      values.some(v => key === "joints" ? typeof v !== "string" || !v :
        typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 32)) throw Error("Invalid joint chain");
  }
  for (const [k, spec] of Object.entries(schema.properties)) {
    const v = d[k as keyof Rules];
    if ("minimum" in spec && (typeof v !== "number" || !Number.isInteger(v) ||
      v < spec.minimum || v > spec.maximum)) throw Error("Invalid exercise threshold");
  }
  if (!(d.bottom < d.ascent && d.ascent < d.descent && d.descent < d.standing &&
    d.flexed < d.extended && d.holdMs <= d.minMs && d.minMs < d.maxMs)) throw Error("Invalid cycle ordering");
  return d;
}
export const squat = validate(raw);
export type Point = { x: number; y: number; confidence: number };
export type Frame = { ms: number; joints: Record<string, Point> };
export function angle(a: Point, b: Point, c: Point, aspect = 1) {
  const x = (a.x-b.x)*aspect, y = a.y-b.y, u = (c.x-b.x)*aspect, v = c.y-b.y;
  const first = Math.hypot(x,y), second = Math.hypot(u,v);
  if ((!Number.isFinite(first) || !Number.isFinite(second)) || Math.min(first,second) <= 1e-6) return null;
  return Math.acos(Math.max(-1,Math.min(1,(x/first)*(u/second)+(y/first)*(v/second))))*180/Math.PI;
}
export function measure(f: Frame, aspect: number, rules = squat): Sample {
  const points = rules.joints.map(name => f.joints[name]);
  const s: Sample = { ms:f.ms, knee:null, hip:null, reason:"missing_joints", confidence:0, overlay:null };
  if (points.some(p => !p)) return s;
  if (points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y) || !(p.confidence>=0 && p.confidence<=1)))
    return {...s, reason:"invalid_joints"};
  s.confidence = Math.min(...points.map(p=>p.confidence));
  if (s.confidence < 0.6 || points.some(p => p.x<0 || p.y<0 || p.x>1 || p.y>1)) return {...s, reason:"low_visibility"};
  const [a,b,c,d] = points;
  const knee = angle(b,c,d,aspect), hip = angle(a,b,c,aspect);
  if (knee === null || hip === null) return {...s, reason:"invalid_geometry"};
  return {...s,knee,hip,reason:"assessable",overlay:points.map(p=>[p.x,p.y])};
}

export class Filter {
  private history: [number, number][] = [];
  constructor(private mode: Smoothing) {}
  apply(ms: number, value: number) {
    if (this.mode === "off") return value;
    if (this.mode === "ema") {
      const last = this.history.pop();
      if (last) value = last[1] + (1-Math.exp(-(ms-last[0])/90))*(value-last[1]);
    }
    this.history.push([ms,value]);
    if (this.mode === "ema") return value;
    this.history = this.history.filter(([t])=>ms-t<=180);
    const sorted = this.history.map(([,v])=>v).sort((a,b)=>a-b);
    return (sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2;
  }
}
export class LandmarkFilter {
  private axes = new Map<string, [Filter, Filter]>();
  constructor(private mode: Smoothing) {}
  reset() { this.axes.clear(); }
  apply(frame: Frame): Frame {
    const joints: Frame["joints"] = {};
    for (const [name,p] of Object.entries(frame.joints)) {
      const axes = this.axes.get(name) ?? [new Filter(this.mode), new Filter(this.mode)];
      this.axes.set(name,axes);
      joints[name] = {...p,x:axes[0].apply(frame.ms,p.x),y:axes[1].apply(frame.ms,p.y)};
    }
    return {ms:frame.ms,joints};
  }
}
export class Cycle {
  state = "seeking_up";
  reps: Run["reps"] = [];
  private anchor: number | null = null;
  private started = 0;
  private bottom: number | null = null;
  private risen = false;
  constructor(private rules: Rules) {}
  reset() { this.state = "seeking_up"; this.anchor = this.bottom = null; this.risen = false; }
  step(ms:number,knee:number,hip:number) {
    const d = this.rules, standing = knee>=d.standing && hip>=d.extended;
    if (this.state === "seeking_up") {
      if (!standing) this.anchor = null;
      else if (this.anchor === null) this.anchor = ms;
      else if (ms-this.anchor >= d.anchorMs) this.state = "up";
    } else if (this.state === "up") {
      if (knee<=d.descent) { this.started = ms; this.state = "descending"; }
    } else if (ms-this.started>d.maxMs) this.reset();
    else if (standing) {
      if (this.risen && this.bottom !== null && ms-this.started>=d.minMs)
        this.reps.push({start_ms:this.started,bottom_ms:this.bottom,end_ms:ms});
      this.reset();
      this.anchor = ms;
    } else if (this.state === "descending" && knee<=d.bottom && hip<=d.flexed) {
      this.state = "down"; this.bottom = ms;
    } else if (this.state === "down" && knee>=d.ascent) {
      if (this.bottom !== null && ms-this.bottom>=d.holdMs) { this.state = "ascending"; this.risen = true; }
      else { this.state = "descending"; this.bottom = null; }
    } else if (this.state === "ascending" && knee<=d.bottom) {
      this.state = "down"; this.bottom = hip<=d.flexed ? ms : null; this.risen = false;
    }
  }
}

function countEvidence(windows: readonly QualityWindow[], duration: number, minimum: number, reps: number) {
  let assessable_ms = 0, longestUsable = 0, lost = 0, longestLost = 0;
  let interrupted = false;
  for (const window of windows) {
    const span = window.end_ms - window.start_ms;
    if (window.reason === "assessable") {
      interrupted ||= assessable_ms > 0 && lost > 0;
      assessable_ms += span;
      longestUsable = Math.max(longestUsable, span);
      lost = 0;
    } else {
      lost += span;
      longestLost = Math.max(longestLost, lost);
    }
  }
  let count_status: CountStatus = "partial";
  if (longestUsable < minimum && reps === 0) count_status = "unassessable";
  else if (!interrupted && assessable_ms * 10 >= duration * 9 && longestLost <= MAX_GAP_MS) count_status = "counted";
  return { assessable_ms, count_status };
}

export class Analyzer {
  readonly cycle: Cycle;
  readonly samples: Sample[] = [];
  readonly transitions: {ms:number;state:string}[] = [];
  private windows: QualityWindow[] = [];
  private filter: LandmarkFilter;
  constructor(private aspect:number, mode:Smoothing, private rules=squat) {
    if (!Number.isFinite(aspect) || aspect<=0) throw Error("Invalid aspect");
    this.cycle = new Cycle(rules);
    this.filter = new LandmarkFilter(mode);
  }
  private cover(end:number, windows:QualityWindow[], interrupted=false) {
    const prev = this.samples.at(-1), start = prev?.ms ?? 0;
    if (end<=start) return;
    const reason = !prev || interrupted || end-start>MAX_GAP_MS ? "sampling_gap" : prev.reason;
    const last = windows.at(-1);
    if (last?.reason === reason) last.end_ms = end;
    else windows.push({start_ms:start,end_ms:end,reason});
  }
  step(f:Frame, frontal=false, interrupted=false) {
    const prev = this.samples.at(-1);
    if (!Number.isSafeInteger(f.ms) || f.ms<0 || (prev && f.ms<=prev.ms)) throw Error("Invalid frame timestamp");
    this.cover(f.ms,this.windows,interrupted);
    const before = this.cycle.state;
    if (prev && (interrupted || f.ms-prev.ms>MAX_GAP_MS)) { this.cycle.reset(); this.filter.reset(); }
    let s = measure(f,this.aspect,this.rules);
    if (frontal && s.reason==="assessable") s = {...s,knee:null,hip:null,overlay:null,reason:"frontal_view"};
    if (s.reason==="assessable") s = measure(this.filter.apply(f),this.aspect,this.rules);
    if (s.knee===null || s.hip===null) { this.cycle.reset(); this.filter.reset(); }
    else this.cycle.step(s.ms,s.knee,s.hip);
    if (before!==this.cycle.state) this.transitions.push({ms:f.ms,state:this.cycle.state});
    this.samples.push(s);
    return s;
  }
  liveCountStatus(): CountStatus {
    const duration = this.samples.at(-1)?.ms ?? 0;
    return countEvidence(this.windows, duration, this.rules.anchorMs + this.rules.minMs, this.cycle.reps.length).count_status;
  }
  finish(duration:number) {
    if (!Number.isSafeInteger(duration) || duration <= (this.samples.at(-1)?.ms ?? 0)) throw Error("Invalid duration");
    const quality_windows = this.windows.map(w=>({...w}));
    this.cover(duration,quality_windows);
    const rep_count = this.cycle.reps.length;
    const evidence = countEvidence(quality_windows, duration, this.rules.anchorMs + this.rules.minMs, rep_count);
    return {duration_ms:duration, rep_count, reps:this.cycle.reps,
      samples:this.samples, transitions:this.transitions, quality_windows, ...evidence};
  }
}
