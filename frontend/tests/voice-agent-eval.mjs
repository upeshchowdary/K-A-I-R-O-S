#!/usr/bin/env node
/* eslint-disable no-restricted-globals -- dev-only eval script: it calls the running server over HTTP, never shipped to the browser */
/**
 * Multi-turn voice-agent eval: talks to a running KAIROS server the way the call does
 * (quick path first, then the full assistant in voice mode) and scores every turn on
 * what was done (pages, filters, tools, proposals) and on the reply language.
 *
 *   node tests/voice-agent-eval.mjs --base http://127.0.0.1:3500 [--only S3] [--json out.json]
 *
 * Texts are written the way the Telugu speech model really outputs them, including
 * typical slips (dropped letters, aspirate swaps, split words) so we see whether a
 * small spelling mistake misleads the agent.
 */
const args = Object.fromEntries(process.argv.slice(2).map((a, i, all) => a.startsWith("--") ? [a.slice(2), all[i + 1]?.startsWith("--") ? true : all[i + 1] ?? true] : null).filter(Boolean));
const BASE = args.base ?? "http://127.0.0.1:3500";
/** "ephemeral" mimics the call before the history fix: quick-path turns never reach the assistant. */
const HISTORY = args.history ?? "full";
/** Milliseconds between turns: a person listens to the reply before speaking again. */
const PACE = Number(args.pace ?? 0);

const te = s => /[\u0C00-\u0C7F]/u.test(s);
const S = (id, title, turns) => ({ id, title, turns });

