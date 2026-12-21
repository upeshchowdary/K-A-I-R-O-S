"use client";
import { useEffect,useRef,useState,useSyncExternalStore } from "react";
import { Mic, Square, Volume2 } from "lucide-react";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { wav16 } from "@/lib/voice/audio";
import { PauseEndpoint } from "@/lib/voice/endpoint";
import { voiceReplyLocale } from "@/lib/voice/spoken";
import { voiceSession } from "@/lib/voice/session";
import { prepareVoiceReply, sayVoiceReply, stopVoiceReply, subscribeVoiceReply, voiceReplyActive } from "@/lib/voice/playback";
type SpeechLang="auto"|"te"|"en";
type Phase="idle"|"opening"|"listening"|"transcribing"|"review";
type Capture={context:AudioContext;media:MediaStream;node:AudioWorkletNode;frames:Float32Array[];timer:number;poll:number;abort:AbortController;polling:boolean;finishing:boolean;flush?:()=>void};
const labels={
 en:{start:"Start local voice",stop:"Stop recording",language:"Speech language",mixed:"Telugu + English", review:"Review voice transcript",uncertain:"I may have misheard. Check names, dates, and numbers before running this.",run:"Run reviewed voice command",listen:"Listening locally…",waiting:"Transcribing locally…",unavailable:"Local voice is unavailable. You can still type.",empty:"No speech was recognized. Try again or type.",read:"Read reply aloud",autoStop:"Stop on a pause",quiet:"Stop reply",examples:"Try: Open Markets · Maize prices in Guntur · Undo that"},
 te:{start:"స్థానిక వాయిస్ ప్రారంభించు",stop:"రికార్డింగ్ ఆపు",language:"మాట్లాడే భాష",mixed:"తెలుగు + ఇంగ్లీష్",review:"మాటలను సరిచూడండి",uncertain:"నేను సరిగ్గా వినకపోయి ఉండవచ్చు. పేర్లు, తేదీలు, సంఖ్యలు సరిచూడండి.",run:"సరిచూసిన ఆదేశాన్ని అమలు చేయి",listen:"స్థానికంగా వింటోంది…",waiting:"మాటలను గుర్తిస్తోంది…",unavailable:"స్థానిక వాయిస్ అందుబాటులో లేదు. టైప్ చేయవచ్చు.",empty:"మాటలు గుర్తించలేదు. మళ్లీ ప్రయత్నించండి లేదా టైప్ చేయండి.",read:"జవాబు చదువు",autoStop:"మాట ఆగినప్పుడు రికార్డింగ్ ఆపు",quiet:"జవాబు ఆపు",examples:"ఉదాహరణ: మార్కెట్ తెరువు · గుంటూరు ధరలు · వెనక్కి వెళ్ళు"}
};
function release(c:Capture){
  clearTimeout(c.timer);clearInterval(c.poll);c.abort.abort();
  c.node.port.onmessage=null;c.node.disconnect();
  c.media.getTracks().forEach(t=>t.stop());void c.context.close().catch(()=>{});
}
export function VoiceControls({locale,onRun}:{locale:"en"|"te"|"hi";onRun:(text:string,onFollowUp?:(reply:string)=>void,replyLocale?:"en"|"te"|"hi",useGroq?:boolean)=>Promise<string|undefined>}){
 const l=labels[locale==="te"?"te":"en"];
 const [phase,setPhase]=useState<Phase>("idle"),[lang,setLang]=useState<SpeechLang>(locale==="te"?"te":"auto");
 const [draft,setDraft]=useState(""),[status,setStatus]=useState(""),[speak,setSpeak]=useState(false);
 const [running,setRunning]=useState(false);
 const [useGroq,setUseGroq]=useState(false);
 const [autoStop,setAutoStop]=useState(false);
 const playing=useSyncExternalStore(subscribeVoiceReply,voiceReplyActive,()=>false);
 const detected=useRef<string|undefined>(undefined);
 const capture=useRef<Capture|null>(null),flight=useRef<AbortController|null>(null),epoch=useRef(0);
 useEffect(()=>()=>{epoch.current++;flight.current?.abort();if(capture.current){release(capture.current);capture.current=null;}},[]);
 const transcribe=async (data:Blob,signal:AbortSignal,retryWhenBusy=false)=>{
   for(let attempt=0;attempt<7;attempt++){
     const resp=await fetch("/api/voice/asr",{method:"POST",body:data,signal,headers:{"content-type":"audio/wav","x-voice-language":lang}});
     if(resp.ok) return await resp.json() as {text:string;language?:string;needsReview?:boolean};
     if(resp.status!==429 || !retryWhenBusy) break;
     await new Promise<void>(resolve=>setTimeout(resolve,250));
     signal.throwIfAborted();
   }
   throw new Error("local asr unavailable");
 };
 async function finish(){
   const c=capture.current;if(!c||c.finishing)return;
   c.finishing=true;clearTimeout(c.timer);clearInterval(c.poll);c.abort.abort();
   const token=epoch.current;
   setPhase("transcribing");setStatus(l.waiting);
   await new Promise<void>(resolve=>{
     const timeout=window.setTimeout(resolve,85);
     c.flush=()=>{clearTimeout(timeout);resolve();};
     c.node.port.postMessage("flush");
   });
   if(token!==epoch.current||capture.current!==c)return;
   capture.current=null;
   const audio=wav16(c.frames,c.context.sampleRate);release(c);
   const controller=new AbortController();flight.current=controller;
   try{
     const res=await transcribe(audio,controller.signal,true);
     if(token!==epoch.current) return;
     detected.current=res.language;
     setDraft(res.text);
     setStatus(res.text ? (res.needsReview ? l.uncertain : l.review) : l.empty);
     setPhase(res.text?"review":"idle");
   }catch{if(token===epoch.current){setStatus(l.unavailable);setPhase("idle");}}
   finally{if(flight.current===controller)flight.current=null;}
 }
 async function begin(){
   setUseGroq(false);
   if(phase==="opening"||phase==="transcribing"||capture.current)return;
   const token=++epoch.current;
   voiceSession.cancelReport();
   detected.current=undefined;
   stopVoiceReply();
   setPhase("opening");setStatus("");setDraft("");
   let media:MediaStream|undefined, context:AudioContext|undefined;
   try {
     context=new AudioContext();
     await context.audioWorklet.addModule("/voice/pcm-worklet.js");
     await context.resume();
     media=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
     if(token!==epoch.current){media.getTracks().forEach(t=>t.stop());await context.close();return;}
     const node=new AudioWorkletNode(context,"kairos-pcm");
     const mute=context.createGain();mute.gain.value=0;
     context.createMediaStreamSource(media).connect(node).connect(mute).connect(context.destination);
     const c:Capture={context,media,node,frames:[],abort:new AbortController(),timer:0,poll:0,polling:false,finishing:false};
     capture.current=c;
     const endpoint=autoStop?new PauseEndpoint():null;
     node.port.onmessage=(event:MessageEvent<Float32Array|"flushed">)=>{
       if(capture.current!==c)return;
       if(event.data==="flushed"){c.flush?.();return;}
       c.frames.push(event.data);
       if(!c.finishing&&endpoint?.push(event.data,context!.sampleRate))void finish();
     };
     c.timer=window.setTimeout(()=>void finish(),25000);
     c.poll=window.setInterval(()=>{
       if(c.finishing||c.polling||!c.frames.length||capture.current!==c)return;
       c.polling=true;
       void transcribe(wav16(c.frames,c.context.sampleRate),c.abort.signal)
         .then(x=>{if(capture.current===c&&x.text)setDraft(x.text);})
         .catch(()=>{}).finally(()=>{c.polling=false;});
     },2500);
     setPhase("listening");setStatus(l.listen);
   }catch{
     media?.getTracks().forEach(t=>t.stop());if(context)void context.close().catch(()=>{});
     if(token===epoch.current){setPhase("idle");setStatus(l.unavailable);}
   }
 }
 async function run(){
   if(running||phase!=="review"||!draft.trim())return;
   setRunning(true);
   try{
     const replyTurn=speak?await prepareVoiceReply():stopVoiceReply();
     const replyLocale=voiceReplyLocale(draft,lang,detected.current,locale);
     const reply=await onRun(draft,speak?(followUp)=>sayVoiceReply(followUp,replyLocale,replyTurn):undefined,replyLocale,useGroq);
     if(reply&&speak)sayVoiceReply(reply,replyLocale,replyTurn);
     if(reply){setPhase("idle");setDraft("");setStatus("");setUseGroq(false);}
   }catch{setStatus(l.unavailable);}
   finally{setRunning(false);}
 }
 return <section aria-label={l.start} style={{display:"grid",gap:8,marginBottom:10}}>
    <div style={{display:"flex",alignItems:"center",flexWrap:"wrap",gap:8}}>
      <TactileButton type="button" variant="quiet" size="sm" disabled={phase==="opening"||phase==="transcribing"||running} onClick={()=>void (phase==="listening"?finish():begin())}>
        {phase==="listening"?<Square width={15} aria-hidden/>:<Mic width={15} aria-hidden/>} {phase==="listening"?l.stop:l.start}
      </TactileButton>
      <select aria-label={l.language} value={lang} onChange={e=>setLang(e.target.value as SpeechLang)} disabled={phase==="opening"||phase==="listening"||phase==="transcribing"} style={{borderRadius:24,padding:"4px 8px"}}>
        <option value="auto">{l.mixed}</option><option value="te">తెలుగు</option><option value="en">English</option>
      </select>
      <button aria-label={l.read} title={l.read} aria-pressed={speak} type="button" className={speak?"btn btn-secondary btn-sm":"btn btn-quiet btn-sm"} onClick={()=>{if(speak)stopVoiceReply();setSpeak(!speak);}}><Volume2 width={15} aria-hidden/></button>
      <label className="meta" style={{display:"inline-flex",alignItems:"center",gap:5}}>
        <input type="checkbox" checked={autoStop} disabled={phase==="opening"||phase==="listening"||phase==="transcribing"} onChange={e=>setAutoStop(e.target.checked)}/>
        {l.autoStop}
      </label>
      {playing&&<TactileButton type="button" variant="quiet" size="sm" onClick={()=>stopVoiceReply()}>{l.quiet}</TactileButton>}
    </div>
    {!status&&phase==="idle"&&<span className="meta">{l.examples}</span>}
    {status&&<span role="status" className="meta">{status}</span>}
    {phase==="listening"&&draft&&<p className="meta">{draft}</p>}
    {phase==="review"&&<><textarea aria-label={l.review} className="textarea" rows={2} maxLength={1000} value={draft} onChange={e=>setDraft(e.target.value)}/>
    <label className="meta"><input type="checkbox" checked={useGroq} disabled={running} onChange={e=>setUseGroq(e.target.checked)}/> {locale==="te"?"స్థానికంగా అర్థం కానప్పుడు సమీక్షించిన వచనాన్ని Groqకు పంపండి (ఆడియో కాదు)":"If not understood locally, send reviewed text to Groq (no audio)"}</label>
    <TactileButton type="button" variant="quiet" size="sm" disabled={!draft.trim()||running} onClick={()=>void run()}>{l.run}</TactileButton></>}
 </section>;
}
