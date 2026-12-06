// Use a fresh tab and capture only the four joint coordinates for each side.
// Usage: node tools/measure-browser.mjs CLIP [STANDING BOTTOM]
// Env: POSE_CLIP_ID (label for reports, default the file name), POSE_MEASURE_TIMEOUT_MS (1000-600000, default 180000).
import { chromium } from "@playwright/test";
import { build } from "vite";
import { createHash } from "node:crypto";
import { readFile,writeFile,mkdir,stat } from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {basename,extname,resolve} from "node:path";
import {diagnose,waitBudget} from "./measure-diagnostic.mjs";

const [clip,standing,bottom]=process.argv.slice(2);
if(!clip || (await stat(clip)).size>24*1024*1024) throw Error("Expected a local clip up to 24 MiB");
const budget=waitBudget(process.env.POSE_MEASURE_TIMEOUT_MS);
const clipId=process.env.POSE_CLIP_ID||basename(clip,extname(clip));
const hash=createHash("sha256").update(await readFile(clip)).digest("hex");
await build({configFile:false,logLevel:"error",publicDir:false,build:{outDir:".local/replay-build",emptyOutDir:false,
  lib:{entry:"web/replay.ts",formats:["es"],fileName:()=>"replay.mjs"}}});
const {bestSide,replay,valid,rulesFor,frontal}=await import(pathToFileURL(resolve(".local/replay-build/replay.mjs")));
const {notAssessable}=JSON.parse(await readFile("public/pose-analyzer.model.json","utf8")).locales.en;
const calibration=standing!==undefined?{standing:Number(standing),bottom:Number(bottom)}:null;
if(calibration && !valid(calibration)) throw Error("Invalid calibration");
async function capture(page,wallMs) {
  const {rows,width,height,duration,workerMs}=await page.locator("video").evaluate(v=>({
    rows:window.detections,width:v.videoWidth,height:v.videoHeight,duration:Math.round(v.duration*1000),
    workerMs:window.probe.workerMs
  }));
  const side=bestSide(rows,width/height);
  const modes={default:replay(rows,width,height,duration,"ema")};
  if(calibration) modes.calibrated=replay(rows,width,height,duration,"ema",rulesFor(calibration));
  const shown=(await page.locator(".metric").first().innerText()).trim();
  const expected=modes.default.count_status==="unassessable"?notAssessable:String(modes.default.rep_count);
  if(shown!==expected) throw Error(`UI replay drift: page shows "${shown}", replay gives "${expected}"`);
  const settings={};
  for(const [name,r] of Object.entries(modes)) settings[name]={duration_ms:r.duration_ms,rep_count:r.rep_count,
    count_status:r.count_status,assessable_ms:r.assessable_ms,reps:r.reps,transitions:r.transitions,
    quality_windows:r.quality_windows};
  // Wall-clock time covers decoding, seeking, model start and presentation. Worker time is detection only.
  const timing={wall_ms:wallMs,worker_ms:Math.round(workerMs),decoded_frames:rows.length,
    wall_fps:Number((rows.length*1000/wallMs).toFixed(2))};
  const record={clip_id:clipId,sha256:hash,browser:browser.version(),aspect:width/height,duration,calibration,settings,
    inference_fps:modes.default.inference_fps,timing,frames:rows.map(r=>r.sides[side]),
    frontal_ms:rows.filter(r=>frontal(r.sides,width/height)).map(r=>r.sides[side].ms)};
  await mkdir(".local/browser",{recursive:true});
  await writeFile(".local/browser/"+hash+".json",JSON.stringify(record)+"\n");
  console.log(JSON.stringify({clip_id:clipId,hash,browser:record.browser,fps:record.inference_fps,frames:rows.length,
    timing,count_status:modes.default.count_status,settings}));
  // Only the licensed, checksum-pinned example supplies the public screenshot.
  if(process.env.POSE_CAPTURE_SCREENSHOT && hash==="874973f65522948c534a98d41468cd983b899ad0b121671090c772e6c5f76d71"){
    await page.getByRole("slider").focus();
    for(let i=0;i<2;i++) await page.keyboard.press("PageUp");
    await page.locator(".workspace").first().screenshot({path:".local/recorded-review.png"});
  }
}
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":"chromium",
  args:["--enable-unsafe-swiftshader"]});
let failed=false;
try {
  const page=await browser.newPage({viewport:{width:1340,height:960}});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message.slice(0,200)));
  await page.addInitScript(()=>{
    window.detections=[];
    window.probe={workers:0,ready:false,decoded:0,workerMs:0};
    window.Worker=class extends Worker {
      constructor(...args){super(...args);window.probe.workers++;this.addEventListener("message",e=>{
        if(e.data.ready) window.probe.ready=true;
        if(e.data.sides){window.detections.push(e.data);window.probe.decoded++;window.probe.workerMs+=e.data.inferenceMs;}
      });}
    };
  });
  await page.goto("http://127.0.0.1:5180/");
  await page.getByLabel("Exercise video").setInputFiles(clip);
  await page.getByRole("checkbox",{name:/I have permission/}).check();
  const started=Date.now();
  await page.getByRole("button",{name:"Analyze clip"}).click();
  // Wait for a result or for the app's own failure message, whichever comes first.
  const outcome=await page.waitForFunction(()=>document.querySelector(".metric")?"result":
    document.querySelector('[role="alert"]')?"app-failure":null,null,{timeout:budget,polling:100})
    .then(handle=>handle.jsonValue(),()=>"timeout");
  const wallMs=Date.now()-started;
  if(outcome!=="result") {
    const probe=await Promise.race([page.evaluate(()=>({...window.probe,errors:[],
      alert:document.querySelector('[role="alert"]')?.textContent?.trim()??"",
      status:document.querySelector('[role="status"]')?.textContent?.trim()??""})),
      new Promise(done=>setTimeout(()=>done({workers:0,ready:false,decoded:0,alert:"",status:"page unresponsive"}),5000))]);
    probe.errors=errors;
    failed=true;
    console.error(JSON.stringify(diagnose({clipId,sha256:hash,outcome,elapsedMs:wallMs,budgetMs:budget,probe})));
  } else await capture(page,wallMs);
} finally {await browser.close();}
if(failed) process.exitCode=1;