export const SCENARIOS = [
  S("S1", "Telugu price, then follow-ups by day and district", [
    { say: "గుంటూరు మిర్చి రేటు ఎంత", expect: { act: /markets.*Guntur.*chilli|chilli.*Guntur/ } },
    { say: "నిన్న ఎంత ఉంది", expect: { act: /yesterday|\d{4}-\d{2}-\d{2}/, actAlso: /chilli/ } },
    { say: "మరి కృష్ణా జిల్లాలో", expect: { act: /Krishna/, actAlso: /chilli/ } },
  ]),
  S("S2", "Misheard district and split crop word", [
    { say: "గుూరు లో పత్తి ధర చెప్పు", expect: { act: /Guntur/, actAlso: /cotton/ } },
    { say: "కర్నూల్ లో మొక్క జొన్న రేటు", expect: { act: /Kurnool/, actAlso: /maize/ } },
  ]),
  S("S3", "Weather with a follow-up", [
    { say: "రేపు గుంటూరు లో వర్షం పడుతుందా", expect: { tools: ["get_weather_forecast"] } },
    { say: "మరి ఎల్లుండి సంగతి ఏంటి", expect: { reply: /./ } },
    { say: "విజయవాడ లో", expect: { tools: ["get_weather_forecast"] } },
  ]),
  S("S4", "Profit, then a follow-up about costs", [
    { say: "ఈ సీజన్ లో నా లాభం ఎంత వచ్చింది", expect: { tools: ["query_money_and_profit"] } },
    { say: "ఎక్కువ కర్చు దేనికి అయింది", expect: { tools: ["query_money_and_profit"], toolsOptional: true, reply: /./ } },
  ]),
  S("S5", "Record an expense (aspirate slip ఖ→క)", [
    { say: "ఈరోజు కూలీలకు రెండు వేల రూపాయలు కర్చు అయింది రాసుకో", expect: { confirm: "add_ledger_entry", detail: /2,?000|2000/ } },
  ]),
  S("S6", "Add a task for tomorrow", [
    { say: "రేపు తూర్పు పొలంలో కలుపు తీయాలి అని గుర్తు పెట్టు", expect: { confirm: "add_farm_task" } },
  ]),
  S("S7", "Map: my field plus a layer (one complex request)", [
    { say: "మ్యాప్ లో నా పొలం చూపించి ఎన్ డి వి ఐ లేయర్ పెట్టు", expect: { act: /maps|map_command/, actAlso: /ndvi/i } },
    { say: "ఇప్పుడు శాటిలైట్ వ్యూ కి మార్చు", expect: { act: /satellite|hybrid/i } },
  ]),
  S("S8", "Crop without a district, then just the district", [
    { say: "టమాటా రేటు చూపించు", expect: { ask: true } },
    { say: "కర్నూలు", expect: { act: /Kurnool/, actAlso: /tomato/ } },
  ]),
  S("S9", "Remember a fact, then recall it", [
    { say: "నా దగ్గర మూడు ఎకరాల పొలం ఉంది, వరి వేశాను. ఇది గుర్తుంచుకో", expect: { tools: ["manage_memory"] } },
    { say: "నేను ఏ పంట వేశానో చెప్పు", expect: { reply: /వరి|paddy/i } },
  ]),
  S("S10", "Scheme eligibility", [
    { say: "పీఎం కిసాన్ కి నేను అర్హుడినా", expect: { tools: ["query_knowledge_and_schemes"] } },
  ]),
  S("S11", "Short navigation with slips", [
    { say: "లెడ్జర్ తెరు", expect: { act: /\/app\/money\/ledger/ } },
    { say: "పనులు చూపెట్టు", expect: { act: /\/app\/farm\/tasks/ } },
    { say: "వెదర్ పేజీ ఓపెన్ చెయ్", expect: { act: /\/app\/farm\/weather/ } },
  ]),
  S("S12", "English compound comparison", [
    { say: "Compare today's paddy prices in Guntur and Krishna and tell me which is higher", expect: { tools: ["reported_market_prices"] } },
    { say: "open that on screen", expect: { act: /markets/ } },
  ]),
  S("S13", "English follow-up with a pronoun", [
    { say: "open the weather page", expect: { act: /\/app\/farm\/weather/ } },
    { say: "will it rain there tomorrow", expect: { tools: ["get_weather_forecast"] } },
  ]),
  S("S14", "Market by name, then 'there'", [
    { say: "తెనాలి మార్కెట్ చూపించు", expect: { act: /markets/ } },
    { say: "అక్కడ వరి రేటు ఎంత", expect: { act: /paddy|Guntur|tenali/i } },
  ]),
  S("S15", "Inputs: cheapest urea", [
    { say: "యూరియా ఎక్కడ తక్కువ ధరకి దొరుకుతుంది", expect: { tools: ["query_inputs_and_groups"] } },
  ]),
  S("S16", "Tenglish code-mix in Telugu script", [
    { say: "నా ఫీల్డ్స్ లో ఏ ఫీల్డ్ కి వాటర్ స్ట్రెస్ ఉంది", expect: { tools: ["query_farm_status", "operate_map_workspace"] } },
  ]),
  S("S17", "Chained: open markets, filter, then go back to money", [
    { say: "మార్కెట్ పేజీ కి వెళ్లి ఉల్లి రేట్లు నెల్లూరు జిల్లాకి పెట్టు", expect: { act: /Nellore/, actAlso: /onion/ } },
    { say: "ఇప్పుడు డబ్బు పేజీ", expect: { act: /\/app\/money/ } },
  ]),
  S("S18", "Slips the quick path can't place: the assistant must still get them", [
    { say: "ఘుంటూరు మిర్చి రేఠు ఎంత", expect: { act: /Guntur/, actAlso: /chilli/ } },
    { say: "నిన్న కృష్ణా ఝిల్లా ఫత్తి రేటు", expect: { act: /Krishna/, actAlso: /cotton/ } },
    { say: "ఈరోజు ణెల్లూరు వరి దరలు", expect: { act: /Nellore/, actAlso: /paddy/ } },
  ]),
  // Harder flows: two asks in one breath, corrections, chained follow-ups, memory recall.
  S("S19", "Two asks in one sentence: price and weather", [
    { say: "గుంటూరు మిర్చి రేటు చెప్పి, అలాగే రేపు అక్కడ వర్షం పడుతుందో కూడా చెప్పు", expect: { tools: ["reported_market_prices"], toolsAll: ["get_weather_forecast"] } },
  ]),
  S("S20", "Correction replaces the last request", [
    { say: "కర్నూలు టమాటా రేటు ఎంత", expect: { act: /Kurnool/, actAlso: /tomato/ } },
    { say: "కాదు, అనంతపురం", expect: { act: /Ananthapuramu|Anantapur/, actAlso: /tomato/ } },
  ]),
  S("S21", "Two writes in one sentence", [
    { say: "ఈరోజు ఎరువులకి మూడు వేల రూపాయలు ఖర్చు అయింది, అలాగే రేపు నీళ్లు పెట్టాలి అని గుర్తు పెట్టు", expect: { confirm: "add_ledger_entry", confirmAlso: "add_farm_task" } },
  ]),
  S("S22", "Map: place, then layer, then my field", [
    { say: "మ్యాప్ లో గుంటూరు చూపించు", expect: { act: /map|maps/i } },
    { say: "శాటిలైట్ వ్యూ పెట్టు", expect: { act: /satellite|hybrid/i } },
    { say: "ఇప్పుడు నా పొలానికి వెళ్ళు", expect: { act: /field|focus|my_fields/i } },
  ]),
  S("S23", "Remember a budget, recall it later", [
    { say: "యూరియాకి నా బడ్జెట్ ఐదు వేల రూపాయలు అని గుర్తుంచుకో", expect: { tools: ["manage_memory"] } },
    { say: "ఓపెన్ మార్కెట్స్", expect: { act: /markets/ } },
    { say: "నా యూరియా బడ్జెట్ ఎంత", expect: { reply: /5,?000|ఐదు వేల/ } },
  ]),
  S("S24", "English chained follow-ups", [
    { say: "show onion prices in Kurnool", expect: { act: /Kurnool/, actAlso: /onion/ } },
    { say: "and what about yesterday", expect: { act: /yesterday|\d{4}-\d{2}-\d{2}/, actAlso: /onion/ } },
    { say: "now open the weather for Kurnool", expect: { tools: ["get_weather_forecast", "navigate_and_control_ui"] } },
  ]),
];

