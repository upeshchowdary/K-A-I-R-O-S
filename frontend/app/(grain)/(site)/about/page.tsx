import { AboutPage } from "@/components/story/AboutPage";
import { open } from "@/lib/site";

export const metadata = open("/about", "About | KAIROS", "What KAIROS is and is not: how it helps a farmer in Andhra Pradesh choose the right moment, and what happens to what you write.");
export default function Page() { return <div className="scene-in"><AboutPage /></div>; }
