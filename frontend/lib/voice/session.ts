import type { VoiceCrop } from "./market";
import type { Period } from "./policy";
export type MarketVoiceContext={period:Period;crop?:VoiceCrop};
type Undo={before:string;after:string;prior?:MarketVoiceContext};
export function createVoiceSession(){
 let prior:{url:string;value:MarketVoiceContext}|undefined;
 let undo:Undo|undefined;
 let pending:{url:string;value:MarketVoiceContext}|undefined;
 let report:AbortController|undefined;
 return {
   question:(url:string)=>url===pending?.url?pending.value:undefined,
   clarify(url:string,value?:MarketVoiceContext){pending=value?{url,value}:undefined;},
   context:(url:string)=>url===prior?.url?prior.value:undefined,
   apply(before:string,after:string,value?:MarketVoiceContext){
     if(before!==after)undo={before,after,prior:before===prior?.url?prior.value:undefined};
     prior=value?{url:after,value}:undefined;
   },
   back(current:string){
     if(!undo||current!==undo.after)return;
     const {before,prior:old}=undo;
     undo=undefined;prior=old?{url:before,value:old}:undefined;
     return before;
   },
   cancelReport(){report?.abort();report=undefined;},
   beginReport(){
     report?.abort();
     report=new AbortController();
     return report.signal;
   }
 };
}
/** Kept in memory across drawer mounts; never stored with chat or sent wholesale. */
export const voiceSession=createVoiceSession();
