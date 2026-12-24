/** One small tile with a sign in it. Its colour keeps the page's meaning: blue brings money in, amber takes it out, green is the crop. */
import { ArrowDownLeft, Droplets, Factory, Landmark, Package, Receipt, Sprout, Store, Tractor, Truck, Users, Warehouse, Wheat, type LucideIcon } from "lucide-react";
import s from "./desk.module.css";

export type Tint = "blue" | "amber" | "green" | "red" | "plain";
export const Tile = ({ icon: I, tint = "plain", big }: { icon: LucideIcon; tint?: Tint; big?: boolean }) => <span className={s.tile} data-tint={tint} data-big={big || undefined} aria-hidden="true"><I size={big ? 21 : 17} strokeWidth={1.9} /></span>;
const COST: Record<string, LucideIcon> = { inputs: Package, labour: Users, transport: Truck, irrigation: Droplets, interest: Landmark, harvest: Tractor };
export const EntryTile = ({ kind, category }: { kind: string; category: string }) => (kind === "sale" ? <Tile icon={ArrowDownLeft} tint="blue" /> : <Tile icon={COST[category] ?? Receipt} tint="amber" />);
const WAY: Record<string, LucideIcon> = { mill: Factory, store: Warehouse };
export const WayTile = ({ id, best }: { id: string; best: boolean }) => <Tile icon={WAY[id] ?? Store} tint={best ? "green" : "plain"} />;
export const CropTile = ({ state }: { state: string }) => <Tile icon={state === "ready" ? Wheat : Sprout} tint={state === "rest" ? "plain" : state === "look" ? "amber" : "green"} />;