function actionsText(list = []) {
  return list.map(a => a.type === "navigate" ? `${a.route}?${new URLSearchParams(a.query ?? {})}`
    : a.type === "set_ui_control" ? `${a.target} ${JSON.stringify(a.patch ?? {})}`
    : `map_command ${JSON.stringify(a)}`).join(" | ");
}

async function post(path, body) {
  const started = performance.now();
  const r = await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, body: JSON.stringify(body) });
  const json = await r.json().catch(() => ({}));
  return { status: r.status, json, ms: Math.round(performance.now() - started) };
}

async function runScenario(sc) {
  const state = { route: "/app/today", history: [], facts: [], prior: undefined, pending: undefined, context: {} };
  const out = [];
  for (const turn of sc.turns) {
    if (PACE) await new Promise(done => setTimeout(done, PACE));
    const locale = te(turn.say) ? "te" : "en";
    const quick = await post("/api/voice/command", {
      text: turn.say, locale, currentRoute: state.route, planOnly: false,
      ...(state.route === "/app/markets" && state.prior ? { prior: state.prior.period, priorCrop: state.prior.crop } : {}),
      ...(state.pending ? { pending: state.pending } : {}),
      ...(HISTORY === "full" && state.last ? { last: state.last } : {}),
    });
    let reply = "", actions = [], tools = [], confirmations = [], path = "quick", ms = quick.ms, error, tokens = 0, timing;
    const CROPS = { tomato: 1, paddy: 1, maize: 1, cotton: 1, onion: 1, chilli: 1 };
    if (quick.json.handoff === true || quick.status !== 200) {
      path = "assistant";
      state.pending = undefined;
      const res = await post("/api/assistant", {
        message: turn.say, voice: true, history: state.history.slice(-12),
        context: { currentRoute: state.route, locale, ...state.context },
        memory: { facts: state.facts, episodes: [] },
      });
      ms += res.ms;
      reply = res.json.reply ?? "";
      actions = res.json.uiActions ?? [];
      tools = res.json.meta?.tools ?? [];
      tokens = res.json.meta?.promptTokens ?? 0;
      timing = { llm: res.json.meta?.llmMs, tools: res.json.meta?.toolMs };
      const d = res.json.contextPatch?.lastDistrict, c = res.json.contextPatch?.lastCrop?.toLowerCase();
      state.last = tools.includes("reported_market_prices") && d ? { district: d, period: "latest", ...(CROPS[c] ? { crop: c } : {}) } : undefined;
      confirmations = res.json.confirmations ?? (res.json.confirmation ? [res.json.confirmation] : []);
      if (!res.json.ok) error = res.json.errorCode ?? `HTTP ${res.status}`;
      if (res.json.contextPatch) Object.assign(state.context, res.json.contextPatch);
      for (const m of res.json.memoryMutations ?? []) {
        state.facts = state.facts.filter(f => f.key !== m.key);
        if (m.action === "save") state.facts.push({ key: m.key, category: m.category ?? "farm_fact", text: m.text ?? "" });
      }
      state.history.push({ role: "user", content: turn.say }, { role: "assistant", content: reply });
    } else {
      reply = quick.json.reply ?? "";
      actions = quick.json.uiActions ?? [];
      const c = quick.json.clarification;
      state.pending = c?.period ? { period: c.period, ...(c.crop ? { crop: c.crop } : {}) } : undefined;
      const q = quick.json;
      state.last = q.period && q.district ? { district: q.district, period: q.period, ...(q.crop ? { crop: q.crop } : {}) } : undefined;
      if (state.last) Object.assign(state.context, { lastDistrict: q.district, ...(q.crop ? { lastCrop: q.crop } : {}) });
      if (HISTORY === "full") {
        const did = actionsText(actions);
        state.history.push({ role: "user", content: turn.say }, { role: "assistant", content: reply, ...(did ? { meta: `Steps: ${did}`.slice(0, 500) } : {}) });
      }
    }
    const nav = actions.find(a => a.type === "navigate");
    if (nav) {
      state.route = nav.route;
      const period = quick.json.period;
      state.prior = path === "quick" && period ? { period, crop: quick.json.crop } : undefined;
    }
    const act = actionsText(actions);
    const e = turn.expect;
    const fails = [];
    if (error) fails.push(`error ${error}`);
    if (e.act && !e.act.test(act)) fails.push(`act !~ ${e.act}`);
    if (e.actAlso && !e.actAlso.test(act)) fails.push(`act !~ ${e.actAlso}`);
    if (e.tools && !e.toolsOptional && !e.tools.some(t => tools.includes(t))) fails.push(`tools ${JSON.stringify(tools)} lack ${e.tools.join("|")}`);
    if (e.confirm && !confirmations.some(c => c.operation === e.confirm)) fails.push(`no ${e.confirm} proposal (${confirmations.map(c => c.operation).join(",") || "none"})`);
    if (e.confirmAlso && !confirmations.some(c => c.operation === e.confirmAlso)) fails.push(`no ${e.confirmAlso} proposal`);
    if (e.toolsAll && !e.toolsAll.every(t => tools.includes(t))) fails.push(`tools ${JSON.stringify(tools)} lack all of ${e.toolsAll.join("+")}`);
    if (e.detail && !confirmations.some(c => e.detail.test(JSON.stringify(c)))) fails.push(`proposal !~ ${e.detail}`);
    if (e.reply && !e.reply.test(reply)) fails.push(`reply !~ ${e.reply}`);
    if (e.ask && !/[?？]\s*$|ఏ జిల్లా|which/u.test(reply.trim())) fails.push("did not ask");
    if (locale === "te" && reply && !te(reply)) fails.push("reply not in Telugu");
    if (!reply.trim()) fails.push("empty reply");
    out.push({ say: turn.say, path, ms, tokens, timing, act, tools, confirmations: confirmations.map(c => c.operation), reply, pass: fails.length === 0, fails });
  }
  return out;
}

