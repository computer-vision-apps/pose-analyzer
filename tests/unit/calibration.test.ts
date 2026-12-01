import {expect,test} from "vitest";
import {calibrate,cues,frontal,rulesFor,valid} from "../../web/calibration";
import type {Sample} from "../../web/api";
const samples:Sample[]=Array.from({length:51},(_,i)=>({ms:i*100,knee:i===35?88:179,hip:i===35?110:171,
  overlay:null,reason:"assessable",confidence:1}));
test("calibration needs standing, descent and return, bounds both angles",()=>{
  expect(calibrate(samples)).toEqual({standing:170,bottom:95});
  expect(calibrate(samples.slice(0,38))).toBeNull();
  expect(calibrate(samples.map(s=>({...s,knee:160})))).toBeNull();
  expect(calibrate(samples.filter(s=>s.ms<2400 || s.ms>2900))).toBeNull();
  expect(calibrate(samples.map(s=>({...s,knee:s.ms>=3500?98:s.knee})))).toBeNull();
  expect(valid({standing:999,bottom:50})).toBe(false);
  expect(rulesFor(null).standing).toBe(160);
  expect(cues(samples,{start_ms:2200,end_ms:4800})).toEqual({depth:88,descent:1.3,ascent:1.3});
});
test("wide bilateral chain flags a frontal view only with reliable points",()=>{
  const side=(x:number,confidence=1)=>({ms:0,joints:{hip:{x,y:.6,confidence},shoulder:{x,y:.3,confidence}}});
  expect(frontal([side(.3),side(.7)],1)).toBe(true);
  expect(frontal([side(.3),side(.32)],1)).toBe(false);
  expect(frontal([side(.3),side(.7,.1)],1)).toBe(false);
});
