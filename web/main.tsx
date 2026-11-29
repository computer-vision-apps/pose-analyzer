import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { correctSession, createSession, deleteSession, getMetrics } from "./api";
import type { Run, Session, Smoothing } from "./api";
import { copy, errorCopy } from "./content";
import Review from "./Review";
import "./style.css";

type Active = { run: Run; session: Session; url: string | null };

function failure(error: unknown) {
  return errorCopy(error instanceof Error ? error.message : "error");
}

function App() {
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [smoothing, setSmoothing] = useState<Smoothing>("ema");
  const [working, setWorking] = useState<"demo" | "video" | null>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [locked, setLocked] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const choose = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef(false);
  const activeUrl = active?.url;
  const activeId = active?.session.id;
  const expiry = active?.session.expires_in_seconds;

  useEffect(() => () => { if (activeUrl) URL.revokeObjectURL(activeUrl); }, [activeUrl]);
  useEffect(() => {
    if (active || !restoreFocus.current) return;
    restoreFocus.current = false;
    choose.current?.focus();
  }, [active]);
  useEffect(() => {
    if (!activeId || expiry === undefined) return;
    const timer = window.setTimeout(() => {
      restoreFocus.current = true;
      setActive(null);
      setError("");
      setMessage(copy("expired"));
    }, (expiry + 1) * 1000);
    return () => window.clearTimeout(timer);
  }, [activeId, expiry]);

  async function load(video: File | null) {
    if (pending.current) return;
    setError("");
    setMessage("");
    if (video && video.size > 24 * 1024 * 1024) {
      setError(copy("request_too_large"));
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setWorking(video ? "video" : "demo");
    let created: Session | undefined;
    try {
      created = await createSession(video, smoothing, controller.signal);
      const run = await getMetrics(created.id, controller.signal);
      setActive({ run, session: created, url: video ? URL.createObjectURL(video) : null });
      setFile(null);
      setConsent(false);
      setMessage(copy("done"));
    } catch (problem) {
      if (created) void deleteSession(created.id).catch(() => undefined);
      if (controller.signal.aborted) setMessage(copy("canceled"));
      else setError(failure(problem));
    } finally {
      pending.current = null;
      setWorking(null);
    }
  }

  async function correct(count: number | null) {
    if (!active || locked) return;
    setLocked(true);
    setError("");
    setMessage("");
    try {
      const result = await correctSession(active.session.id, count);
      setActive(current => current?.session.id === result.id
        ? { ...current, session: result, run: { ...current.run, correction: result.correction } } : current);
      setMessage(copy(count === null ? "cleared" : "saved"));
    } catch (problem) {
      setError(failure(problem));
    } finally {
      setLocked(false);
    }
  }

  async function remove() {
    if (!active || locked) return;
    setLocked(true);
    setError("");
    setMessage("");
    try {
      await deleteSession(active.session.id);
      restoreFocus.current = true;
      setActive(null);
      setMessage(copy("deleted"));
    } catch (problem) {
      if (problem instanceof Error && problem.message === "session_missing") {
        restoreFocus.current = true;
        setActive(null);
        setMessage(copy("expired"));
      } else setError(failure(problem));
    } finally {
      dialog.current?.close();
      setLocked(false);
    }
  }

  return <>
    <a className="skip" href="#session">{copy("skip")}</a>
    <header className="top"><div className="shell top-inner">
      <div className="brand"><span className="mark" aria-hidden="true"><i /><i /><i /></span>{copy("brand")}</div>
      <span className="local"><span aria-hidden="true" />{copy("privacy")}</span>
    </div></header>
    <main className="shell" id="session">
      <div className="intro"><span className="tag">{copy("movement")}</span><h1>{copy("title")}</h1><p>{copy("intro")}</p></div>
      <div className="notices">
        <p role="status">{message}</p>
        {error && <p className="message error" role="alert">{error}</p>}
      </div>
      {active ? <Review key={active.session.id} run={active.run} url={active.url} locked={locked}
        onCorrect={value => void correct(value)} onDelete={() => dialog.current?.showModal()} /> :
        <section className="panel intake">
          <div className="intake-copy"><h2>{copy("emptyTitle")}</h2><p>{copy("emptyDescription")}</p>
            <button type="button" className="secondary" onClick={() => void load(null)} disabled={working !== null}>
              {copy(working === "demo" ? "sampleWorking" : "demo")}
            </button></div>
          <form onSubmit={event => {
            event.preventDefault();
            if (file && consent) void load(file);
          }}>
            <h2>{copy("uploadTitle")}</h2>
            <label>{copy("file")}<input ref={choose} type="file" accept=".mp4,.webm,video/mp4,video/webm"
              aria-describedby="file-help" onChange={event => setFile(event.currentTarget.files?.[0] ?? null)}
              disabled={working !== null} required /></label>
            <p id="file-help" className="muted small">{copy("uploadHelp")}</p>
            <label>{copy("smoothing")}<select value={smoothing} disabled={working !== null}
              onChange={event => setSmoothing(event.currentTarget.value as Smoothing)}>
              {(["ema", "median", "off"] as const).map(mode => <option key={mode} value={mode}>{copy(mode)}</option>)}
            </select></label>
            <label className="consent"><input type="checkbox" checked={consent} disabled={working !== null}
              onChange={event => setConsent(event.currentTarget.checked)} required />{copy("consent")}</label>
            <p className="muted small">{copy("storage")}</p>
            <div className="form-actions">
              <button className="primary" type="submit" disabled={!file || !consent || working !== null}>
                {copy(working === "video" ? "working" : "analyze")}
              </button>
              {working && <button type="button" className="secondary" onClick={() => pending.current?.abort()}>
                {copy("cancel")}
              </button>}
            </div>
          </form>
        </section>}
      <details className="method"><summary>{copy("method")}</summary><p className="muted">{copy("methodBody")}</p></details>
      <footer>{copy("footnote")}</footer>
      <dialog ref={dialog} aria-labelledby="delete-title" onCancel={event => { if (locked) event.preventDefault(); }}>
        <h2 id="delete-title">{copy("deletion")}</h2><p>{copy("confirm")}</p>
        <div className="form-actions">
          <button type="button" className="secondary" disabled={locked} onClick={() => dialog.current?.close()}>
            {copy("keep")}</button>
          <button type="button" className="danger" disabled={locked} onClick={() => void remove()}>
            {copy("deletion")}</button>
        </div>
      </dialog>
    </main>
  </>;
}

document.title = copy("title");
createRoot(document.getElementById("root")!).render(<App />);
