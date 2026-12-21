import {describe,it,expect} from "vitest";
import {PauseEndpoint} from "@/lib/voice/endpoint";
const rate=16000, frame=(level:number)=>new Float32Array(480).fill(level);
describe("local pause endpoint",()=>{
 it("never endpoints on call setup silence or a short spike",()=>{
  const e=new PauseEndpoint();
  for(let i=0;i<50;i++)expect(e.push(frame(.003),rate)).toBe(false);
  expect(e.push(frame(.5),rate)).toBe(false);
  for(let i=0;i<50;i++)expect(e.push(frame(0),rate)).toBe(false);
 });
 it("waits through a short pause and completes once after sustained audio",()=>{
  const e=new PauseEndpoint();
  for(let i=0;i<10;i++)expect(e.push(frame(.08),rate)).toBe(false);
  for(let i=0;i<20;i++)expect(e.push(frame(0),rate)).toBe(false);
  for(let i=0;i<6;i++)expect(e.push(frame(.08),rate)).toBe(false);
  for(let i=0;i<29;i++)expect(e.push(frame(0),rate)).toBe(false);
  expect(e.push(frame(0),rate)).toBe(true);
  expect(e.push(frame(0),rate)).toBe(false);
 });
});
