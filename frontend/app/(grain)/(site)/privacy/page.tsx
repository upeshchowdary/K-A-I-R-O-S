import { PrivacyPage } from "@/components/story/PrivacyPage";
import { open } from "@/lib/site";

export const metadata = open("/privacy", "Privacy | KAIROS", "What KAIROS keeps about you, where it is, which outside services get what, and how to delete it.");
export default function Page() { return <div className="scene-in"><PrivacyPage /></div>; }
