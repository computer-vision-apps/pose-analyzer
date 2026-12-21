import { cues } from "./calibration";
import { useEffect, useRef, useState } from "react";
import type { Run } from "./api";
import { copy, seconds } from "./content";
import { drawAngles } from "./graphics";
import Playback, { sampleAt } from "./Playback";

function degrees(value: number | null | undefined) {
  return value == null ? copy("unavailable") : copy("degree", { angle: value });
}

function summaryDownload(run: Run): string {
  const summary = {
    schema_version: 1,
    source: run.source,
    estimate: {
      status: run.count_status,
      reps: run.count_status === "counted" ? run.rep_count : null,
      observed_complete_reps: run.rep_count,
    },
    correction: run.correction,
    coverage: {
      duration_ms: run.duration_ms,
      assessable_ms: run.assessable_ms,
      lost_ms: run.duration_ms - run.assessable_ms,
    },
    limitations: copy("summaryLimitations"),
  };
  return `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(summary, null, 2) + "\n")}`;
}

function Angles({ run, ms }: { run: Run; ms: number }) {
  const graph = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = graph.current;
    if (!canvas) return;
    const draw = () => drawAngles(canvas, run, ms);
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [run, ms]);
  return <section className="panel angles">
    <h2>{copy("angles")}</h2>
    <p className="muted">{copy("angleCaption")}</p>
    <div className="legend" aria-hidden="true">
      <span><i className="knee-key" />{copy("knee")}</span>
      <span><i className="hip-key" />{copy("hip")}</span>
      <span><i className="gap-key" />{copy("unknown")}</span>
    </div>
    <canvas ref={graph} aria-hidden="true" />
    <div className="time-axis" aria-hidden="true"><span>{copy("time", { time: 0 })}</span>
      <span>{copy("time", { time: seconds(run.duration_ms) })}</span></div>
    <details>
      <summary>{copy("angleTable")}</summary>
      <div className="table-scroll" tabIndex={0} role="region" aria-label={copy("angleTable")}>
        <table aria-label={copy("angles")}><thead><tr>
          <th scope="col">{copy("timeHeader")}</th><th scope="col">{copy("knee")}</th><th scope="col">{copy("hip")}</th>
          <th scope="col">{copy("confidenceHeader")}</th><th scope="col">{copy("stateHeader")}</th>
        </tr></thead><tbody>
          {run.samples.map(sample => <tr key={sample.ms}>
            <td>{seconds(sample.ms)}</td><td>{degrees(sample.knee)}</td><td>{degrees(sample.hip)}</td>
            <td>{sample.reason === "missing_joints" || sample.reason === "invalid_joints"
              ? copy("unavailable") : copy("percent", { value: Math.round(sample.confidence * 100) })}</td>
            <td>{copy(sample.reason === "assessable" ? "good" : "unknown")}</td>
          </tr>)}
        </tbody></table>
      </div>
    </details>
  </section>;
}

function repCue(run:Run,rep:Run["reps"][number]) {
  const cue=cues(run.samples,rep);
  return cue?copy("cue",cue):null;
}
function Quality({ run, onSeek }: { run: Run; onSeek: (ms: number) => void }) {
  const gaps = run.quality_windows.filter(window => window.reason !== "assessable");
  return <section className="panel">
    <h2>{copy("qualityHeading")}</h2>
    {gaps.length === 0 ? <p className="muted">{copy("noGaps")}</p> :
      <ul className="reading-list">{gaps.map(window => <li key={window.start_ms}>
        <button type="button" className="jump" onClick={() => onSeek(window.start_ms)}>
          {copy("qualityRange", { start: seconds(window.start_ms), end: seconds(window.end_ms) })}
        </button>
        <div><strong className="warning">{copy("unknown")}</strong><p className="muted">{copy(window.reason)}</p></div>
      </li>)}</ul>}
    <h3>{copy("repHeading")}</h3>
    {run.reps.length === 0 ? <p className="muted">{copy("noReps")}</p> :
      <ul className="reading-list reps">{run.reps.map((rep, index) => <li key={rep.end_ms}>
        <button type="button" className="jump" onClick={() => onSeek(rep.bottom_ms)}>
          {copy("repRange", { number: index + 1, start: seconds(rep.start_ms), end: seconds(rep.end_ms) })}
        </button>
        <span>{repCue(run,rep)}</span>
      </li>)}</ul>}
  </section>;
}

type Props = {
  run: Run;
  url: string | null;
  onCorrect: (count: number | null) => void;
  onEdit: () => void;
  onDelete: () => void;
};

