import {describe,it,expect} from "vitest";
import {createVoiceSession} from "@/lib/voice/session";
import {voiceIntent} from "@/lib/voice/policy";
import {reportedVoiceCrop} from "@/lib/voice/market";
describe("market follow-up, precision and cancellation",()=>{
 it("carries crop/date into an explicit new district",()=>{
  expect(voiceIntent("show yesterday's tomato prices in Guntur")).toMatchObject({kind:"market",crop:"tomato",district:"Guntur",period:"yesterday"});
  expect(voiceIntent("what about Kakinada?", "yesterday","tomato")).toMatchObject({kind:"market",crop:"tomato",district:"Kakinada",period:"yesterday"});
  expect(voiceIntent("show latest tomato prices in Andhra Pradesh")).toMatchObject({kind:"market",crop:"tomato",district:"all"});
  expect(voiceIntent("show chilli prices in Guntur then submit a quote")).toMatchObject({kind:"unsupported"});
 });
 it("asks for a missing district and uses an exact answer without guessing",()=>{
  expect(voiceIntent("Can you show me today's tomato price")).toEqual({kind:"need_district",period:"today",crop:"tomato"});
  expect(voiceIntent("What is the maize price in Guntur?")).toMatchObject({kind:"market",district:"Guntur",crop:"maize"});
  expect(voiceIntent("Kakinada",undefined,undefined,{period:"today",crop:"tomato"})).toMatchObject({kind:"market",district:"Kakinada",crop:"tomato",period:"today"});
  expect(voiceIntent("Kakinada",undefined,undefined)).toMatchObject({kind:"unsupported"});
  expect(voiceIntent("Kakinada and submit",undefined,undefined,{period:"today",crop:"tomato"})).toMatchObject({kind:"unsupported"});
 });
 it("does not conflate paddy with milled rice or tomato with a composite",()=>{
  expect(reportedVoiceCrop("crop.paddy-dhan-common","paddy")).toBe(true);
  expect(reportedVoiceCrop("rice","paddy")).toBe(false);
  expect(reportedVoiceCrop("tomato-sauce","tomato")).toBe(false);
 });
 it("undoes only its own current navigation and retains previous market context",()=>{
  const s=createVoiceSession();
  s.apply("/app/ask","/app/markets?district=Guntur",{period:"yesterday",crop:"tomato"});
  s.apply("/app/markets?district=Guntur","/app/markets?district=Kakinada",{period:"yesterday",crop:"tomato"});
  expect(s.back("/app/money")).toBeUndefined();
  expect(s.context("/app/money")).toBeUndefined();
  expect(s.back("/app/markets?district=Kakinada")).toBe("/app/markets?district=Guntur");
  expect(s.context("/app/markets?district=Guntur")).toEqual({period:"yesterday",crop:"tomato"});
  expect(s.back("/app/markets?district=Guntur")).toBeUndefined();
 });
 it("cancels an obsolete result when a new turn starts",()=>{
  const s=createVoiceSession(),a=s.beginReport(),b=s.beginReport();
  expect(a.aborted).toBe(true);
  expect(b.aborted).toBe(false);
  s.cancelReport();
  expect(b.aborted).toBe(true);
 });
});
