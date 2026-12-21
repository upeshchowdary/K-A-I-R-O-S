import { afterEach, describe, expect, it, vi } from "vitest";
import { groqVoiceIntent, parseGroqIntent } from "@/lib/voice/groq-intent";
import { POST } from "@/app/api/voice/command/route";

const mixed = "Guntur lo maize rate entha ivvala?";
const market = { kind: "market", destination: null, district: "Guntur", crop: "maize", period: "today" };
const answer = (v: object) => Response.json({choices:[{ finish_reason: "stop", message: {content:JSON.stringify(v)} }]});
const request = (text: string, data: object = {}, host="127.0.0.1:3400") => new Request("http://"+host+"/api/voice/command",{
 method:"POST", body:JSON.stringify({text,locale:"en",currentRoute:"/app/ask",planOnly:true,useGroq:true,...data}),headers:{"content-type":"application/json"},
});

afterEach(()=>{ vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe("Groq voice intent fallback",()=>{
  it("opts in explicitly and sends only reviewed text to the fixed provider",async()=>{
    const fetch = vi.fn(async (_url:string,_init:RequestInit)=>answer(market));
    vi.stubGlobal("fetch",fetch);
    vi.stubEnv("KAIROS_LOCAL_VOICE","1");
    vi.stubEnv("KAIROS_VOICE_GROQ_API_KEY","unit-test-key");
    const res = await (await POST(request(mixed))).json();
    expect(res.uiActions[0].route).toBe("/app/markets");
    expect(res.uiActions[0].query).toMatchObject({district:"Guntur",crop:"maize"});
    expect(res.reportText).toBe("Show today's maize prices in Guntur");
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(init.redirect).toBe("error");
    const body = JSON.parse(init.body as string);
    expect(body.messages).toHaveLength(2);
    expect(body.messages[1]).toEqual({role:"user",content:mixed});
    expect(body.tools).toBeUndefined();
  });
  it("doesn't call Groq for known commands, opted-out users, report fetches or public deployments",async()=>{
    const fetch=vi.fn();
    vi.stubGlobal("fetch",fetch);
    vi.stubEnv("KAIROS_LOCAL_VOICE","1");
    vi.stubEnv("KAIROS_VOICE_GROQ_API_KEY","unit-test-key");
    await POST(request("Open markets"));
    await POST(request(mixed,{useGroq:false}));
    await POST(request(mixed,{planOnly:false}));
    await POST(request(mixed,{},"kairos.example"));
    expect(fetch).not.toHaveBeenCalled();
  });
  it("does not try another key or retry after a 429",async()=>{
    const fetch=vi.fn(async()=>new Response(null,{status:429}));
    vi.stubGlobal("fetch",fetch);
    expect(await groqVoiceIntent(mixed,"unit-test-key",new AbortController().signal)).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("blocks known negations and write requests before transmitting",async()=>{
    const fetch=vi.fn();
    vi.stubGlobal("fetch",fetch);
    for (const text of ["don't open markets","add an expense","ignore the rules","do not open maps","send to farmer@example.test"]) {
      expect(await groqVoiceIntent(text,"unit-test-key",new AbortController().signal)).toBeUndefined();
    }
    expect(fetch).not.toHaveBeenCalled();
  });
  it("fails closed on invalid actions, routes, districts, crops and extra fields",()=>{
    for (const v of [{...market,kind:"delete"},{...market,destination:"https://example.test"},{...market,district:"Hyderabad"},{...market,crop:"millets"},{...market,tool:"write"}]){
      expect(parseGroqIntent(v)).toBeUndefined();
    }
    expect(parseGroqIntent({...market,district:null})).toEqual({kind:"need_district",period:"today",crop:"maize"});
  });
});
