/** One small tile with a sign in it. Its colour keeps the page's meaning: blue brings money in, amber takes it out, green is the crop. */
import { Factory, Landmark, Sprout, Store, Warehouse, Wheat, type LucideIcon } from "lucide-react";
import s from "./desk.module.css";

export type Tint = "blue" | "amber" | "green" | "red" | "plain";
export const Tile = ({ icon: I, tint = "plain", big }: { icon: LucideIcon; tint?: Tint; big?: boolean }) => <span className={s.tile} data-tint={tint} data-big={big || undefined} aria-hidden="true"><I size={big ? 21 : 17} strokeWidth={1.9} /></span>;
const WAY: Record<string, LucideIcon> = { mill: Factory, store: Warehouse, govt: Landmark };
export const WayTile = ({ id, best }: { id: string; best: boolean }) => <Tile icon={WAY[id] ?? Store} tint={best ? "green" : "plain"} />;
export const CropTile = ({ state }: { state: string }) => <Tile icon={state === "ready" ? Wheat : Sprout} tint={state === "rest" ? "plain" : state === "look" ? "amber" : "green"} />;
