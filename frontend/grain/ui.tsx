import s from "./ui.module.css";

export const Arrow = () => <svg className="g-arrow" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M3 10h13M11 5l5 5-5 5" /></svg>;

/** The finished moments of a scene (its `data-rest`), as places the browser itself comes to rest on under a finger (.g-stop in base.css). */
export const Stops = ({ at, hold = "" }: { at: string; /** Those of them that no throw may pass. */ hold?: string }) => <>{at.split(" ").map((p) => <i key={p} className="g-stop" aria-hidden="true" style={{ scrollSnapStop: hold.split(" ").includes(p) ? "always" : undefined, top: `calc((100% - 100svh) * ${p})` }} />)}</>;

const CROPS = [["Paddy", "#film"], ["Tomato", "#tomato"], ["Green chilli", "#chilli"]] as const;
/** Which crop is on screen, and a way to go straight to another. */
export const CropIndex = ({ at }: { at: number }) => <nav className={s.index} aria-label="Crops">{CROPS.map(([name, href], i) => <a key={name} href={href} aria-current={i === at ? "true" : undefined}>{name}</a>)}</nav>;
