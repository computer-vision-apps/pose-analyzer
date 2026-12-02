import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import { type Frame, type Rules } from "./pose";

let detector:PoseLandmarker;
let rules:Rules;
self.onmessage = async ({data}: MessageEvent<{root:string;rules:Rules}|{bitmap:ImageBitmap;ms:number}>) => {
  try {
    if ("root" in data) {
      rules=data.rules;
      const files=await FilesetResolver.forVisionTasks(data.root);
      detector=await PoseLandmarker.createFromOptions(files,{
        baseOptions:{modelAssetPath:data.root+"/pose_landmarker_lite.task",delegate:"CPU"},
        runningMode:"VIDEO",numPoses:1,outputSegmentationMasks:false,
      });
      self.postMessage({ready:true});
      return;
    }
    const start=performance.now();
    const points=detector.detectForVideo(data.bitmap,data.ms).landmarks[0];
    const sides = (["left","right"] as const).map(side => {
      const joints:Frame["joints"]={};
      if (points?.length===33) rules[side].forEach((index,i)=>{
        const p=points[index];
        joints[rules.joints[i]]={x:p.x,y:p.y,confidence:p.visibility};
      });
      return {ms:data.ms,joints};
    });
    self.postMessage({sides,inferenceMs:performance.now()-start});
  } catch { self.postMessage({error:"model_unavailable"}); }
  finally { if ("bitmap" in data) data.bitmap.close(); }
};