// The download holds the saved correction. Say so whenever the field shows something else.
function exportNote(saved: number | null, field: string) {
  const edited = field.trim() === "" ? saved !== null : Number(field) !== saved;
  if (saved === null) return copy(edited ? "downloadUnsavedNone" : "downloadNoCorrection");
  return copy(edited ? "downloadUnsaved" : "downloadIncludes", { count: saved });
}

export default function Review({ run, url, onCorrect, onEdit, onDelete }: Props) {
  const [ms, setMs] = useState(0);
  const [seek, setSeek] = useState({ ms: 0 });
  const [count, setCount] = useState(String(run.correction ?? ""));
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const quality = run.quality_windows.find(window => window.start_ms <= ms && ms < window.end_ms);
  const sample = quality?.reason === "assessable" ? sampleAt(run, ms) : undefined;
  const score = quality && !["missing_joints", "invalid_joints", "sampling_gap"].includes(quality.reason)
    ? sampleAt(run, ms)?.confidence : undefined;
  function jump(target: number) {
    setMs(target);
    setSeek({ ms: target });
  }
  return <>
    <div className="session-title">
      <h2 ref={heading} tabIndex={-1}>{copy("results")}</h2>
      <span className="tag">{copy(run.source === "demo" ? "demoSource" : "videoSource")}</span>
    </div>
    <div className="workspace">
      <Playback run={run} url={url} playhead={{ ms, update: setMs, seek }} />
      <section className="panel assay" aria-label={copy("current")}>
        <div className="summary-grid">
          <div><h3>{copy(run.count_status === "partial" ? "observedReps" : "estimate")}</h3>
            {run.count_status === "unassessable"
              ? <><p className="metric metric-word">{copy("notAssessable")}</p>
                <p className="muted">{copy("notAssessableHelp")}</p></>
              : <p className="metric">{run.rep_count}</p>}
            {run.count_status === "partial" && <p className="muted">{copy("partialHelp")}</p>}
            {run.correction !== null && <p className="muted">{copy("reviewed", { count: run.correction })}</p>}</div>
          <div><h3>{copy("assessable")}</h3>
            <p className="metric">{copy("percent", { value: Math.round(100 * run.assessable_ms / run.duration_ms) })}</p>
            <p className="muted">{copy("summary", { assessable: seconds(run.assessable_ms), total: seconds(run.duration_ms) })}</p>
            {run.assessable_ms < run.duration_ms && <p className="muted">
              {copy("lostTime", { time: seconds(run.duration_ms - run.assessable_ms) })}</p>}
          </div>
        </div>
        <div className="playhead-title"><h3>{copy("current")}</h3>
          <span className={sample ? "status good" : "status warning"}>{copy(sample ? "good" : "unknown")}</span></div>
        <dl className="metrics-list">
          <div><dt>{copy("knee")}</dt><dd>{degrees(sample?.knee)}</dd></div>
          <div><dt>{copy("hip")}</dt><dd>{degrees(sample?.hip)}</dd></div>
          <div><dt>{copy("visibility")}</dt><dd>{score === undefined ? copy("unavailable")
            : copy("percent", { value: Math.round(score * 100) })}</dd></div>
        </dl>
        <p className="muted small">{copy("uncertainty")}</p>
        {run.inference_fps!==undefined && <p>{copy("fileFps",{fps:Math.round(run.inference_fps)})}</p>}
        <p className="provenance">{run.model ? copy("model", { name: run.model.name }) : copy("demoModel")}</p>
      </section>
    </div>
    <div className="workspace analysis">
      <Angles run={run} ms={ms} />
      <Quality run={run} onSeek={jump} />
    </div>
    <section className="panel human">
      <div><h2>{copy("correction")}</h2><p className="muted">{copy("correctionHelp")}</p></div>
      <form className="correction-form" onSubmit={event => {
        event.preventDefault();
        if (count !== "") onCorrect(Number(count));
      }}>
        <label>{copy("reviewedLabel")}<input type="number" min={0} max={100} step={1} required value={count}
          onChange={event => { setCount(event.currentTarget.value); onEdit(); }} /></label>
        <button className="secondary" type="submit">{copy("save")}</button>
        {run.correction !== null && <button className="secondary" type="button"
          onClick={() => { onCorrect(null); setCount(""); }}>{copy("clear")}</button>}
      </form>
      <p className="muted small" id="download-note" aria-live="polite">{exportNote(run.correction, count)}</p>
      <div className="form-actions">
        <a className="secondary summary-download" href={summaryDownload(run)} download="pose-summary.json"
          aria-describedby="download-note">
          {copy("downloadSummary")}</a>
        <button className="danger" type="button" onClick={onDelete}>{copy("deletion")}</button>
      </div>
    </section>
  </>;
}
