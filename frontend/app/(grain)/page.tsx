import { Overview } from "@/grain/Overview";
import { AlongLater } from "@/inside/help/AlongLater";
import { open } from "@/lib/site";

export const metadata = open("/", "KAIROS: what is one grain of paddy worth?", "Live weather, satellite maps, mandi prices and a farm's own records in one place, for farmers in Andhra Pradesh.");
export default function Page() { return <div className="scene-in"><Overview /><AlongLater /></div>; }