const only = typeof args.only === "string" ? new Set(args.only.split(",")) : undefined;
const results = [];
for (const sc of SCENARIOS) {
  if (only && !only.has(sc.id)) continue;
  const turns = await runScenario(sc);
  results.push({ id: sc.id, title: sc.title, turns });
  for (const [i, t] of turns.entries()) {
    console.log(`${t.pass ? "PASS" : "FAIL"} ${sc.id}.${i + 1} [${t.path} ${t.ms}ms${t.tokens ? ` ${t.tokens}tok` : ""}${t.ms > 2500 && t.timing ? ` llm ${t.timing.llm}ms tools ${JSON.stringify(t.timing.tools)}` : ""}] ${t.say}`);
    if (!t.pass) console.log(`     ${t.fails.join("; ")}\n     act: ${t.act || "-"} | tools: ${t.tools.join(",") || "-"}\n     reply: ${t.reply.slice(0, 160)}`);
  }
}
const all = results.flatMap(r => r.turns);
const passed = all.filter(t => t.pass).length;
const lat = all.map(t => t.ms).sort((a, b) => a - b);
console.log(`\n${passed}/${all.length} turns pass (${Math.round(100 * passed / all.length)}%) · scenarios fully passing ${results.filter(r => r.turns.every(t => t.pass)).length}/${results.length} · median ${lat[Math.floor(lat.length / 2)]} ms · p90 ${lat[Math.floor(lat.length * 0.9)]} ms`);
if (typeof args.json === "string") (await import("node:fs")).writeFileSync(args.json, JSON.stringify({ base: BASE, history: HISTORY, results }, null, 2));
