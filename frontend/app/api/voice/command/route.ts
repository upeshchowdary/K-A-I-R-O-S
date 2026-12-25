import { z } from "zod";
import { classifyEmergency, emergencyMessage } from "@/lib/assistant/server/emergency";
import { latestMarketReport, readMarketDay } from "@/lib/market-report-server";
import { apDistrictNames, marketDay } from "@/lib/market-report";
import { ACTION_REGISTRY } from "@/lib/assistant/registry";
import { periods, voiceIntent } from "@/lib/voice/policy";
import { reportedVoiceCrop, voiceCrops, type VoiceCrop } from "@/lib/voice/market";
import type { AssistantUiAction } from "@/lib/assistant/types";
import { teluguDistrict } from "@/lib/voice/understand";

const schema=z.object({text:z.string().trim().min(1).max(1000),locale:z.enum(["en","te","hi"]),currentRoute:z.string().max(180),prior:z.enum(periods).optional(),priorCrop:z.enum(voiceCrops).optional(),pending:z.object({period:z.enum(periods),crop:z.enum(voiceCrops).optional()}).optional(),last:z.object({district:z.string().max(40),period:z.enum(periods),crop:z.enum(voiceCrops).optional()}).optional(),planOnly:z.boolean().default(false)});
const json=(reply:string, extra:object={})=>Response.json({reply,...extra},{headers:{"cache-control":"no-store"}});

const CROP_TE:Record<VoiceCrop,string>={maize:"మొక్కజొన్న",paddy:"వరి",tomato:"టమాటా",cotton:"పత్తి",onion:"ఉల్లి",chilli:"మిర్చి"};
const MONTH_TE=["జనవరి","ఫిబ్రవరి","మార్చి","ఏప్రిల్","మే","జూన్","జులై","ఆగస్టు","సెప్టెంబర్","అక్టోబర్","నవంబర్","డిసెంబర్"];
const label=(id:string)=>(id.split(".").at(-1)??id).replaceAll("-"," ");
const rupees=(v:string|number)=>{const n=Number(v);return Number.isFinite(n)?n.toLocaleString("en-IN",{maximumFractionDigits:2}):String(v);};

/** "today", "yesterday" or the exact date, so the spoken reply never hides how old a price is. */
function when(date:string,te:boolean):string{
  if(date===marketDay())return te?"ఈరోజు":"today";
  if(date===marketDay(1))return te?"నిన్న":"yesterday";
  const [y,m,d]=date.split("-").map(Number);
  if(!y||!m||!d)return date;
  return te?`${d} ${MONTH_TE[m-1]}`:new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"long",timeZone:"UTC"}).format(new Date(Date.UTC(y,m-1,d)));
}

