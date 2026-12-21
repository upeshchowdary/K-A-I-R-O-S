import type { VoiceCrop } from "./market";
import type { Period } from "./policy";
import type { MarketContext } from "./understand";
export type MarketVoiceContext={period:Period;crop?:VoiceCrop};
/** A spoken follow-up ("and yesterday?") only refers to the turn just before it. */
const FOLLOW_UP_MS = 3 * 60_000;
type Undo={before:string;after:string;prior?:MarketVoiceContext};
export function createVoiceSession(){
 let prior:{url:string;value:MarketVoiceContext}|undefined;
 let undo:Undo|undefined;
 let pending:{url:string;value:MarketVoiceContext}|undefined;
 let report:AbortController|undefined;
 let lastMarket:{value:MarketContext;at:number}|undefined;
 return {
   /** The price the previous turn looked up, if that turn was a price and is recent. */
   lastMarket:(now=Date.now())=>lastMarket&&now-lastMarket.at<FOLLOW_UP_MS?lastMarket.value:undefined,
   /** Every turn replaces it: a turn about anything else ends the price thread. */
   setLastMarket(value?:MarketContext,now=Date.now()){lastMarket=value?{value,at:now}:undefined;},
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
