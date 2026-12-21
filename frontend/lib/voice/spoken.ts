/** Spoken form never changes the amount, currency, date or unit in the visible reply. */
export function spokenReply(source:string,locale:"en"|"te"|"hi"):string{
  let text=source.trim().replace(/\s*\(([^)]*)\)/gu,", $1").replace(/[()]/g,"").replace(/\bAGMARKNET\s*\/\s*DMI\b/gi,"Agmarknet")
      .replace(/₹\s*([\d,]+(?:\.\d+)?)/gu,(_m,n:string)=>`${n.replaceAll(",","").replace(/\.0+$/,"")} ${locale==="te"?"రూపాయలు":"rupees"}`);
  if(locale==="en")text=text.replace(/\b(20\d{2})-(\d{2})-(\d{2})\b/g,(all,y:string,m:string,d:string)=>{
    const date=new Date(Date.UTC(Number(y),Number(m)-1,Number(d)));
    return date.toISOString().slice(0,10)===all?new Intl.DateTimeFormat("en-IN",{year:"numeric",month:"long",day:"numeric",timeZone:"UTC"}).format(date):all;
  });
  return text;
}
export function spokenSentences(text:string,locale:"en"|"te"|"hi"):string[]{
  const line=spokenReply(text,locale);
  return line.split(/(?<=[.!?।])\s+(?!\d)/u).map(s=>s.trim()).filter(Boolean).slice(0,5);
}


/** Reply in the selected/recognized speech language without changing the UI locale. */
export function voiceReplyLocale(text:string,selected:"auto"|"en"|"te",detected?:string,ui:"en"|"te"|"hi"="en"):"en"|"te"|"hi"{
 if(selected!=="auto")return selected;
 if(/\p{Script=Telugu}/u.test(text))return "te";
 return detected==="en"||detected==="te"?detected:ui;
}
