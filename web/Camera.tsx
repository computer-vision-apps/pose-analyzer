import { calibrate,cues,frontal,rulesFor,type Calibration } from "./calibration";
import { useEffect,useRef,useState } from "react";
import { bestSide } from "./replay";
import { detector } from "./inference";
import { summarizeSet, watchFreshness, type SetSummary } from "./freshness";
import { Analyzer } from "./pose";
import { copy,seconds } from "./content";
import type { CountStatus,Sample,Smoothing } from "./api";

function SetReport({set}:{set:SetSummary}) {
  const lost=set.duration_ms-set.assessable_ms;
  return <div className="set-report"><h3>{copy("setHeading")}</h3>
    {set.frames===0 ? <p>{copy("setNoFrames")}</p> : <>
      <p><strong>{copy(set.status==="counted"?"liveCount":set.status==="partial"?"livePartial":"setUnassessable",{count:set.reps})}</strong></p>
      <p>{copy("setTracked",{assessable:seconds(set.assessable_ms),total:seconds(set.duration_ms)})}</p>
      {lost>0 && <p>{copy("setLost",{time:seconds(lost)})}</p>}
    </>}
    <p className="muted">{copy("setNoVideo")}</p></div>;
}

export default function Camera({mode,onBusy,calibration,onCalibration}:{mode:Smoothing;onBusy:(busy:boolean)=>void;
  calibration:Calibration|null;onCalibration:(c:Calibration|null)=>boolean}) {
  const video=useRef<HTMLVideoElement>(null), pending=useRef<AbortController|null>(null);
  const [busy,setBusy]=useState(false),[on,setOn]=useState(false),[message,setMessage]=useState("");
  const [sample,setSample]=useState<Sample>(),[count,setCount]=useState(0),[fps,setFps]=useState([0,0]);
  const [lastCue,setLastCue]=useState(""),[countStatus,setCountStatus]=useState<CountStatus>("unassessable");
  const [stale,setStale]=useState(false),[report,setReport]=useState<SetSummary>();
  useEffect(()=>()=>pending.current?.abort(),[]);
  function onStale(next:boolean) {
    setStale(next);
    if(next) {setSample(undefined);setLastCue("");}
  }
  function stop() {pending.current?.abort();}
  async function start(practice=false) {
    if(pending.current || !video.current) return;
    const ctl=new AbortController(), target=video.current;
    pending.current=ctl;setBusy(true);onBusy(true);setCount(0);setSample(undefined);setFps([0,0]);setLastCue("");
    setCountStatus("unassessable");setStale(false);setReport(undefined);
    setMessage(copy("cameraPrompt"));
    let stream:MediaStream|undefined, worker:ReturnType<typeof detector>|undefined;
    let callback=0, deadline=0;
    let analyzer:Analyzer|undefined, freshness:ReturnType<typeof watchFreshness>|undefined, began=0;
    function release() {
      clearTimeout(deadline);freshness?.stop();
      stream?.getTracks().forEach(t=>t.stop());target.srcObject=null;
      target.cancelVideoFrameCallback?.(callback);worker?.close();
    }
    ctl.signal.addEventListener("abort",release,{once:true});
    try {
      if(!navigator.mediaDevices?.getUserMedia || !target.requestVideoFrameCallback) throw Error("cameraMissing");
      stream=await new Promise<MediaStream>((resolve,reject)=>{
        const cancel=()=>reject(new Error("canceled"));
        ctl.signal.addEventListener("abort",cancel,{once:true});
        navigator.mediaDevices.getUserMedia({video:{width:{ideal:640},height:{ideal:480}},audio:false}).then(result=>{
          ctl.signal.removeEventListener("abort",cancel);
          if(ctl.signal.aborted) result.getTracks().forEach(track=>track.stop());
          else resolve(result);
        },reject);
      });
      ctl.signal.throwIfAborted();
      target.srcObject=stream;
      await Promise.race([
        target.play(),
        new Promise<never>((_, reject) => {
          ctl.signal.addEventListener("abort",()=>reject(Error("canceled")),{once:true});
          deadline=window.setTimeout(()=>reject(Error("cameraMissing")),10_000);
        }),
      ]);
      clearTimeout(deadline);
      ctl.signal.throwIfAborted();
      setOn(true);
      setMessage(copy("cameraLoading"));
      const rules=rulesFor(practice?null:calibration);
      worker=detector(ctl.signal);
      await worker.ready(rules);
      const aspect=target.videoWidth/target.videoHeight;
      const counter=new Analyzer(aspect,mode,rules);
      analyzer=counter;
      setMessage(copy(practice?"calStand":"cameraOn"));
      await new Promise<void>((resolve,reject)=>{
        const track=stream!.getVideoTracks()[0];
        if (track.readyState==="ended") {reject(Error("cameraMissing"));return;}
        deadline=window.setTimeout(resolve,practice?9000:60000);
        track.addEventListener("ended",()=>reject(Error("cameraMissing")),{once:true,signal:ctl.signal});
        ctl.signal.addEventListener("abort",()=>resolve(),{once:true});
        ctl.signal.throwIfAborted();
        const watch=watchFreshness(onStale);
        freshness=watch;began=performance.now();
        track.addEventListener("mute",()=>watch.mute(true),{signal:ctl.signal});
        track.addEventListener("unmute",()=>watch.mute(false),{signal:ctl.signal});
        if(track.muted) watch.mute(true);
        let side:number|undefined, first:number|undefined, previous=-1, frames=0, cost=0;
        // Added to source timestamps, so a source whose clock stands still through a gap cannot hide it.
        let offset=0, rateFrames=0, rateStart=0;
        async function tick(_now:number,meta:VideoFrameCallbackMetadata) {
          try {
            ctl.signal.throwIfAborted();
            if(first===undefined) {first=meta.mediaTime;rateFrames=meta.presentedFrames;}
            const sourceMs=Math.round((meta.mediaTime-first)*1000)+offset;
            const frame=watch.capture();
            const gap=frame.gapMs;
            const ms=gap===null?sourceMs:Math.max(sourceMs,previous+gap);
            if(ms>=(practice?5000:60000)) {resolve();return;}
            if(ms>previous && !watch.muted) {
              const row=await worker!.frame(target,ms);
              ctl.signal.throwIfAborted();
              if(!watch.present(frame)) {callback=target.requestVideoFrameCallback(tick);return;}
              offset+=ms-sourceMs;
              if(gap!==null) {frames=cost=0;rateFrames=meta.presentedFrames;rateStart=ms;}
              const choice=side??bestSide([row],aspect);
              const s=counter.step(row.sides[choice],frontal(row.sides,aspect),gap!==null);
              if(s.reason==="assessable") side=choice;
              if(practice && ms>=2000) setMessage(copy("calMove"));
              const last=counter.cycle.reps.at(-1);
              if(last?.end_ms===ms) {
                const cue=cues(counter.samples,last);
                if(cue) setLastCue(copy("cue",cue));
              }
              setSample(s);setCount(counter.cycle.reps.length);
              setCountStatus(counter.liveCountStatus());
              frames++;cost+=row.inferenceMs;previous=ms;
              setFps([ms>rateStart?(meta.presentedFrames-rateFrames)*1000/(ms-rateStart):0,1000*frames/cost]);
            }
            callback=target.requestVideoFrameCallback(tick);
          } catch(err) {reject(err);}
        }
        callback=target.requestVideoFrameCallback(tick);
      });
      if(practice && !ctl.signal.aborted) {
        const result=calibrate(counter.samples);
        setMessage(copy(!result?"calFailed":onCalibration(result)?"calSaved":"calMemory"));
      } else setMessage(copy("cameraStopped"));
    } catch(e) {
      const name=e instanceof Error?e.name:"";
      setMessage(copy(ctl.signal.aborted?"cameraStopped":name==="NotAllowedError"?"cameraDenied":
        name==="NotReadableError"?"cameraUsed":name==="NotFoundError" || (e instanceof Error&&e.message==="cameraMissing")?
        "cameraMissing":"model_unavailable"));
    } finally {
      if(analyzer && !practice) setReport(summarizeSet(analyzer,performance.now()-began));
      ctl.abort();pending.current=null;setOn(false);setBusy(false);onBusy(false);
    }
  }
  return <section className="panel camera"><h2>{copy("camera")}</h2>
    <p>{copy("cameraHelp")}</p>
    <button className="primary" onClick={busy?stop:()=>void start()}>{copy(busy?"stopCamera":"startCamera")}</button>
    {!busy && <button className="secondary" onClick={()=>void start(true)}>{copy("calibrate")}</button>}
    {calibration && !busy && <><p>{copy("calValues",calibration)}</p><button className="secondary"
      onClick={()=>setMessage(copy(onCalibration(null)?"calReset":"calResetFailed"))}>{copy("resetCalibration")}</button></>}
    <p aria-live="polite" className={on&&stale?"warning":undefined}>{on&&stale?copy("trackingUnavailable"):message}</p>
    <div hidden={!on} className="camera-stage"><video ref={video} playsInline muted />
    {!stale && sample?.overlay && <svg aria-hidden="true" viewBox="0 0 1 1" preserveAspectRatio="none"><polyline
      fill="none" stroke="#6fe4c0" strokeWidth=".009" points={sample.overlay.map(p=>p.join(",")).join(" ")} /></svg>}</div>
    {on && !stale && <><strong aria-live="polite">{copy(countStatus==="counted"?"liveCount":
      countStatus==="partial"?"livePartial":"liveUntracked",{count})}</strong>
      <p>{sample?.reason==="assessable"?copy("liveAngles",{knee:Math.round(sample.knee!),hip:Math.round(sample.hip!)}):copy("unknown")}</p>
      {sample?.reason==="frontal_view" && <p>{copy("frontal_view")}</p>}
      {sample && sample.reason!=="assessable" && sample.reason!=="frontal_view" && <p>{copy("cameraFrame")}</p>}
      {lastCue && <p>{lastCue}</p>}
      <p>{copy("rates",{camera:Math.round(fps[0]),inference:Math.round(fps[1])})}</p></>}
    {!busy && report && <SetReport set={report} />}
  </section>;
}
