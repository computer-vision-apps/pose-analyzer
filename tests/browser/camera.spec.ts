import {test,expect} from "@playwright/test";

test("camera starts on demand, reports both rates and releases tracks",async({page})=>{
  // A clocked canvas supplies a deterministic camera on hosts without capture hardware.
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async()=>{
      const c=document.createElement("canvas"); c.width=320;c.height=240;
      const ctx=c.getContext("2d")!;
      const stream=c.captureStream(20);
      const timer=setInterval(()=>{ctx.fillStyle=Math.floor(performance.now()/100)%2?"#333":"#888";ctx.fillRect(0,0,320,240);
        if(stream.getTracks()[0].readyState==="ended") clearInterval(timer);},50);
      return stream;
    };
  });
  await page.goto("/");
  await page.getByRole("button",{name:"Start camera"}).click();
  await expect(page.getByText("Camera on",{exact:true})).toBeVisible({timeout:30000});
  await expect(page.getByText(/Camera [1-9]\d* fps · Inference [1-9]\d* fps/)).toBeVisible({timeout:20000});
  const track=await page.locator("video").evaluateHandle(v=>(v.srcObject as MediaStream).getVideoTracks()[0]);
  await page.getByRole("button",{name:"Stop camera"}).click();
  await expect(page.getByText("Camera stopped.")).toBeVisible();
  expect(await track.evaluate(t=>t.readyState)).toBe("ended");
});

for(const [name,message] of [["NotAllowedError","permission was denied"],["NotFoundError","unavailable"],["NotReadableError","camera is busy"]]) {
  test(name+" offers recovery",async({page})=>{
    await page.addInitScript(error=>{navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException("",error);};},name);
    await page.goto("/");
    await page.getByRole("button",{name:"Start camera"}).click();
    await expect(page.getByText(new RegExp(message,"i")).first()).toBeVisible();
    await expect(page.getByRole("button",{name:"Start camera"})).toBeEnabled();
  });
}
