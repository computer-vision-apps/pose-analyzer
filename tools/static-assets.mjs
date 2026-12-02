import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const model = "pose_landmarker_lite.task";
const digest = "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a";
const directory = "dist/assets/vision";
await mkdir(directory, {recursive:true});
async function copyVerified(name, bytes, hash) {
  if (createHash("sha256").update(bytes).digest("hex") !== hash) throw Error("Integrity check failed: "+name);
  await writeFile(join(directory,name),bytes);
}
let bytes;
try { bytes=await readFile(join(".local",model)); }
catch (e) {
  if (e.code!=="ENOENT") throw e;
  const response=await fetch("https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/"+model,
    {signal:AbortSignal.timeout(60000)});
  if (!response.ok) throw Error("Model download failed: "+response.status);
  bytes=Buffer.from(await response.arrayBuffer());
}
await copyVerified(model,bytes,digest);
const hashes=JSON.parse(await readFile("definitions/web-assets.json","utf8"));
for (const [name,hash] of Object.entries(hashes)) {
  await copyVerified(name,await readFile(join("node_modules/@mediapipe/tasks-vision/wasm",name)),hash);
}

const hosts=JSON.parse(await readFile("vercel.json","utf8"));
await writeFile("dist/_headers","/*\n"+hosts.headers[0].headers.map(h=>"  "+h.key+": "+h.value).join("\n")+"\n");
await writeFile("dist/.nojekyll","");
const license = await readFile("licenses/MediaPipe-Apache-2.0.txt", "utf8");
await writeFile(join(directory, "LICENSE.txt"), license.replaceAll("\r\n", "\n"));
