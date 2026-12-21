import { chromium } from "@playwright/test";
import { resolve } from "node:path";
import { strict as assert } from "node:assert";
const audio=resolve("../voice/artifacts/open-markets.wav");
const browser=await chromium.launch({args:["--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream",`--use-file-for-fake-audio-capture=${audio}%noloop`]});
try {
 const context=await browser.newContext({baseURL:"http://127.0.0.1:3400",permissions:["microphone"]});
 const page=await context.newPage();
 const calls=[];
 const canonical="Show latest maize prices in Guntur";
 // A simulated backend response isolates the browser's cloud opt-in and
 // canonical report handoff. The real server/provider contract has unit coverage.
 await page.route("**/api/voice/command",async route=>{
   const body=route.request().postDataJSON();
   calls.push(body);
   if(body.planOnly&&body.useGroq){
     await route.fulfill({json:{
       reply:"Opening maize prices for Guntur.",period:"latest",crop:"maize",reportText:canonical,
       uiActions:[{type:"navigate",route:"/app/markets",query:{district:"Guntur",crop:"maize"},label:"Opened Markets"}],
     }});
   } else if(!body.planOnly){await route.fulfill({json:{reply:"Simulated follow-up report."}});}
   else {await route.continue();}
 });
 await page.goto("/app/ask",{waitUntil:"networkidle",timeout:90000});
 async function review(){
   const startMic=page.getByRole("button",{name:"Start local voice",exact:true});
   await startMic.evaluate(e=>new Promise(resolve=>{const check=()=>Object.keys(e).some(k=>k.startsWith("__reactProps"))?resolve():setTimeout(check,50);check();}));
   await startMic.click();
   await page.getByText(/Listening locally/).waitFor({timeout:15000}).catch(async e=>{console.error(await page.getByRole("status").allTextContents());throw e;});
   await page.waitForTimeout(2300);
   await page.getByRole("button",{name:"Stop recording",exact:true}).click();
   const draft=page.getByRole("textbox",{name:"Review voice transcript"});
   await draft.waitFor({timeout:35000});
   await draft.fill("Guntur lo maize rate entha?");
 }
 const run=page.getByRole("button",{name:"Run reviewed voice command",exact:true});
 const consent=page.getByRole("checkbox",{name:/send reviewed text to Groq/});
 await review();
 assert.equal(calls.length,0);
 assert.equal(await consent.isChecked(),false);
 await run.click();
 await page.getByText(/run that command/).last().waitFor();
 assert.equal(calls.length,1);
 assert.equal(calls[0].useGroq,false);
 await review();
 await consent.check();
 const start=performance.now();
 await run.click();
 await page.waitForURL(u=>u.pathname==="/app/markets"&&u.searchParams.get("district")==="Guntur");
 const navMs=Math.round(performance.now()-start);
 await page.getByText("Simulated follow-up report.",{exact:true}).waitFor();
 assert.equal(calls.filter(c=>c.useGroq).length,1);
 assert.equal(calls.at(-1).text,canonical);
 assert.equal(calls.at(-1).useGroq,false);
 console.log(JSON.stringify({localMicReview:true,explicitOptIn:true,mockProviderNavigationMs:navMs,followUpDoesNotResendTranscript:true}));
}finally{await browser.close();}
