import { z } from "zod";
import { classifyEmergency, emergencyMessage } from "@/lib/assistant/server/emergency";
import { latestMarketReport, readMarketDay } from "@/lib/market-report-server";
import { marketDay } from "@/lib/market-report";
import { ACTION_REGISTRY } from "@/lib/assistant/registry";
import { periods, voiceIntent } from "@/lib/voice/policy";
import { reportedVoiceCrop, voiceCrops } from "@/lib/voice/market";
import { canonicalMarketText, groqVoiceIntent } from "@/lib/voice/groq-intent";
import type { AssistantUiAction } from "@/lib/assistant/types";

const schema=z.object({text:z.string().trim().min(1).max(1000),locale:z.enum(["en","te","hi"]),currentRoute:z.string().max(180),prior:z.enum(periods).optional(),priorCrop:z.enum(voiceCrops).optional(),pending:z.object({period:z.enum(periods),crop:z.enum(voiceCrops).optional()}).optional(),planOnly:z.boolean().default(false),useGroq:z.boolean().default(false)});
const json=(reply:string, extra:object={})=>Response.json({reply,...extra},{headers:{"cache-control":"no-store"}});
export async function POST(req:Request) {
  if(req.headers.get("sec-fetch-site")==="cross-site") return new Response(null,{status:403});
  const body=schema.safeParse(await req.json().catch(()=>null));
  if(!body.success) return new Response(null,{status:400});
  const {text,locale,currentRoute,prior,priorCrop,pending,planOnly,useGroq}=body.data;
  const te=locale==="te";
  const emergency=classifyEmergency(text);
  if(emergency) return json(emergencyMessage(emergency,locale));
  let intent=voiceIntent(text, currentRoute==="/app/markets" ? prior : undefined,currentRoute==="/app/markets"?priorCrop:undefined,pending);
  let fromGroq=false;
  const key=process.env.KAIROS_VOICE_GROQ_API_KEY;
  if (intent.kind==="unsupported" && planOnly && useGroq && key && process.env.KAIROS_LOCAL_VOICE==="1" &&
      ["127.0.0.1", "localhost", "[::1]"].includes(new URL(req.url).hostname)) {
    const proposed=await groqVoiceIntent(text,key,req.signal);
    if(proposed){intent=proposed;fromGroq=true;}
  }
  const uiActions:AssistantUiAction[]=[];
  if(intent.kind==="dosage") return json(te?"మందు మోతాదు లేదా కలపడం గురించి నేను సూచించలేను. లేబుల్ మరియు స్థానిక వ్యవసాయ అధికారిని సంప్రదించండి.":"I can’t advise on pesticide doses or mixing. Check the label and speak with your local agricultural officer.");
  if(intent.kind==="unsupported") return json(te?"నేను ఆ ఆదేశాన్ని అమలు చేయలేదు. మార్కెట్, మ్యాప్ లేదా జిల్లా ధరలను అడగండి.":"I didn’t run that command. Try opening a page or asking for reported prices in one district. Voice can’t change records.");
  if(intent.kind==="need_district") return json(te?"ఏ జిల్లా ధరలు కావాలి? ఆంధ్రప్రదేశ్ మొత్తం అని కూడా చెప్పవచ్చు.":"Which district, or all of Andhra Pradesh?",{clarification:{period:intent.period,crop:intent.crop}});
  if(intent.kind==="back") return json(te?"మునుపటి పేజీకి వెళ్తున్నాను.":"Returning to the previous page.",{back:true});
  if(intent.kind==="explain") {
    const page=ACTION_REGISTRY.find(r=>r.route===currentRoute);
    return json(te?(page? `ప్రస్తుత పేజీ: ${page.title}.`:"ఈ పేజీకి వాయిస్ వివరణ లేదు."):(page?.description ?? "This page has no voice description."));
  }
  if(intent.kind==="navigate"){
    uiActions.push({type:"navigate",route:intent.route,label:"Opened page"});
    return json(te?"పేజీ తెరుస్తున్నాను.":"Opening the page.",{uiActions});
  }
  if(intent.kind!=="market") return json(te?"మళ్ళీ ప్రయత్నించండి.":"Please try again.");
  const {district,period,crop}=intent; const region=district==="all"?"Andhra Pradesh":district;
  const day=period==="today"?marketDay():period==="yesterday"?marketDay(1):undefined;
  uiActions.push({type:"navigate",route:"/app/markets",query:{district,day:day??"latest",...(crop?{crop}:{})},label:"Opened Markets"},{type:"set_ui_control",target:"markets",label:`Filtered to ${district}`, patch:{district,day:day??"latest",crop:crop??"all",variety:"all",grade:"all",market:"all",viewMode:"reported",watchedOnly:false}});
  try{
    if(planOnly) return json(te?district+" మార్కెట్ నివేదిక తెరుస్తున్నాను.":"Opening "+(crop?crop+" ":"")+"prices for "+region+".",{uiActions,period,crop,...(fromGroq?{reportText:canonicalMarketText(intent)}:{})});
    const report=await (day?readMarketDay(day):latestMarketReport());
    const rows=report.rows.filter(r=>(district==="all"||r.district===district)&&(!crop||reportedVoiceCrop(r.crop,crop)));
    const row=rows[0];
    if(!row) return json(te?`${district} జిల్లాకు ధరలు నమోదు కాలేదు.`:`No reported ${crop?crop+" ":""}prices for ${region}${day?` on ${day}`:""}.`,{uiActions,period,crop});
    const date=row.reportedDay??report.day;
    return json(te?`${row.market}లో ${row.crop} సాధారణ ధర క్వింటాల్‌కు ${row.modal} రూపాయలు. తేదీ ${date}. మూలం AGMARKNET.`:
      `${row.market} reported a modal price of ₹${row.modal} per quintal for ${row.crop} on ${date}. Source: AGMARKNET / DMI.`,{uiActions,period,crop});
  }catch {
    return json(te?"మార్కెట్ నివేదిక అందుబాటులో లేదు.":"The market report is unavailable. No price was inferred.",{uiActions,period,crop});
  }
}
