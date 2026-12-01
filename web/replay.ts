import { Analyzer, measure, squat, type Rules } from "./pose";
import { frontal } from "./calibration";
import type { Detection } from "./inference";
import type { Smoothing } from "./api";
export { rulesFor, valid, frontal } from "./calibration";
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