export async function POST(req:Request) {
  if(req.headers.get("sec-fetch-site")==="cross-site") return new Response(null,{status:403});
  const body=schema.safeParse(await req.json().catch(()=>null));
  if(!body.success) return new Response(null,{status:400});
  const {text,locale,currentRoute,prior,priorCrop,pending,last,planOnly}=body.data;
  const te=locale==="te";
  const emergency=classifyEmergency(text);
  if(emergency) return json(emergencyMessage(emergency,locale),{emergency:true});
  const known=last&&(last.district==="all"||apDistrictNames.includes(last.district))?last:undefined;
  const intent=voiceIntent(text, currentRoute==="/app/markets" ? prior : undefined,currentRoute==="/app/markets"?priorCrop:undefined,pending,known);
  const uiActions:AssistantUiAction[]=[];
  if(intent.kind==="dosage") return json(te?"మందు మోతాదు, కలపడం గురించి నేను చెప్పలేనండి. డబ్బా మీద లేబుల్ చూడండి, లేదా మీ ఊరి వ్యవసాయ అధికారిని ఒకసారి అడగండి.":"I can't tell you doses or mixing for pesticides, sorry. Go by the label on the pack, or check with your local agriculture officer.");
  // Not a quick command: the reviewed text goes to the full assistant (the same path as typing it).
  if(intent.kind==="unsupported") return json("",{handoff:true});
  if(intent.kind==="need_district"){
    const crop=intent.crop?(te?CROP_TE[intent.crop]:intent.crop):"";
    return json(te?`ఏ జిల్లా ${crop} రేటు కావాలండి? రాష్ట్రం మొత్తం అని కూడా చెప్పొచ్చు.`:`Sure — which district${crop?` for ${crop}`:""}? Or say "all of Andhra".`,{clarification:{period:intent.period,crop:intent.crop}});
  }
  if(intent.kind==="back") return json(te?"సరే, వెనక్కి వెళ్తున్నా.":"Okay, going back.",{back:true});
  if(intent.kind==="explain") {
    const page=ACTION_REGISTRY.find(r=>r.route===currentRoute);
    return json(te?(page? `ఇది ${page.title} పేజీ.`:"ఈ పేజీ గురించి నా దగ్గర వివరణ లేదండి."):(page?.description ?? "I don't have a description for this page yet."));
  }
  if(intent.kind==="navigate"){
    const page=ACTION_REGISTRY.find(r=>r.route===intent.route);
    uiActions.push({type:"navigate",route:intent.route,label:"Opened page"});
    return json(te?"సరేనండి, ఓపెన్ చేస్తున్నా.":`Sure, opening ${page?.title ?? "that page"}.`,{uiActions});
  }
  if(intent.kind!=="market") return json("",{handoff:true});
  const {district,period,crop}=intent; const region=district==="all"?(te?"ఆంధ్రప్రదేశ్":"Andhra Pradesh"):te?teluguDistrict(district):district;
  const cropName=crop?(te?CROP_TE[crop]:crop):"";
  const day=period==="today"?marketDay():period==="yesterday"?marketDay(1):undefined;
  uiActions.push({type:"navigate",route:"/app/markets",query:{district,day:day??"latest",...(crop?{crop}:{})},label:"Opened Markets"},{type:"set_ui_control",target:"markets",label:`Filtered to ${district}`, patch:{district,day:day??"latest",crop:crop??"all",variety:"all",grade:"all",market:"all",viewMode:"reported",watchedOnly:false}});
  try{
    if(planOnly) return json(te?`సరే, ${region} ${cropName} రేట్లు చూస్తున్నా.`:`On it — pulling up ${cropName?cropName+" ":""}prices for ${region}.`,{uiActions,period,crop,district});
    const report=await (day?readMarketDay(day):latestMarketReport());
    const rows=report.rows.filter(r=>(district==="all"||r.district===district)&&(!crop||reportedVoiceCrop(r.crop,crop)));
    const row=rows[0];
    if(!row) return json(te?`${region}లో ${day?when(day,true)+" ":""}${cropName} రేటు ఏదీ నమోదు కాలేదండి. వేరే జిల్లా లేదా వేరే రోజు చూద్దామా?`:`No ${cropName?cropName+" ":""}price was reported for ${region}${day?` ${when(day,false)}`:""}. Want me to try another district or day?`,{uiActions,period,crop,district});
    const date=row.reportedDay??report.day;
    const rowCrop=crop?cropName:label(row.crop);
    const more=new Set(rows.map(r=>r.market)).size-1; // the latest report holds several days: one mandi can stand in it many times
    const tail=more>0?(te?` ఇంకో ${more} మార్కెట్ల రేట్లు స్క్రీన్ మీద ఉన్నాయి.`:` ${more} more market${more===1?"":"s"} on screen.`):"";
    return json(te?`${row.market} మార్కెట్‌లో ${rowCrop} క్వింటాల్‌కి ₹${rupees(row.modal)} పలికింది. ఇది ${when(date,true)} Agmarknet రేటు.${tail}`:
      `${rowCrop[0]?.toUpperCase()}${rowCrop.slice(1)} went for ₹${rupees(row.modal)} a quintal at ${row.market} — that's ${when(date,false)}'s Agmarknet modal rate.${tail}`,{uiActions,period,crop,district});
  }catch {
    return json(te?"మార్కెట్ రిపోర్ట్ ఇప్పుడు అందట్లేదండి. నేను ఏ రేటూ ఊహించి చెప్పను.":"I can't reach the market report right now, so I won't guess a price.",{uiActions,period,crop});
  }
}
