export function wav16(frames: readonly Float32Array[], inputRate:number):Blob {
  const pcm=new Float32Array(frames.reduce((n,f)=>n+f.length,0));
  let off=0;
  for(const f of frames){pcm.set(f,off);off+=f.length;}
  const ratio=inputRate/16000;
  const count=Math.floor(pcm.length/ratio);
  const out=new ArrayBuffer(44+count*2),v=new DataView(out);
  function tag(offset:number,label:string){for(let i=0;i<label.length;i++)v.setUint8(offset+i,label.charCodeAt(i));}
  tag(0,"RIFF");v.setUint32(4,out.byteLength-8,true);tag(8,"WAVE");tag(12,"fmt ");
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);
  v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,"data");v.setUint32(40,count*2,true);
  for(let i=0;i<count;i++){
    const l=Math.floor(i*ratio),r=Math.max(l+1,Math.floor((i+1)*ratio));
    let sum=0;for(let j=l;j<r;j++)sum+=pcm[j]??0;
    const s=Math.max(-1,Math.min(1,sum/(r-l)));v.setInt16(44+i*2,Math.round(s*(s<0?32768:32767)),true);
  }
  return new Blob([out],{type:"audio/wav"});
}
