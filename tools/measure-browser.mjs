// Use a fresh tab and capture only the four joint coordinates for each side.
import { chromium } from "@playwright/test";
import { build } from "vite";
import { createHash } from "node:crypto";
import { readFile,writeFile,mkdir,stat } from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";

const [clip,standing,bottom]=process.argv.slice(2);
if(!clip || (await stat(clip)).size>24*1024*1024) throw Error("Expected a local clip up to 24 MiB");
const hash=createHash("sha256").update(await readFile(clip)).digest("hex");
await build({configFile:false,logLevel:"error",publicDir:false,build:{outDir:".local/replay-build",emptyOutDir:false,
  lib:{entry:"web/replay.ts",formats:["es"],fileName:()=>"replay.mjs"}}});
const {bestSide,replay,valid,rulesFor,frontal}=await import(pathToFileURL(resolve(".local/replay-build/replay.mjs")));
const calibration=standing!==undefined?{standing:Number(standing),bottom:Number(bottom)}:null;
if(calibration && !valid(calibration)) throw Error("Invalid calibration");
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":"chromium",
  args:["--enable-unsafe-swiftshader"]});
try {
  const page=await browser.newPage({viewport:{width:1340,height:960}});
  await page.addInitScript(()=>{
    window.detections=[];
    window.Worker=class extends Worker {
      constructor(...args){super(...args);this.addEventListener("message",e=>{
        if(e.data.sides) window.detections.push(e.data);
      });}
    };
  });
  await page.goto("http://127.0.0.1:5180/");
  await page.getByLabel("Exercise video").setInputFiles(clip);
  await page.getByRole("checkbox",{name:/I have permission/}).check();
  await page.getByRole("button",{name:"Analyze clip"}).click();
  await page.locator(".metric").first().waitFor({timeout:180000});
  const {rows,width,height,duration}=await page.locator("video").evaluate(v=>({
    rows:window.detections,width:v.videoWidth,height:v.videoHeight,duration:Math.round(v.duration*1000)
  }));
  const side=bestSide(rows,width/height);
  const modes={default:replay(rows,width,height,duration,"ema")};
  if(calibration) modes.calibrated=replay(rows,width,height,duration,"ema",rulesFor(calibration));
  if(Number(await page.locator(".metric").first().innerText())!==modes.default.rep_count) throw Error("UI replay drift");
  const settings={};
  for(const [name,r] of Object.entries(modes)) settings[name]={duration_ms:r.duration_ms,rep_count:r.rep_count,
    assessable_ms:r.assessable_ms,reps:r.reps,transitions:r.transitions,quality_windows:r.quality_windows};
  const record={sha256:hash,browser:browser.version(),aspect:width/height,duration,calibration,settings,
    inference_fps:modes.default.inference_fps,frames:rows.map(r=>r.sides[side]),
    frontal_ms:rows.filter(r=>frontal(r.sides,width/height)).map(r=>r.sides[side].ms)};
  await mkdir(".local/browser",{recursive:true});
  await writeFile(".local/browser/"+hash+".json",JSON.stringify(record)+"\n");
  console.log(JSON.stringify({hash,browser:record.browser,fps:record.inference_fps,frames:rows.length,settings}));
  // Only the licensed, checksum-pinned example supplies the public screenshot.
  if(process.env.POSE_CAPTURE_SCREENSHOT && hash==="874973f65522948c534a98d41468cd983b899ad0b121671090c772e6c5f76d71"){
    await page.getByRole("slider").focus();
    for(let i=0;i<2;i++) await page.keyboard.press("PageUp");
    await page.locator(".workspace").first().screenshot({path:".local/recorded-review.png"});
  }
} finally {await browser.close();}
