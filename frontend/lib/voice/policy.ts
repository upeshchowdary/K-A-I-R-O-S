import { apDistrictNames, canonicalDistrict } from "@/lib/market-report";
import { voiceCrop, type VoiceCrop } from "./market";
import { ROUTES, type RouteDef } from "@/lib/route-map";
import { districtsIn, isPlain, looseIntent, repairTranscript, type MarketContext } from "./understand";
export const periods = ["latest","today","yesterday"] as const;
export type Period = typeof periods[number];
export type Intent = {kind:"navigate"; route:string} | {kind:"market"; district:string; period:Period; crop?:VoiceCrop}
  | {kind:"need_district"; period:Period; crop?:VoiceCrop} | {kind:"back" | "unsupported" | "dosage" | "explain"};
const simple = (s: string) => s.normalize("NFKC").toLowerCase().trim().replace(/[.!?।]+$/u, "").replace(/\s+/g, " ").trim();
const routes = new Map<string,string>();
for (const r of ROUTES as readonly RouteDef[]) {
  if (!r.path.includes(":")) {
    routes.set(r.id.toLowerCase(),r.path);
    routes.set(r.path.split("/").at(-1)?.replaceAll("-"," ") || "overview",r.path);
  }
}
for (const [key, route] of Object.entries({ "market":"/app/markets", "mandi":"/app/markets", "market intelligence":"/app/markets", "map":"/app/maps", "dashboard":"/app/today", "my farm":"/app/farm", "మార్కెట్":"/app/markets","మార్కెట్లు":"/app/markets","మండి":"/app/markets","మ్యాప్":"/app/maps","డబ్బు":"/app/money" })) routes.set(key,route);

const districtAliases: Record<string,string> = {"గుంటూరు":"Guntur","కాకినాడ":"Kakinada","కృష్ణా":"Krishna","ఏలూరు":"Eluru","నెల్లూరు":"Nellore","బాపట్ల":"Bapatla"};
/** `last` is the price the previous turn looked up (any page), for spoken follow-ups. */
export function voiceIntent(transcript:string, prior?:Period, priorCrop?:VoiceCrop,pending?:{period:Period;crop?:VoiceCrop},last?:MarketContext):Intent {
  prior ??= last?.period; priorCrop ??= last?.crop;
  transcript = repairTranscript(transcript);
  const s = simple(transcript);
  if (/(?:dosage|mixing rate|ml per|ml\/l|ఎంత మోతాదు|మోతాదు)/iu.test(s)) return {kind:"dosage"};
  if (/^(?:go back|undo that|వెనక్కి వెళ్ళు|వెనక్కి వెళ్లు)$/u.test(s)) return {kind:"back"};
  if (/^(?:what is on this screen|read this page|explain this page|ఈ పేజీ చదువు)$/u.test(s)) return {kind:"explain"};
  const destination = /^(?:please )?(?:open|go to|show me the) (.+)$/u.exec(s)?.[1]
    ?? /^(.+?) (?:తెరువు|చూపించు|open చేయి)$/u.exec(s)?.[1];
  const route = destination && routes.get(destination);
  if (route) return {kind:"navigate",route};
  const cmd = /^(?:(?:can you |could you )?(?:show(?: me)? |check )|(?:what(?:'s| is)|how much is) (?:the )?)?(?:(latest|today['’]s|yesterday['’]s) )?(?:(tomato(?:es)?|paddy|maize|corn|cotton|onions?|chilli|chili) )?(?:mandi |market )?prices?(?: (?:in|for) (.+))?$/u.exec(s);
  const te = /^(?:(నిన్నటి|నేటి|తాజా) )?(.+?) (?:మండి |మార్కెట్ )?ధరలు(?: చూపించు)?$/u.exec(s);
  const follow = /^(?:what about|and) (.+)$/u.exec(s);
  const raw = cmd?.[3] ?? te?.[2] ?? (prior ? follow?.[1] : undefined);
  if(cmd&&!raw) return {kind:"need_district",period:cmd[1]?.startsWith("yesterday")?"yesterday":cmd[1]?.startsWith("today")?"today":"latest",crop:cmd[2]?voiceCrop(cmd[2]):undefined};
  if(!raw&&pending){
    const candidate=canonicalDistrict(districtAliases[s]??s);
    const heard=districtsIn(s);
    const district=/^(?:andhra pradesh|ap|statewide|entire state)$/u.test(s)?"all":apDistrictNames.find(n=>simple(n)===simple(candidate))??(heard.length===1&&isPlain(s)&&s.split(" ").length<=3?heard[0]:undefined);
    if(district)return {kind:"market",district,period:pending.period,crop:pending.crop};
  }
  if (raw) {
    const key = simple(raw);
    const candidate=canonicalDistrict(districtAliases[key] ?? key);
    const district=/^(?:andhra pradesh|ap)$/u.test(key)?"all":apDistrictNames.find(n=>simple(n)===simple(candidate));
    const choice=cmd?.[1] ?? te?.[1];
    const crop=cmd?.[2]?voiceCrop(cmd[2]):cmd||te?undefined:priorCrop;
    if(district) return {kind:"market",district,...(crop?{crop}:{}),period: choice?.startsWith("today") || choice==="నేటి" ? "today" : choice?.startsWith("yesterday") || choice==="నిన్నటి" ? "yesterday" : choice==="latest" || te ? "latest" : prior ?? "latest"};
  }
  return looseIntent(transcript, last) ?? {kind:"unsupported"};
}
