import { FeaturesPage } from "@/components/story/FeaturesPage";
import { open } from "@/lib/site";

export const metadata = open("/features", "Features | KAIROS", "Every tool in KAIROS: fields and weather, satellite maps, mandi prices, plans, bills, schemes and the season's accounts, each with its date and source.");
export default function Page() { return <div className="scene-in"><FeaturesPage /></div>; }
