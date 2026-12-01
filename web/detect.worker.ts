import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import { squat, type Frame } from "./pose";

let detector:PoseLandmarker;
self.onmessage = async ({data}: MessageEvent<{root:string}|{bitmap:ImageBitmap;ms:number}>) => {
  try {
    if ("root" in data) {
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
      if (points?.length===33) squat[side].forEach((index,i)=>{
        const p=points[index];
        joints[squat.joints[i]]={x:p.x,y:p.y,confidence:p.visibility};
      });
      return {ms:data.ms,joints};
    });
    self.postMessage({sides,inferenceMs:performance.now()-start});
  } catch { self.postMessage({error:"model_unavailable"}); }
  finally { if ("bitmap" in data) data.bitmap.close(); }
};
