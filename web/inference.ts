import { frontal } from "./calibration";
import { Analyzer, measure, squat, type Frame, type Rules } from "./pose";
import type { Run, Smoothing } from "./api";

export type Detection = { sides:[Frame,Frame]; inferenceMs:number };
export function detector(signal:AbortSignal) {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./detect.worker.ts",import.meta.url));
  let rejectPending:((reason:Error)=>void)|undefined;
  function close() {
    worker.terminate();
    rejectPending?.(new Error("canceled"));
    signal.removeEventListener("abort",close);
  }
  signal.addEventListener("abort",close,{once:true});
  function call<T>(data:object, transfer:Transferable[]=[]):Promise<T> {
    return new Promise((resolve,reject)=>{
      signal.throwIfAborted();
      const timer=setTimeout(()=>fail(new Error("analysis_timeout")),30000);
      const finish=()=>{ clearTimeout(timer); rejectPending=undefined; };
      function fail(e:Error) { finish(); reject(e); }
      rejectPending=fail;
      worker.onerror=()=>fail(new Error("model_unavailable"));
      worker.onmessage=({data})=>{ finish(); if(data.error) reject(new Error(data.error)); else resolve(data); };
      worker.postMessage(data,transfer);
    });
  }
  return { close, ready:()=>call({root:new URL("./assets/vision",document.baseURI).href}),
    async frame(video:HTMLVideoElement,ms:number) {
      const scale=Math.min(1,640/Math.max(video.videoWidth,video.videoHeight));
      const bitmap=await createImageBitmap(video,{resizeWidth:Math.max(1,Math.round(video.videoWidth*scale)),
        resizeHeight:Math.max(1,Math.round(video.videoHeight*scale))});
      if(signal.aborted) {bitmap.close();signal.throwIfAborted();}
      return call<Detection>({bitmap,ms},[bitmap]);
    }};
}
export function mediaEvent(video:HTMLVideoElement,type:string,signal:AbortSignal) {
  return new Promise<void>((resolve,reject)=>{
    signal.throwIfAborted();
    const listeners=new AbortController();
    const options={once:true,signal:listeners.signal};
    const done=()=>{listeners.abort();clearTimeout(timer);};
    const fail=(code:string)=>{done();reject(new Error(code));};
    const timer=setTimeout(()=>fail("analysis_timeout"),10000);
    video.addEventListener(type,()=>{done();resolve();},options);
    video.addEventListener("error",()=>fail("unsupported_video"),options);
    signal.addEventListener("abort",()=>fail("canceled"),options);
  });
}
export function bestSide(rows:Detection[],aspect:number) {
  const scores=[0,0];
  for (const {sides} of rows) sides.forEach((f,i)=>{
    const s=measure(f,aspect);
    if(s.reason==="assessable") scores[i]+=s.confidence;
  });
  return scores[1]>scores[0]?1:0;
}
export function replay(rows:Detection[],width:number,height:number,duration:number,mode:Smoothing,rules:Rules=squat) {
  const aspect=width/height, side=bestSide(rows,aspect);
  const analyzer=new Analyzer(aspect,mode,rules);
  for (const row of rows) analyzer.step(row.sides[side],frontal(row.sides,aspect));
  return {...analyzer.finish(duration),source:"video" as const,media:{width,height},correction:null,
    model:{name:"MediaPipe BlazePose GHUM Lite"}, inference_fps:rows.length*1000/rows.reduce((s,r)=>s+r.inferenceMs,0)};
}
export async function analyzeFile(file:File,mode:Smoothing,signal:AbortSignal,rules:Rules=squat):Promise<Run> {
  if (file.size>24*1024*1024) throw Error("request_too_large");
  const video=document.createElement("video");
  video.muted=true; video.preload="auto";
  const url=URL.createObjectURL(file);
  let worker:ReturnType<typeof detector>|undefined;
  try {
    const loaded=mediaEvent(video,"loadeddata",signal);
    video.src=url;
    await loaded;
    const duration=Math.round(video.duration*1000), {videoWidth:w,videoHeight:h}=video;
    if (!Number.isFinite(duration)||duration<1||duration>60000||Math.max(w,h)>1920||w*h>2073600) throw Error("video_limits");
    worker=detector(signal);await worker.ready();
    const rows:Detection[]=[];
    for(let i=0;Math.round(i*1000/15)<duration;i++) {
      const ms=Math.round(i*1000/15);
      if(i>0) {
        const sought=mediaEvent(video,"seeked",signal);
        video.currentTime=ms/1000;
        await sought;
      }
      rows.push(await worker.frame(video,ms));
    }
    return replay(rows,w,h,duration,mode,rules);
  } finally {
    worker?.close();video.removeAttribute("src");video.load();URL.revokeObjectURL(url);
  }
}
