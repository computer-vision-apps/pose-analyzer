import type { Run, Sample } from "./api";

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const { width, height } = canvas.getBoundingClientRect();
  const { clientWidth, clientHeight } = canvas;
  if (clientWidth === 0 || clientHeight === 0) return null;
  const density = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  const ctx = canvas.getContext("2d");
  ctx?.setTransform(canvas.width / clientWidth, 0, 0, canvas.height / clientHeight, 0, 0);
  return ctx;
}

function line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

export function drawOverlay(canvas: HTMLCanvasElement, run: Run, sample: Sample | undefined, overlay: boolean) {
  const ctx = context(canvas);
  if (!ctx) return;
  const { clientWidth: width, clientHeight: height } = canvas;
  const scale = Math.min(width / run.media.width, height / run.media.height);
  const w = run.media.width * scale;
  const h = run.media.height * scale;
  if (run.source === "demo") {
    ctx.fillStyle = "#101b19";
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = "#203430";
    for (let x = width % 28 / 2; x < width; x += 28) line(ctx, x, 0, x, height);
    for (let y = height % 28 / 2; y < height; y += 28) line(ctx, 0, y, width, y);
    ctx.strokeStyle = "#45615a";
    line(ctx, width * 0.18, (height - h) / 2 + h * 0.8, width * 0.82, (height - h) / 2 + h * 0.8);
  }
  if (!overlay || !sample?.overlay) return;
  const points = sample.overlay.map(([x, y]) => [(width - w) / 2 + w * x, (height - h) / 2 + h * y]);
  ctx.lineCap = "round";
  for (const [color, size] of [["#101b19", 9], ["#6fe4c0", 4]] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    points.slice(1).forEach(([x, y], index) => line(ctx, points[index][0], points[index][1], x, y));
  }
  for (const [x, y] of points) {
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, 2 * Math.PI);
    ctx.fillStyle = "#e3fff4";
    ctx.fill();
    ctx.strokeStyle = "#173e34";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

export function drawAngles(canvas: HTMLCanvasElement, run: Run, time: number) {
  const ctx = context(canvas);
  if (!ctx) return;
  const { clientWidth: w, clientHeight: h } = canvas;
  const x = (ms: number) => 34 + (w - 44) * ms / run.duration_ms;
  const y = (angle: number) => 14 + (h - 34) * (1 - angle / 180);
  ctx.font = "11px system-ui";
  ctx.fillStyle = "#a7bbb5";
  for (const mark of [0, 45, 90, 135, 180]) {
    ctx.strokeStyle = "#33433e";
    line(ctx, x(0), y(mark), w - 10, y(mark));
    ctx.fillText(mark.toString(), 2, y(mark) + 4);
  }
  for (const window of run.quality_windows) {
    if (window.reason === "assessable") continue;
    ctx.fillStyle = "#564527";
    ctx.fillRect(x(window.start_ms), y(180), x(window.end_ms) - x(window.start_ms), y(0) - y(180));
  }
  for (const [joint, color] of [["knee", "#70e5bd"], ["hip", "#c7b3ff"]] as const) {
    ctx.beginPath();
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.setLineDash(joint === "hip" ? [5, 4] : []);
    let previous: Sample | undefined;
    for (const sample of run.samples) {
      const value = sample[joint];
      if (value !== null) {
        if (previous && previous[joint] !== null && sample.ms - previous.ms <= 250) ctx.lineTo(x(sample.ms), y(value));
        else ctx.moveTo(x(sample.ms), y(value));
      }
      previous = sample;
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = "#f1f7f4";
  ctx.lineWidth = 1;
  line(ctx, x(time), y(180), x(time), y(0));
}
