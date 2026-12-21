const $=s=>document.getElementById(s);
const rows=await (await fetch("./recording-prompts.json")).json(), choice=$("choice");
for(const row of rows)choice.add(new Option(row.id+" · "+row.locale+" · "+row.task,row.id));
let selected=rows[0],capture,wav,fileName,arming=false;
function show(){selected=rows[choice.selectedIndex];$("sentence").lang=selected.locale.startsWith("te")?"te":"en";$("sentence").textContent=selected.text;}
choice.onchange=show;show();
$("start").onclick=async()=>{
 if(arming||capture)return;
 arming=true;choice.disabled=true;$("start").disabled=true;$("save").disabled=true;
 let ctx,media;
 try{
   ctx=new AudioContext();await ctx.audioWorklet.addModule("./pcm-worklet.js");await ctx.resume();
   media=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,noiseSuppression:false,autoGainControl:false}});
   const node=new AudioWorkletNode(ctx,"kairos-pcm"),gate=ctx.createGain(),frames=[];
   gate.gain.value=0;ctx.createMediaStreamSource(media).connect(node).connect(gate).connect(ctx.destination);
   node.port.onmessage=e=>frames.push(e.data);
   capture={ctx,media,node,frames,timer:setTimeout(stop,12000),id:selected.id};
   $("stop").disabled=false;$("status").value="Recording…";
 }catch{
   media?.getTracks().forEach(t=>t.stop());if(ctx)void ctx.close();choice.disabled=false;$("start").disabled=false;
   $("status").value="Microphone unavailable.";
 }finally{arming=false;}
};
function stop(){
 if(!capture)return;
 const {ctx,media,node,frames,timer,id}=capture;capture=null;clearTimeout(timer);node.port.onmessage=null;node.disconnect();media.getTracks().forEach(t=>t.stop());
 const rate=ctx.sampleRate;void ctx.close().catch(()=>{});
 const samples=new Float32Array(frames.reduce((n,f)=>n+f.length,0));let offset=0;for(const f of frames){samples.set(f,offset);offset+=f.length;}
 const ratio=rate/16000,n=Math.floor(samples.length/ratio),buf=new ArrayBuffer(44+2*n),v=new DataView(buf);
 const tag=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};
 tag(0,"RIFF");v.setUint32(4,36+2*n,true);tag(8,"WAVE");tag(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,"data");v.setUint32(40,2*n,true);
 for(let i=0;i<n;i++){let a=Math.floor(i*ratio),b=Math.max(a+1,Math.floor((i+1)*ratio)),sum=0;for(let k=a;k<b;k++)sum+=samples[k]??0;let x=Math.max(-1,Math.min(1,sum/(b-a)));v.setInt16(44+2*i,Math.round(x*(x<0?32768:32767)),true);}
 wav=new Blob([buf],{type:"audio/wav"});fileName=id+".wav";choice.disabled=false;$("start").disabled=false;$("stop").disabled=true;$("save").disabled=!n;$("status").value=n?"Ready to save locally.":"No audio was captured.";
}
$("stop").onclick=stop;
$("save").onclick=()=>{if(!wav)return;const url=URL.createObjectURL(wav),a=document.createElement("a");a.href=url;a.download=fileName;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
addEventListener("pagehide",()=>capture?.media.getTracks().forEach(t=>t.stop()));