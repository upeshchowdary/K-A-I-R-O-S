import { chromium } from "@playwright/test";
import { resolve } from "node:path";
import { strict as assert } from "node:assert";
const audio=resolve(process.env.KAIROS_TEST_WAV ?? "../voice/artifacts/open-markets.wav");
const districtCase=process.env.KAIROS_DISTRICT_CASE==="1";
const browser=await chromium.launch({args:["--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream",`--use-file-for-fake-audio-capture=${audio}%noloop`]});
try {
  const context=await browser.newContext({baseURL:"http://127.0.0.1:3400",permissions:["microphone"]});
  const page=await context.newPage();
  await page.goto("/app/ask");
  await page.getByRole("button",{name:"Start local voice",exact:true}).click();
  await page.getByText("Listening locally…",{exact:true}).waitFor();
  // Give the browser time to capture the synthetic spoken WAV.
  await page.waitForTimeout(districtCase?3400:2100);
  const started=performance.now();
  await page.getByRole("button",{name:"Stop recording",exact:true}).click();
  const review=page.getByRole("textbox",{name:"Review voice transcript"});
  await review.waitFor({timeout:35000});
  const transcriptMs=Math.round(performance.now()-started);
  const text=await review.inputValue();
  const correction=districtCase&&!/^show latest prices in guntur[.!]?$/i.test(text.trim());
  if(correction)await review.fill("Show latest prices in Guntur");
  if(!districtCase)assert.match(text,/\bopen markets?\b/i);
  assert.match(new URL(page.url()).pathname,/^\/app\/ask$/);
  if(process.env.KAIROS_TEST_TTS==="1") await page.getByRole("button",{name:"Read reply aloud"}).click();
  const localVoices=await page.evaluate(()=>speechSynthesis.getVoices().filter(v=>v.localService).length);
  const reportPromise=districtCase?page.waitForResponse(r=>r.url().endsWith("/api/voice/command")&&r.request().method()==="POST"&&!r.request().postDataJSON()?.planOnly,{timeout:85000}):null;
  const resultPromise=page.waitForResponse(r=>r.url().endsWith("/api/voice/command")&&r.request().method()==="POST",{timeout:90000});
  const approved=performance.now();
  const approvedBrowser=await page.evaluate(()=>performance.now());
  await page.getByRole("button",{name:"Run reviewed voice command",exact:true}).click();
  const command=await (await resultPromise).json();
  await page.waitForURL(url=>url.pathname==="/app/markets",{timeout:90000});
  if(districtCase){assert.equal(new URL(page.url()).searchParams.get("district"),"Guntur");await page.waitForFunction(()=>[...document.querySelectorAll("select")].some(e=>e.value==="Guntur"));assert.match(command.reply,/Guntur|source:|unavailable/i);}
  const actionMs=Math.round(performance.now()-approved);
  const report=reportPromise?await (await reportPromise).json():null;
  const reportMs=report?Math.round(performance.now()-approved):null;
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("kairos-assistant-session")??"{}").state?.messages?.length??0),0);
  let firstAudioMs=null;
  if(process.env.KAIROS_TEST_TTS==="1"){
    try{
      await page.waitForFunction(()=>performance.getEntriesByName("kairos-voice-first-audio").length>0,{},{timeout:3500});
      firstAudioMs=Math.round(await page.evaluate(()=>performance.getEntriesByName("kairos-voice-first-audio")[0].startTime)-approvedBrowser);
    } catch { /* no local playback callback in this browser */ }
  }
  const neuralAudio=await page.evaluate(()=>performance.getEntriesByName("kairos-voice-neural-start").length>0);
  if(process.env.KAIROS_REQUIRE_NEURAL==="1")assert(neuralAudio,"Browser fell back to system speech");
  const negative=await context.request.post("/api/voice/command",{data:{text:"approve and add 15 bags to my expenses",locale:"en",currentRoute:"/app/markets"}});
  const refused=await negative.json();
  assert.equal(refused.uiActions,undefined);
  assert.match(refused.reply,/didn.t run/);
  console.log(JSON.stringify({input:"synthetic-fake-microphone",command:districtCase?"district report":"open markets",transcript:text,corrected:correction,districtApplied:districtCase?"Guntur":null,reply:command.reply,destination:new URL(page.url()).pathname,stopToEditableTranscriptMs:transcriptMs,approvalToRouteMs:actionMs,reportMs,firstAudioMs,neuralAudio,reportReply:report?.reply??null,localVoices,writeDenied:true}));
} finally {await browser.close();}