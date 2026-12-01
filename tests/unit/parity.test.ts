import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { Analyzer, type Frame, validate, squat } from "../../web/pose";
import type { Smoothing } from "../../web/api";

type Expected = { events: unknown; transitions: unknown; windows: unknown; angles: (number|null)[][] };
type Case = { id:string; aspect:number; duration:number; frontal_ms?:number[]; frames:Frame[]; expected:Record<Smoothing,Expected> };
const cases:Case[] = ["golden","recorded"].flatMap(name=>JSON.parse(readFileSync("fixtures/"+name+".json","utf8")));
for (const c of cases) for (const mode of ["off","ema","median"] as const) {
  test(c.id+" "+mode, () => {
    const a = new Analyzer(c.aspect,mode);
    for (const frame of c.frames) a.step(frame,c.frontal_ms?.includes(frame.ms));
    const result = a.finish(c.duration), e = c.expected[mode];
    expect(result.reps).toEqual(e.events);
    expect(result.transitions).toEqual(e.transitions);
    expect(result.quality_windows).toEqual(e.windows);
    result.samples.forEach((s,i) => [s.knee,s.hip].forEach((angle,j) => {
      const expected=e.angles[i][j];
      if(expected===null) expect(angle).toBeNull();
      else expect(Math.abs(angle!-expected)).toBeLessThanOrEqual(0.005001);
    }));
  });
}
test("invalid thresholds, indices and timestamps fail closed", () => {
  expect(()=>validate({...squat,standing:95})).toThrow();
  expect(()=>validate({...squat,left:[4,4,5,6]})).toThrow();
  const analyzer=new Analyzer(1,"off");
  analyzer.step({ms:0,joints:{}});
  expect(()=>analyzer.step({ms:0,joints:{}})).toThrow();
});
