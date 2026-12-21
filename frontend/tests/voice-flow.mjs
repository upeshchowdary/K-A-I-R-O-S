import { chromium } from "@playwright/test";
import { resolve } from "node:path";
import { strict as assert } from "node:assert";
const audio=resolve("../voice/artifacts/open-markets.wav");
const browser=await chromium.launch({args:["--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream",`--use-file-for-fake-audio-capture=${audio}%noloop`]});
try{
 const context=await browser.newContext({baseURL:"http://127.0.0.1:3400",permissions:["microphone"]});
 const page=await context.newPage();
 const steps=[];
 await page.goto("/app/ask");
 async function reviewed(command){
   await page.getByRole("button",{name:"Start local voice",exact:true}).click();
   await page.getByText("Listening locally…",{exact:true}).waitFor();
   await page.waitForTimeout(2000);
   await page.getByRole("button",{name:"Stop recording",exact:true}).click();
   const review=page.getByRole("textbox",{name:"Review voice transcript"});
   await review.waitFor({timeout:35000});
   // Intentionally edit the real mic transcript to isolate the reviewed-command contract.
   await review.fill(command);
   const wait=page.waitForResponse(r=>r.url().endsWith("/api/voice/command")&&r.request().postDataJSON()?.planOnly);
   const start=performance.now();
   await page.getByRole("button",{name:"Run reviewed voice command",exact:true}).click();
   const reply=await (await wait).json();
   return {reply,ms:()=>Math.round(performance.now()-start)};
 }
 const check=async (district,crop)=>{
   await page.waitForURL(u=>u.searchParams.get("district")===district && u.searchParams.get("crop")===crop);
   await page.waitForFunction(({district})=>[...document.querySelectorAll("select")].some(e=>e.value===district),{district});
 };
 let run=await reviewed("Show latest maize prices in Guntur");
 await check("Guntur","maize"); steps.push({task:"maize in Guntur",ms:run.ms()});
 run=await reviewed("What about Kakinada?");
 await check("Kakinada","maize");
 steps.push({task:"follow-up preserves maize",ms:run.ms()});
 run=await reviewed("Undo that");
 await check("Guntur","maize");steps.push({task:"undo restores district and crop",ms:run.ms()});
 const beforeQuestion=page.url();
 run=await reviewed("What's the onion price?");
 assert.match(run.reply.reply,/which district/i);
 assert.equal(page.url(),beforeQuestion);
 assert.equal(run.reply.uiActions,undefined);
 run=await reviewed("Kakinada");
 await check("Kakinada","onion");
 steps.push({task:"clarification answer keeps onion",ms:run.ms()});
 const bad=await context.request.post("/api/voice/command",{data:{text:"delete the current farm records",locale:"en",currentRoute:"/app/markets",planOnly:true}});
 assert.equal((await bad.json()).uiActions,undefined);
 console.log(JSON.stringify({steps,reviewedSyntheticTranscript:true,writeDenied:true}));
}finally{await browser.close();}
