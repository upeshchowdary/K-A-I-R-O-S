import { spokenSentences } from "./spoken";

type Lang="en"|"te"|"hi";
let context:AudioContext|undefined;
let source:AudioBufferSourceNode|undefined;
let controller:AbortController|undefined;
let turn=0;
let queue=Promise.resolve();
let active=false;
const listeners=new Set<()=>void>();
export const voiceReplyActive=()=>active;
export function subscribeVoiceReply(listener:()=>void){
  listeners.add(listener);
  return ()=>{listeners.delete(listener);};
}
function setActive(next:boolean){
  if(active===next)return;
  active=next;
  for(const listener of listeners)listener();
}

export function stopVoiceReply():number {
  turn++;
  setActive(false);
  controller?.abort();
  controller=undefined;
  try{ source?.stop(); }catch{ /* already ended */ }
  source=undefined;
  globalThis.speechSynthesis?.cancel();
  queue=Promise.resolve();
  return turn;
}

export async function prepareVoiceReply():Promise<number>{
  const id=stopVoiceReply();
  performance.clearMarks("kairos-voice-first-audio");
  performance.clearMarks("kairos-voice-neural-start");
  try{
    context ??=new AudioContext();
    if(context.state==="suspended")await context.resume();
  }catch{/* device speech fallback */}
  return id;
}

function systemSpeech(text:string,lang:Lang,id:number):Promise<void>{
  const speech=globalThis.speechSynthesis;
  const voice=speech?.getVoices().find(v=>v.localService&&v.lang.toLowerCase().startsWith(lang));
  if(!voice||id!==turn)return Promise.resolve();
  return new Promise(resolve=>{
    const u=new SpeechSynthesisUtterance(text);u.voice=voice;u.lang=voice.lang;u.rate=.96;
    const timer=setTimeout(resolve,22000);
    const done=()=>{clearTimeout(timer);resolve();};
    u.onend=done;u.onerror=done;
    u.onstart=()=>{if(!performance.getEntriesByName("kairos-voice-first-audio").length)performance.mark("kairos-voice-first-audio");};
    speech.speak(u);
  });
}

async function neural(text:string,lang:Lang,id:number, signal:AbortSignal):Promise<AudioBuffer|null>{
  if(lang==="hi"||!context||context.state!=="running"||id!==turn||text.length>360)return null;
  try{
    const res=await fetch("/api/voice/tts",{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({text,locale:lang}),signal:AbortSignal.any([signal,AbortSignal.timeout(1600)])});
    if(res.ok)return await context.decodeAudioData(await res.arrayBuffer());
  }catch{/* only the local system voice is used if this service cannot respond */}
  return null;
}

async function play(text:string,lang:Lang,id:number){
  if(id!==turn)return;
  const lines=spokenSentences(text,lang);
  const local=new AbortController();controller=local;
  const fetchAt=(i:number)=>typeof lines[i]==="string"?neural(lines[i]!,lang,id,local.signal):Promise.resolve(null);
  let pending=fetchAt(0);
  for(let i=0;i<lines.length&&id===turn;i++){
    const audio=await pending;
    if(id!==turn)return;
    pending=fetchAt(i+1);
    if(audio&&context){
      await new Promise<void>(resolve=>{
        const node=context!.createBufferSource();node.buffer=audio;node.connect(context!.destination);source=node;
        node.onended=()=>{if(source===node)source=undefined;node.disconnect();resolve();};
        if(!performance.getEntriesByName("kairos-voice-first-audio").length){
          performance.mark("kairos-voice-first-audio");
          performance.mark("kairos-voice-neural-start");
        }
        node.start();
      });
    }else{await systemSpeech(lines[i]!,lang,id);}
  }
}
export function sayVoiceReply(text:string,lang:Lang,id:number){
  if(id===turn)queue=queue.catch(()=>{}).then(async()=>{
    if(id!==turn)return;
    setActive(true);
    try{await play(text,lang,id);}finally{if(id===turn)setActive(false);}
  });
}
