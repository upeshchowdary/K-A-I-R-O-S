import { asrUrl } from "@/lib/voice/ports";
export const runtime="nodejs";
const cap=820000;
export async function POST(req:Request){
  const fail=(message:string,status:number)=>Response.json({error:message},{status,headers:{"cache-control":"no-store"}});
  if(process.env.KAIROS_LOCAL_VOICE!=="1") return fail("Local voice service is disabled; you can still type.",503);
  if(req.headers.get("sec-fetch-site")==="cross-site") return fail("Cross-origin audio is not accepted.",403);
  const locale=req.headers.get("x-voice-language") ?? "auto";
  if(!["en","te","auto"].includes(locale)) return fail("Unsupported speech language.",400);
  const length=Number(req.headers.get("content-length"));
  if(!length || length>cap || req.headers.get("content-type")!=="audio/wav") return fail("Expected a bounded WAV recording.",400);
  try {
    const audio=await req.arrayBuffer();
    if(audio.byteLength!==length) return fail("Audio size mismatch.",400);
    const response=await fetch(asrUrl("/transcribe"),{method:"POST",body:audio,
      headers:{"content-type":"audio/wav","x-voice-language":locale},
      signal:AbortSignal.any([req.signal,AbortSignal.timeout(30000)]),cache:"no-store"});
    if(!response.ok) return fail("Local speech recognition could not finish. Type or try again.",response.status===429?429:503);
    return Response.json(await response.json(),{headers:{"cache-control":"no-store"}});
  } catch { return fail("Local speech recognition is unavailable. You can still type.",503); }
}
