import nodemailer from "nodemailer";
import { mail as t } from "@/lib/i18n/account";
import { readMapEnv } from "@/lib/maps/server/env";
import { CODE_MINUTES, type Letter } from "./options";

const box = () => { const host = readMapEnv("SMTP_HOST"), user = readMapEnv("SMTP_USER"), pass = readMapEnv("SMTP_PASS"); return host && user && pass ? { host, user, pass, port: Number(readMapEnv("SMTP_PORT")) || 465, from: readMapEnv("SMTP_FROM") || user } : null; };
export const canMail = () => !!box();

/** The words of a letter, as plain text and as a page. Only our own words and a six digit code go in: nothing a visitor typed. */
export function write(l: Letter, site: string) {
  const w = t, code = l.code, note = w.note.replace("{m}", String(CODE_MINUTES));
  const text = [w.lead, code, note, site].join("\n\n");
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#dfe8ec;padding:32px 16px;font-family:Arial,Helvetica,sans-serif;color:#0c1a26"><table role="presentation" width="100%" style="max-width:480px;margin:0 auto;background:#fff;border-collapse:collapse"><tr><td style="background:#1558b0;height:10px;font-size:0">&nbsp;</td></tr><tr><td style="padding:32px"><p style="margin:0 0 24px;font-weight:bold;font-size:18px">KAIROS</p><p style="margin:0 0 20px;font-size:17px;line-height:1.5">${w.lead}</p><p style="margin:0 0 20px;font-size:38px;font-weight:bold;letter-spacing:8px">${code}</p><p style="margin:0;font-size:15px;line-height:1.5;color:#465663">${note}</p></td></tr></table></body></html>`;
  return { subject: `${code} ${w.subject}`, text, html };
}

export async function send(l: Letter, site: string): Promise<void> {
  const b = box(); if (!b) throw new Error("No mail account is set up (SMTP_HOST, SMTP_USER, SMTP_PASS).");
  await nodemailer.createTransport({ host: b.host, port: b.port, secure: b.port === 465, requireTLS: b.port !== 465, auth: { user: b.user, pass: b.pass }, connectionTimeout: 10_000, socketTimeout: 15_000 }).sendMail({ from: { name: "KAIROS", address: b.from }, to: l.to, ...write(l, site) });
}
