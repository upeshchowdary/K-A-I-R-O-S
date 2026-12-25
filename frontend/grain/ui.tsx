import s from "./ui.module.css";

export const Arrow = () => <svg className="g-arrow" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M3 10h13M11 5l5 5-5 5" /></svg>;

const CROPS = [["Paddy", "#film"], ["Tomato", "#tomato"], ["Green chilli", "#chilli"]] as const;
/** Which crop is on screen, and a way to go straight to another. */
export const CropIndex = ({ at }: { at: number }) => <nav className={s.index} aria-label="Crops">{CROPS.map(([name, href], i) => <a key={name} href={href} aria-current={i === at ? "true" : undefined}>{name}</a>)}</nav>;
