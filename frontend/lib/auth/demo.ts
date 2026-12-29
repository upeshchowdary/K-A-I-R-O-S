/**
 * The demo pass: one press on the sign-in page, no email, no account (owner, 2026-12-28). It is only a mark in the browser that lets the farm
 * pages open on the sample farm. It proves nothing about anybody: a route that gives out somebody's data must never accept it.
 */
export const DEMO = "kairos.demo";
const write = (value: string, seconds: number) => { document.cookie = `${DEMO}=${value}; path=/; max-age=${seconds}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`; };
export const startDemo = () => write("1", 60 * 60 * 24 * 7);
export const endDemo = () => write("", 0);
export const inDemo = () => document.cookie.split("; ").includes(`${DEMO}=1`);
