import { squat, type Frame, type Rules } from "./pose";
import type { Sample } from "./api";

export type Calibration={standing:number;bottom:number};
const key="pose.squat.calibration.v1";
export function valid(c:Calibration|null):c is Calibration {
  return !!c && Number.isInteger(c.standing) && c.standing>=150 && c.standing<=170 &&
    Number.isInteger(c.bottom) && c.bottom>=95 && c.bottom<=115;
}
export function readCalibration():Calibration|null {
  try {const c=JSON.parse(localStorage.getItem(key)??"null"); return valid(c)?c:null;} catch {return null;}
}
export function saveCalibration(c:Calibration|null) {
  try {
    if(c) localStorage.setItem(key,JSON.stringify(c)); else localStorage.removeItem(key);
    return true;
  } catch {return false;}
}
export function rulesFor(c:Calibration|null):Rules {return valid(c)?{...squat,...c}:squat;}
export function calibrate(samples:Sample[]):Calibration|null {
  const first=samples[0]?.ms;
  if(first===undefined || samples.at(-1)!.ms-first<4900 || samples.some((s,i)=>s.knee===null || s.hip===null ||
    (i>0 && s.ms-samples[i-1].ms>250))) return null;
  const stand=samples.filter(s=>s.ms-first<2000);
  const move=samples.slice(stand.length);
  if(stand.length<8 || move.length<8 || stand.some(s=>s.knee!<150 || s.hip!<145)) return null;
  const angles=stand.map(s=>s.knee!).sort((a,b)=>a-b);
  const median=angles[Math.floor(angles.length/2)];
  const deepest=move.reduce((best,s)=>s.knee!<best.knee!?s:best);
  const end=move.at(-1)!;
  if(deepest.knee!>120 || deepest.hip!>135 || end.knee!<median-12 || end.hip!<145 ||
    deepest.ms-move[0].ms<250 || end.ms-deepest.ms<250) return null;
  return {standing:Math.max(150,Math.min(170,Math.round(median-8))),
    bottom:Math.max(95,Math.min(115,Math.round(deepest.knee!+5)))};
}
// Width across the shoulders and hips, expressed in projected torso lengths.
export function frontal([left,right]:[Frame,Frame],aspect:number) {
  const [ls,lh,rs,rh]=[left.joints.shoulder,left.joints.hip,right.joints.shoulder,right.joints.hip];
  if([ls,lh,rs,rh].some(p=>!p || !(p.confidence>=0.6))) return false;
  const torso=(Math.hypot((ls.x-lh.x)*aspect,ls.y-lh.y)+Math.hypot((rs.x-rh.x)*aspect,rs.y-rh.y))/2;
  return torso>1e-6 && aspect*(Math.abs(ls.x-rs.x)+Math.abs(lh.x-rh.x))/(2*torso)>0.72;
}
export function cues(samples:Sample[],rep:{start_ms:number;end_ms:number}) {
  const cycle=samples.filter(s=>s.ms>=rep.start_ms && s.ms<=rep.end_ms && s.knee!==null);
  if(!cycle.length) return null;
  const deepest=cycle.reduce((a,b)=>a.knee!<=b.knee!?a:b);
  return {depth:Math.round(deepest.knee!),descent:(deepest.ms-rep.start_ms)/1000,ascent:(rep.end_ms-deepest.ms)/1000};
}
