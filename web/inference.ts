import { squat, type Frame, type Rules } from "./pose";
import { replay } from "./replay";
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
  return { close, ready:(rules:Rules)=>call({root:new URL("./assets/vision",document.baseURI).href,rules}),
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
export async function analyzeFile(file:File,mode:Smoothing,abort:AbortSignal,rules:Rules=squat):Promise<Run> {
  const timeout = AbortSignal.timeout(150_000);
  const signal = AbortSignal.any([abort, timeout]);
  if (file.size>24*1024*1024) throw Error("request_too_large");
  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  signal.throwIfAborted();
  const mp4 = head.length >= 12 && String.fromCharCode(...head.subarray(4, 8)) === "ftyp";
  const webm = head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3 &&
    String.fromCharCode(...head).includes("\x42\x82\x84webm");
  if (!mp4 && !webm) throw Error("unsupported_video");
  const video=document.createElement("video");
  video.muted=true; video.preload="auto";
  const url=URL.createObjectURL(file);
  let worker:ReturnType<typeof detector>|undefined;
  try {
    const loaded=mediaEvent(video,"loadeddata",signal);
    video.src=url;
    await loaded;
    const duration=Math.round(video.duration*1000), {videoWidth:w,videoHeight:h}=video;
    if (!Number.isFinite(duration)||duration<1||duration>60000||Math.min(w,h)<32||Math.max(w,h)>1920||w*h>2073600) throw Error("video_limits");
    worker=detector(signal);await worker.ready(rules);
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
  } catch(error) {
    if(timeout.aborted) throw Error("analysis_timeout");
    throw error;
  } finally {
    worker?.close();video.removeAttribute("src");video.load();URL.revokeObjectURL(url);
  }
}
