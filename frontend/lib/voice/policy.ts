import { apDistrictNames, canonicalDistrict } from "@/lib/market-report";
import { ROUTES, type RouteDef } from "@/lib/route-map";
export const periods = ["latest","today","yesterday"] as const;
export type Period = typeof periods[number];
type Intent = {kind:"navigate"; route:string} | {kind:"market"; district:string; period:Period}
  | {kind:"back" | "unsupported" | "dosage" | "explain"};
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
export function voiceIntent(transcript:string, prior?:Period):Intent {
  const s = simple(transcript);
  if (/(?:dosage|mixing rate|ml per|ml\/l|ఎంత మోతాదు|మోతాదు)/iu.test(s)) return {kind:"dosage"};
  if (/^(?:go back|undo that|వెనక్కి వెళ్ళు|వెనక్కి వెళ్లు)$/u.test(s)) return {kind:"back"};
  if (/^(?:what is on this screen|read this page|explain this page|ఈ పేజీ చదువు)$/u.test(s)) return {kind:"explain"};
  const destination = /^(?:please )?(?:open|go to|show me the) (.+)$/u.exec(s)?.[1]
    ?? /^(.+?) (?:తెరువు|చూపించు|open చేయి)$/u.exec(s)?.[1];
  const route = destination && routes.get(destination);
  if (route) return {kind:"navigate",route};
  const cmd = /^(?:show |check )?(latest|today['’]s|yesterday['’]s) (?:mandi |market )?prices (?:in|for) (.+)$/u.exec(s);
  const te = /^(?:(నిన్నటి|నేటి|తాజా) )?(.+?) (?:మండి |మార్కెట్ )?ధరలు(?: చూపించు)?$/u.exec(s);
  const follow = /^(?:what about|and) (.+)$/u.exec(s);
  const raw = cmd?.[2] ?? te?.[2] ?? (prior ? follow?.[1] : undefined);
  if (raw) {
    const key = simple(raw);
    const candidate=canonicalDistrict(districtAliases[key] ?? key);
    const district=apDistrictNames.find(n=>simple(n)===simple(candidate));
    const choice=cmd?.[1] ?? te?.[1];
    if(district) return {kind:"market",district,period: choice?.startsWith("today") || choice==="నేటి" ? "today" : choice?.startsWith("yesterday") || choice==="నిన్నటి" ? "yesterday" : choice==="latest" || te ? "latest" : prior ?? "latest"};
  }
  return {kind:"unsupported"};
}
