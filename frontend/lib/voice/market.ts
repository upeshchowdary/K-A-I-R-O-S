export const voiceCrops = ["tomato","paddy","maize","cotton","onion","chilli"] as const;
export type VoiceCrop = typeof voiceCrops[number];
const names:Record<VoiceCrop,readonly string[]> = {
 tomato:["tomato","tomatoes","టమాట","టమాటా"],
 paddy:["paddy","వరి","ధాన్యం"],
 maize:["maize","corn","మొక్కజొన్న"],
 cotton:["cotton","పత్తి"],
 onion:["onion","onions","ఉల్లి","ఉల్లిపాయ"],
 chilli:["chilli","chili","chilies","మిర్చి"],
};
export function voiceCrop(raw:string):VoiceCrop|undefined{
 const key=raw.trim().toLowerCase().normalize("NFKC");
 return voiceCrops.find(c=>names[c].includes(key));
}
export function reportedVoiceCrop(label:string,crop:VoiceCrop):boolean{
 const key=(label.split(".").at(-1)??label).normalize("NFKC").toLowerCase().trim().replace(/[-_]+/g," ");
 if(names[crop].includes(key))return true;
 return crop==="paddy" && ["paddy common","paddy fine","paddy dhan common","paddy dhan fine"].includes(key);
}
