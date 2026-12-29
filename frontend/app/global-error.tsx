"use client";
import "@/grain/styles/type.css";
import "@/grain/styles/base.css";
import Broke from "./(grain)/error";
/** When the frame of the whole site breaks. It is drawn without the site's layout, so it brings its own type and base styles. */
export default function GlobalError({ error }: { error: unknown }) { return <html lang="en"><body><title>KAIROS</title><Broke error={error} /></body></html>; }
