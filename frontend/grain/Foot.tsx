import { Fragment } from "react";
import s from "./foot.module.css";

const LINKS: [string, string][] = [["Overview", "/"], ["Features", "/features"], ["About", "/about"], ["Open the demo", "/app/today"], ["Where the data comes from", "/app/system"]];
const DATA = "KAIROS is a demo. Figures marked Sample belong to an invented farm. Weather: Open-Meteo (CC BY 4.0). Satellite: contains modified Copernicus Sentinel data 2026. Elevation: Copernicus DEM. Support price: Cabinet decision of 13 May 2026. Tomato prices: ETV Bharat, 27 July 2023, and Telangana Today, 8 September 2023.";

/** The end of every public page. `credits` replaces the overview's own sources on pages with other pictures. */
export function Foot({ here, credits = DATA }: { here: "/" | "/features" | "/about"; credits?: string }) {
  return (
    <footer className={s.foot}>
      {/* eslint-disable-next-line @next/next/no-img-element -- the logo exactly as supplied */}
      <img src="/brand/kairos-logo-480.webp" alt="KAIROS" width={480} height={188} loading="lazy" />
      <nav aria-label="Footer">{LINKS.map(([l, h]) => <Fragment key={h}>{h !== here && <a href={h}><span className="g-line">{l}</span></a>}</Fragment>)}</nav>
      <p>{credits}</p>
    </footer>
  );
}
