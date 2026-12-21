import { ttsUrl } from "@/lib/voice/ports";
import { z } from "zod";
export const runtime="nodejs";
const schema=z.object({text:z.string().trim().min(1).max(360),locale:z.enum(["en","te"])});
const headers={"cache-control":"no-store"};
export async function POST(req:Request){
  if(process.env.KAIROS_LOCAL_TTS!=="1")return new Response(null,{status:503,headers});
  if(req.headers.get("sec-fetch-site")==="cross-site")return new Response(null,{status:403,headers});
  const n=Number(req.headers.get("content-length"));
  if(!n||n>4096)return new Response(null,{status:400,headers});
  const value=schema.safeParse(await req.json().catch(()=>null));
  if(!value.success)return new Response(null,{status:400,headers});
  try{
    const res=await fetch(ttsUrl("/speak"),{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify(value.data),cache:"no-store",signal:AbortSignal.any([req.signal,AbortSignal.timeout(4500)])});
    if(!res.ok||res.headers.get("content-type")!=="audio/wav"||Number(res.headers.get("content-length"))>4_000_000)
      return new Response(null,{status:503,headers});
    return new Response(res.body,{headers:{...headers,"content-type":"audio/wav"}});
  }catch{return new Response(null,{status:503,headers});}
}
