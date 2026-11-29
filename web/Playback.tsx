import { useEffect, useRef, useState } from "react";
import type { Run, Sample } from "./api";
import { copy, seconds } from "./content";
import { drawOverlay } from "./graphics";

export function sampleAt(run: Run, ms: number): Sample | undefined {
  let low = 0;
  let high = run.samples.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (run.samples[middle].ms <= ms) low = middle + 1;
    else high = middle;
  }
  return run.samples[low - 1];
}

export type Playhead = { ms: number; update: (ms: number) => void; seek: { ms: number } };

export default function Playback({ run, url, playhead }: { run: Run; url: string | null; playhead: Playhead }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const [overlay, setOverlay] = useState(true);
  const [playbackError, setPlaybackError] = useState(false);
  const latest = useRef(playhead.ms);
  const { ms, update, seek } = playhead;
  const quality = run.quality_windows.find(window => window.start_ms <= ms && ms < window.end_ms);
  const sample = quality?.reason === "assessable" ? sampleAt(run, ms) : undefined;

  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    const render = () => drawOverlay(target, run, sample, overlay);
    render();
    const observer = new ResizeObserver(render);
    observer.observe(target);
    return () => observer.disconnect();
  }, [run, sample, overlay]);

  useEffect(() => {
    latest.current = seek.ms;
    if (video.current && video.current.readyState > 0) video.current.currentTime = seek.ms / 1000;
  }, [seek]);

  useEffect(() => {
    if (!playing) return;
    let animation = 0;
    const from = latest.current;
    const start = performance.now();
    function tick(now: number) {
      const elapsed = video.current ? video.current.currentTime * 1000 : from + now - start;
      const position = Math.min(run.duration_ms - 1, Math.round(elapsed));
      latest.current = position;
      update(position);
      if (!video.current && elapsed >= run.duration_ms - 1) setPlaying(false);
      else animation = requestAnimationFrame(tick);
    }
    animation = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animation);
  }, [playing, run.duration_ms, seek, update]);

  async function togglePlay() {
    if (playing) {
      video.current?.pause();
      setPlaying(false);
      return;
    }
    if (latest.current >= run.duration_ms - 120) {
      latest.current = 0;
      update(0);
      if (video.current) video.current.currentTime = 0;
    }
    try {
      if (video.current) await video.current.play();
      setPlaying(true);
    } catch {
      setPlaybackError(true);
    }
  }

  function scrub(position: number) {
    latest.current = position;
    if (video.current?.readyState) video.current.currentTime = position / 1000;
    update(position);
  }

  function stopAtEnd() {
    latest.current = run.duration_ms - 1;
    update(latest.current);
    setPlaying(false);
  }

  return <div className="player">
    <div className="stage">
      {url && <video ref={video} src={url} muted playsInline preload="metadata"
        aria-label={copy("file")} onLoadedMetadata={event => { event.currentTarget.currentTime = latest.current / 1000; }} onEnded={stopAtEnd} onError={() => {
          setPlaybackError(true);
          setPlaying(false);
        }} />}
      <canvas ref={canvas} aria-hidden="true" />
      {quality?.reason !== "assessable" && <span className="stage-status">{copy("unknown")}</span>}
    </div>
    <div className="play-controls">
      <button className="play-button" type="button" onClick={() => void togglePlay()} disabled={playbackError}
        aria-label={copy(playing ? "pause" : "play")}>
        <span aria-hidden="true">{playing ? "Ⅱ" : "▶"}</span>
      </button>
      <input type="range" min={0} max={run.duration_ms - 1} step={1} value={ms} aria-label={copy("position")}
        aria-valuetext={copy("time", { time: seconds(ms) })} onChange={event => {
          video.current?.pause();
          setPlaying(false);
          scrub(event.currentTarget.valueAsNumber);
        }} onKeyDown={event => {
          const offsets = { ArrowLeft: -50, ArrowDown: -50, ArrowRight: 50, ArrowUp: 50, PageDown: -500, PageUp: 500 };
          if (!Object.hasOwn(offsets, event.key)) return;
          event.preventDefault();
          video.current?.pause();
          setPlaying(false);
          const next = ms + offsets[event.key as keyof typeof offsets];
          scrub(Math.max(0, Math.min(run.duration_ms - 1, next)));
        }} />
      <span className="timecode">{copy("elapsed", { time: seconds(ms), total: seconds(run.duration_ms) })}</span>
      <label className="toggle"><input type="checkbox" checked={overlay}
        onChange={event => setOverlay(event.currentTarget.checked)} />{copy("overlay")}</label>
    </div>
    {playbackError && <p className="message" role="status">{copy("playbackError")}</p>}
  </div>;
}
