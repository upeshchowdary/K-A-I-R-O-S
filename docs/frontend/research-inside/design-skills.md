# Design skills for app screens: what is worth using (checked 23 December 2026)

Scope: working screens (dashboards, detail pages, forms, maps, camera, chat), not landing pages.
Method: GitHub search, skills.sh, one marketplace ranking and one curated list, then reading the actual skill files at a pinned commit. Nothing was installed, cloned or run. The text files I read are in `skills-src/` next to this report.
Everything below is paraphrased. Rules marked **[mine]** are my own inference, not something a source states.

Checked against our stack: Next 16.5.0, React 19.3.1, MapLibre 6.21.0, Motion 15.0.1, R3F 9.8.2 / drei 10.7.9, three 0.187, GSAP 3.15.1, Tailwind 4.3.5, Playwright and axe already present.

---

## 1. Ranked table

"Use" = keep the text at hand and follow it. "Read once" = take the rules listed in section 3, do not install. "Skip" = nothing we lack, or a cost or risk that outweighs it.

| # | Repo and file (pinned) | Licence | Stars | Updated | What it adds that we lack | Risks | Verdict |
|---|---|---|---|---|---|---|---|
| 1 | **emilkowalski/skills**: [apple-design](https://github.com/emilkowalski/skills/blob/82d613b20ae1ef6e8c1951232d8f8edabf784f95/skills/apple-design/SKILL.md), [mobile-native](https://github.com/emilkowalski/skills/blob/82d613b20ae1ef6e8c1951232d8f8edabf784f95/skills/mobile-native/SKILL.md), [gestures](https://github.com/emilkowalski/skills/blob/82d613b20ae1ef6e8c1951232d8f8edabf784f95/skills/gestures/SKILL.md), [choreograph](https://github.com/emilkowalski/skills/blob/82d613b20ae1ef6e8c1951232d8f8edabf784f95/skills/choreograph/SKILL.md), [break-ui](https://github.com/emilkowalski/skills/blob/82d613b20ae1ef6e8c1951232d8f8edabf784f95/skills/break-ui/SKILL.md), [ui-research](https://github.com/emilkowalski/skills/blob/82d613b20ae1ef6e8c1951232d8f8edabf784f95/skills/ui-research/SKILL.md) | MIT | 67.6k | 17 Dec 2026 | We have six skills from this repo, but not these. Spring numbers, throw projection, rubber-banding, sheets, phone fixes, multi-element timing, worst-case data list | Text only, no hooks. Each skill opens with a canned greeting if run bare. Harmless | **Use** |
| 2 | **vercel-labs/agent-skills**: [react-view-transitions](https://github.com/vercel-labs/agent-skills/blob/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/react-view-transitions/SKILL.md) with [css-recipes](https://github.com/vercel-labs/agent-skills/blob/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/react-view-transitions/references/css-recipes.md), [nextjs](https://github.com/vercel-labs/agent-skills/blob/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/react-view-transitions/references/nextjs.md), [patterns](https://github.com/vercel-labs/agent-skills/blob/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/react-view-transitions/references/patterns.md), [troubleshooting](https://github.com/vercel-labs/agent-skills/blob/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/react-view-transitions/references/troubleshooting.md) | MIT (stated in README and the skill; no licence detected by GitHub) | 36.3k | 11 Dec 2026 | Native page transitions for exactly our Next and React versions, including the silent failure cases | None found. Text only | **Use** |
| 3 | **maplibre/maplibre-agent-skills**: [cartography](https://github.com/maplibre/maplibre-agent-skills/blob/fcad4412cdee9b535c2a004bc3bfbacb91eaea23/skills/maplibre-cartography/SKILL.md), [terrain-rendering](https://github.com/maplibre/maplibre-agent-skills/blob/fcad4412cdee9b535c2a004bc3bfbacb91eaea23/skills/maplibre-terrain-rendering/SKILL.md), [v6-migration](https://github.com/maplibre/maplibre-agent-skills/blob/fcad4412cdee9b535c2a004bc3bfbacb91eaea23/skills/maplibre-v6-migration/SKILL.md) | MIT | 173 | 22 Dec 2026 | Labels, markers and roads over satellite imagery; v6 changes that most models get wrong; repo keeps evaluation results | Cartography is marked "provisional" by its authors. Asks you to file issues; ignore | **Use** |
| 4 | **abdiraimov-otabek/dashboard-design-skill**: [SKILL](https://github.com/abdiraimov-otabek/dashboard-design-skill/blob/16253ae8fdb9a04c397baa3f58afc1de90b82d06/skills/dashboard-design/SKILL.md), [perception](https://github.com/abdiraimov-otabek/dashboard-design-skill/blob/16253ae8fdb9a04c397baa3f58afc1de90b82d06/skills/dashboard-design/references/perception.md), [components](https://github.com/abdiraimov-otabek/dashboard-design-skill/blob/16253ae8fdb9a04c397baa3f58afc1de90b82d06/skills/dashboard-design/references/components.md), [motion](https://github.com/abdiraimov-otabek/dashboard-design-skill/blob/16253ae8fdb9a04c397baa3f58afc1de90b82d06/skills/dashboard-design/references/motion.md), [qa](https://github.com/abdiraimov-otabek/dashboard-design-skill/blob/16253ae8fdb9a04c397baa3f58afc1de90b82d06/skills/dashboard-design/references/qa.md) | MIT | 1.7k | 9 Dec 2026 | The best material found on numbers that stay honest, problem salience, chart scrubbing, and a numbers-before-pixels test | **Contains an advert**: the Sign-off section tells the agent to end finished work with links to the author's products. Ignore or delete that section. Its default look (light grey page, white cards, blue accent) is the generic style the owner rejects: take the rules, not the look | **Use** the references, not the look |
| 5 | **Jakubantalik/transitions.dev**: [motion rules](https://github.com/Jakubantalik/transitions.dev/blob/b5a62e101c4dab56a63be5fd7839378131ebbeb7/build/ds/static/_motion-rules.md), [state matrix](https://github.com/Jakubantalik/transitions.dev/blob/b5a62e101c4dab56a63be5fd7839378131ebbeb7/build/ds/static/_state-matrix.md) | Custom: free to use and ship in products, not to republish as a library | 7.8k | 23 Dec 2026 | One page saying what moves in every state of every component, and what must never move | Separate paid "agent" needs a key and writes `~/.transitions-agent.json`; the two files above do not. Some recipes are paid | **Use** those two files; skip the agent |
| 6 | **heyimjames/ios-design-skills**: [camera-and-photos](https://github.com/heyimjames/ios-design-skills/blob/195b5cc2f4861f8dc289abb797ce461240160959/plugins/heyimjames/skills/camera-and-photos/SKILL.md), [chat-and-messaging](https://github.com/heyimjames/ios-design-skills/blob/195b5cc2f4861f8dc289abb797ce461240160959/plugins/heyimjames/skills/chat-and-messaging/SKILL.md) | MIT | 9 | 10 Jun 2026 | The only serious camera screen and chat screen specifications I found, with sizes and timings | SwiftUI, so values must be translated. One author's opinion, not measured. Notification copy advice is growth-hacking; skip. Installer deletes and copies rule files; do not run | **Read once** |
| 7 | **xenitV1/liquid-glass-skill**: [SKILL](https://github.com/xenitV1/liquid-glass-skill/blob/8cf508b2e5474c80d4ad6a649186f505b8548307/SKILL.md), [materials](https://github.com/xenitV1/liquid-glass-skill/blob/8cf508b2e5474c80d4ad6a649186f505b8548307/references/materials.md) | MIT | 37 | 12 Oct 2026 | Where glass belongs, regular against clear glass, rim and dimming values. Labels which numbers are Apple's and which are the author's | Ships a browser script, `refraction.js`; no network calls found, but we should not need it. Safari was not tested by the author | **Read once** |
| 8 | **openai/plugins**, build-web-data-visualization: [mobile-first](https://github.com/openai/plugins/blob/7c2121373f1000ac735b246de91e5301d6f8a565/plugins/build-web-data-visualization/references/foundations/mobile-first-responsive-visualization.md), [map zoom behaviour](https://github.com/openai/plugins/blob/7c2121373f1000ac735b246de91e5301d6f8a565/plugins/build-web-data-visualization/skills/geospatial-and-cartographic-visualization/references/multiscale-symbols-and-zoom-behavior.md), [point overlap](https://github.com/openai/plugins/blob/7c2121373f1000ac735b246de91e5301d6f8a565/plugins/build-web-data-visualization/skills/geospatial-and-cartographic-visualization/references/point-overlap-strategies.md), [visual review checklist](https://github.com/openai/plugins/blob/7c2121373f1000ac735b246de91e5301d6f8a565/plugins/build-web-data-visualization/assets/templates/human-visual-review-checklist.md) | MIT in the plugin manifest | 12.9k (whole repo) | 22 Dec 2026 | Charts and maps on phones, stale and offline data, what should scale with zoom | Heavy approval process around generated concept images; skip that part | **Read once** |
| 9 | **oil-oil/oil-ui**: [reviewer manual](https://github.com/oil-oil/oil-ui/blob/5c8578209764900df93fba6762cd74ba88e23cab/references/reviewer-manual.md), [review hand-off](https://github.com/oil-oil/oil-ui/blob/5c8578209764900df93fba6762cd74ba88e23cab/references/visual-review.md), [motion skill](https://github.com/oil-oil/oil-ui/blob/5c8578209764900df93fba6762cd74ba88e23cab/skills/oil-motion-effect/SKILL.md), [motion checks](https://github.com/oil-oil/oil-ui/blob/5c8578209764900df93fba6762cd74ba88e23cab/skills/oil-motion-effect/references/check.md) | MIT | 4.8k | 22 Dec 2026 | The strongest visual review protocol found: vetoes, score caps, a reviewer who is not told the author's reasoning, frame strips at one tenth speed | Written mostly in Chinese. Its updater contacts ui.oiloil.org and its image helper uses a hosted service (api.oiloil.org); it pre-approves some of its own scripts. Promotes a paid version | **Read once**; do not install as is |
| 10 | **kosta4a/tactile-design**: [mobile](https://github.com/kosta4a/tactile-design/blob/30495a2db7cb59a72bacea106118ffeab7af00d9/skills/tactile-design/references/mobile.md), [motion](https://github.com/kosta4a/tactile-design/blob/30495a2db7cb59a72bacea106118ffeab7af00d9/skills/tactile-design/references/motion.md), [surfaces](https://github.com/kosta4a/tactile-design/blob/30495a2db7cb59a72bacea106118ffeab7af00d9/skills/tactile-design/references/surfaces-and-layering.md) | MIT | 119 | 1 Nov 2026 | Full bottom-sheet drag specification, elevation in dark mode, travel and blur by size | Its look (warm neutral, Inter, black button) is a complete house style; do not import it | **Read once** |
| 11 | **jakubkrehel/skills**: [better-layout](https://github.com/jakubkrehel/skills/blob/2c72762dbc0c87b787ee4ec3e8c9de2579e57c5a/skills/better-layout/SKILL.md), [break](https://github.com/jakubkrehel/skills/blob/2c72762dbc0c87b787ee4ec3e8c9de2579e57c5a/skills/break/SKILL.md), [slow-motion](https://github.com/jakubkrehel/skills/blob/2c72762dbc0c87b787ee4ec3e8c9de2579e57c5a/skills/better-motion/slow-motion.md) | MIT | 14.6k | 19 Dec 2026 | Same author as make-interfaces-feel-better, split into deeper parts. Clearances, scroll hints, slow-motion defect table | Text only | **Read once** |
| 12 | **aykyusuf/crew-chief**: [web-3d-perf](https://github.com/aykyusuf/crew-chief/blob/29002a02d2fdd0683af0396322d0de60e6050acd/skills/web-3d-perf/SKILL.md), and **emiliodominguez/threejs-skills**: [performance](https://github.com/emiliodominguez/threejs-skills/blob/03856a2a49c3b5ad33045117941e9681ce8800e8/skills/threejs-performance/SKILL.md), [scene-doctor](https://github.com/emiliodominguez/threejs-skills/blob/03856a2a49c3b5ad33045117941e9681ce8800e8/skills/threejs-scene-doctor/SKILL.md) | MIT, MIT | 8, 1 | 16 and 22 Dec 2026 | A checkable budget for a small 3D accent; leak check; three r186 notes | Very low adoption. Performance rules, not taste rules. The first demands "real 3D" heroes; ignore for app screens | **Read once** |
| 13 | **educlopez/ui-craft**: [ai-chat](https://github.com/educlopez/ui-craft/blob/7899ade2076bb3e2adbfc6be051f1f55c4ab6987/.agents/skills/ui-craft/references/ai-chat.md), [finish-bar](https://github.com/educlopez/ui-craft/blob/7899ade2076bb3e2adbfc6be051f1f55c4ab6987/.agents/skills/ui-craft/references/finish-bar.md) | MIT | 535 | 18 Dec 2026 | Streaming chat states and a ten-pass finish check with severities | The plugin adds a hook that runs its script after every file edit. Reading is fine; installing the plugin is not needed | **Read once** |
| 14 | **Appllama/appllama-skills**: [app design](https://github.com/Appllama/appllama-skills/blob/7682d2c38224e35366029dfac57e22d64d17f9f8/skills/appllama-app-design-skill/SKILL.md) | MIT | 6.4k | 21 Nov 2026 | Clear laws for push, modal, sheet and back | Expo focused; built to sell a screen library through its own connection | **Read once** (navigation part) |
| 15 | **enmerasoftware/ai-design-check**: [rules](https://github.com/enmerasoftware/ai-design-check/blob/baabd95307224b345da853896652afb9662fd95e/RULES.md) | MIT | 299 | 20 Dec 2026 | A checker, not advice: contrast in a real browser, narrow phone with stress data | Runs through npx, so it downloads code. States no telemetry; I did not verify that by running it. Needs an owner's yes | **Optional tool** |
| 16 | **Dammyjay93/interface-design**: [SKILL](https://github.com/Dammyjay93/interface-design/blob/2f9be3206855bcb2d1d0af262c8bae25cba6658d/.claude/skills/interface-design/SKILL.md) | MIT | 6.2k | 20 Jun 2026 | App-only scope, and the "swap", "squint" and "signature" tests | Largely overlaps impeccable and design-engineer | Skip, keep the three tests |
| 17 | **pavlonekrasov/liquid-glass-web**: [SKILL](https://github.com/pavlonekrasov/liquid-glass-web/blob/12be7a42c913669fa236369078cca3a28791e16b/skills/liquid-glass-web/SKILL.md) | MIT | 34 | 22 Dec 2026 | Most complete glass engine for the web | Pushes its own package and a new rendering layer into the app. Useful only for its performance warnings | Skip as dependency |
| 18 | **mapbox/mapbox-agent-skills**: [cartography](https://github.com/mapbox/mapbox-agent-skills/blob/e0cc1e11dcfa503235cb3b543993e06c98870fa1/skills/mapbox-cartography/SKILL.md) | MIT | 92 | 7 Dec 2026 | One good rule: the user's own data draws above places of interest | Mostly general colour theory; Mapbox specific | Skip |
| 19 | **referodesign/refero_skill**: [craft details](https://github.com/referodesign/refero_skill/blob/89174b88275f271584e65c6ee121252de818e5a8/skills/refero-design/references/craft-details.md) | MIT | 404 | 25 Nov 2026 | Access to 150k real screens | Its README says live research needs a paid plan and sign-in. The craft file repeats what we have | Skip unless the owner buys a plan |
| 20 | **mobbin/skills** | MIT | 139 | 26 Nov 2026 | Real screen references | Tied to Mobbin's own service. I saw the file list, not the skill text | Skip for now |
| 21 | **LottieFiles/motion-design-skill** | MIT | 4.9k | 23 Nov 2026 | Timing tables | Page transitions of 400-600 ms are too slow for daily app use; the rest is generic | Skip |
| 22 | **hamen/material-3-skill** | MIT | 1.7k | 15 Jul 2026 | Material 3 tokens | Compose first; web support is described as limited | Skip |
| 23 | **dickwu/apple-design-skill** | MIT | 9.4k | 23 Dec 2026 | Apple's guidelines as local pages | Holds Apple's own wording under an MIT label. Read Apple's site instead | Skip |
| 24 | **ceorkm/mobile-app-ui-design** | none | 761 | 28 Oct 2026 | Nothing specific: 60/30/10, 8-point grid | No licence | Skip |
| 25 | **Nutlope/hallmark** | MIT | 72.3k | 11 Nov 2026 | Popular, but aimed at websites and new pages | Requires stamping its name into your CSS and logging runs | Skip |

Seen in listings but not opened, so no verdict: MengTo/Skills (3D scenes and demos), alchaincyf/huashu-design, albertirgi/replica, google-labs-code/stitch-skills.

**Already installed, with newer releases:** impeccable is at 4.13.1 here and upstream is at 4.13.20 (21 Dec 2026). taste-skill is at 2.5.1 and upstream is at 2.6.0 (17 Dec 2026). Impeccable's `mode-operate.md` and `component-review.md` are its app-screen references.

**Safety.** I scanned the 118 downloaded text files for invisible or direction-changing characters and found none. I found no instruction to override user rules or send data. The items worth avoiding are the advert in no. 4, the edit hook in no. 13, the updater and image service in no. 9, and the paid agent in no. 5.

**Gaps.** I found no skill of substance for camera screens in a mobile browser, for showing a price range, or for tasteful shader accents inside working screens. Those parts of section 3 combine several sources with my own inference, and are marked.

---

## 2. Where the sources disagree, and what I would pick

| Question | Positions | Pick |
|---|---|---|
| Do tabs slide? | Vercel and Appllama: no, sliding implies depth. Some recipe libraries slide | No slide. Move only the indicator |
| Colour of a change ("up 8%") | Dashboard skill: by meaning. ui-craft: always neutral | By meaning, always with a sign and a word. For a farmer, a higher price is good and a higher cost is bad |
| Do numbers count up on load? | Dashboard skill: never. Some marketing skills: yes | Never on load. Animate later changes only |
| Blur on entrances | Tactile and Krehel use 2-8 px; Motion Principles calls it an AI tell when repeated | At most one blurred entrance per view, none on text people are waiting to read |
| Stagger | 30-80 ms widely; Emil: never inside a container that itself enters | One entrance per container |
| Pulsing dots | Most ban them; dashboard skill allows one for live data | Only for something truly live (recording, live feed) |
| Shutter on press or release | Camera skill: press for enthusiasts, release for general users | Show feedback on press, capture on release |
| Table numbers left or right | Tactile: left. Dashboard, Krehel: right | Right, so digits line up |

---

## 3. Rules we can apply now

### 3.1 Page transitions

Source: no. 2 unless stated.

1. Choose by relationship. List to detail: directional slide plus a shared element. Tab to tab: a fade or nothing. Data arriving: a short reveal. Background refresh: nothing.
2. Timings: leaving 150 ms, entering 210 ms, movement 400 ms, slide distance 60 px. Expand or collapse 100-200 ms, route change 150-250 ms, skeleton to content 200-400 ms, shared element 300-500 ms.
3. Our Next version supports `transitionTypes` on links and `router.push`, with no experimental flag. I confirmed the prop exists in the installed package.
4. Put the directional wrapper in the page, not the layout. A wrapper in the layout around the children silently cancels the page's own transitions.
5. Set `default="none"` on named and page-level wrappers, or they cross-fade on every navigation and refresh. Leave list rows and pushed-down sections on the default, because they need the movement.
6. Three silent failures of a shared element: `default="none"` with no `share`; a typed `share` on a link that sends no type; and destination content still loading. For the last, prefetch the full route.
7. Browser back carries no type, so the back slide will not play. Untyped shared elements still morph. Design so that back looks right without the slide.
8. For text that changes size, hide the old snapshot and show the new text at full resolution; otherwise it ghosts.
9. Give fixed bars their own transition name, no animation and a high layer. For bars with a blurred background, also hide the old snapshot, or they flash.
10. Disabling the root cross-fade keeps unnamed content live. Letting pointer events through the overlay stops the page feeling frozen.
11. Never pair a shared element with a page that fades out: the source dissolves while it moves.
12. Keep the map mounted in the layout and change what sits over it. Layouts persist between routes. **[mine: applying this to the map]**
13. Navigation meaning (no. 14): push goes deeper; replace when coming back would show a finished state; a sheet that needs a second step should have been a full screen; each tab keeps its own history; tapping the active tab returns to its top.
14. A card growing into a detail view must not be stretched unevenly. Scale evenly from 0.96 to 1 and reveal with a clip; bring extra text in 50 ms later (no. 9).

```css
:root { --vt-out: 150ms; --vt-in: 210ms; --vt-move: 400ms; }
::view-transition-old(root) { display: none; }
::view-transition-new(root) { animation: none; }
::view-transition { pointer-events: none; }
::view-transition-group(app-bar) { animation: none; z-index: 100; }
::view-transition-old(app-bar) { display: none; }
@media (prefers-reduced-motion: reduce) {
  ::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*) {
    animation-duration: 0s !important; animation-delay: 0s !important;
  }
}
```

### 3.2 Glass over live imagery

Source: no. 7, with no. 1 and no. 17 where noted.

1. Glass is for controls that float over the content: bars, map controls, camera controls. Never for the content cards themselves, and never glass on glass.
2. Two kinds only.
   - **Regular**, for anything with words: about 72% tint, `blur(28px) saturate(180%)`. The background reads as soft colour, not a picture.
   - **Clear**, for icons over photos or camera: about 18% tint, plus a black layer at 35% beneath it when the picture is bright. The 35% is Apple's figure; the other numbers are the author's.
3. Text-heavy overlays need a darker veil. One shipped app reported in the skill found 32% unreadable and about 60% necessary.
4. The rim makes it look real: a 1 px ring brightest at the upper left, faint on the sides, brighter again at the lower right. An even white border looks like a sticker.
5. Small mid-grey text on glass fails. Use full-contrast text, slightly heavier. Put colour on a solid chip, not on the glass.
6. Colour one thing per bar: the main action.
7. Where content scrolls beneath a bar, fade it with a 24 px masked blur of 6 px instead of a line.
8. Always supply three fallbacks: no `backdrop-filter` support, reduced transparency (about 90% solid), and increased contrast (solid with a border).
9. Do not animate blur when reduced motion is on.
10. Do not bend a live map. The refraction trick works live only in Chromium, and the other mode copies page markup, which a map canvas does not provide. One glass library also warns that a multi-step displacement filter in Chromium's backdrop can stall for about 450 ms a frame, and limits its own bending to about 120,000 square pixels. Over the map and camera use blur, tint and rim only. **[mine: the conclusion]**
11. Keep to three or four glass pieces on screen over a moving canvas, and measure on a mid-range Android phone. **[mine]**

```css
.glass { background: rgb(18 22 20 / .62); backdrop-filter: blur(28px) saturate(180%); color: #fff; position: relative; }
.glass--clear { background: rgb(18 22 20 / .18); }          /* icons only; dim bright media 35% beneath */
.glass::before { content: ""; position: absolute; inset: 0; border-radius: inherit; padding: 1px; pointer-events: none;
  background: linear-gradient(135deg, rgb(255 255 255 / .55), rgb(255 255 255 / .1) 45%, rgb(255 255 255 / .32));
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }
@supports not (backdrop-filter: blur(1px)) { .glass { background: rgb(18 22 20 / .94); } }
@media (prefers-reduced-transparency: reduce) { .glass { background: rgb(18 22 20 / .94); backdrop-filter: none; } }
```

### 3.3 3D and shader accents inside working screens

Source: no. 12 for limits. The "when" rules are mine, because no good source covers them.

1. Allow a 3D or shader accent only when it shows the thing itself: the crop, the soil, the field's relief, the weather over that field. Never behind numbers or forms. **[mine]**
2. One canvas per screen, at most about a third of the first screen, and never the main way to read a value. **[mine]**
3. Set a budget before building: 16.6 ms a frame, about 100 draw calls on a computer and 50 on a phone.
4. Cap pixel ratio at 2; fall to 1.25 when frames are late. Three times density costs 2.25 times the pixels of two.
5. If the object is mostly still, render on demand and request a frame after each change.
6. Stop the loop when off screen or in a hidden tab. Clamp the time step to about 0.05 s so it does not jump on return.
7. Load it late, near the viewport, over a poster image of exactly the same size. Keep that image for missing WebGL, a lost context and reduced motion.
8. No state updates and no new objects inside the frame callback.
9. Open and leave the screen five times: geometry and texture counts must return to the first value.
10. Words, links and controls stay in the page, never in the canvas.
11. Judge speed in a visible browser window. Headless frame times are not reliable; counts are.

### 3.4 Charts, numbers and ranges

Source: no. 4 unless stated.

1. Pick the drawing by accuracy: position first, then length, then shade of one colour in a grid. Area and angle almost never. Colour hue names things; it never measures them.
2. Each headline number answers "compared with what?" with one short comparison.
3. Numbers are final when the screen appears. Only later changes animate: 300-500 ms for a value, 300-450 ms for a chart that moves from its old shape to its new one.
4. Bars start at zero. A line may start higher if the axis says so. Use about four gridlines at round steps.
5. Touching a bar lights it, dims the rest and puts its value and date in the headline. The swap is instant; the highlight takes 120-150 ms. Lifting the finger restores the total.
6. Use tabular figures wherever a number can change. Shorten money by cutting, never by rounding up.
7. With a base under five, say "was 1", not "-100%". Draw unfinished periods dashed. Missing data is a dash, never zero.
8. The worst value must be the most visible one. A plain light-to-dark scale hides low values, so when low is the problem, reverse the emphasis and add a warm step with a mark that is not colour.
9. On phones the chart comes first and the filters go into a sheet. Keep active filters visible while the sheet is closed. Allow vertical page scrolling over the chart (no. 8).
10. If fresh data fails to load, keep the last good chart, dimmed, with its time. Never blank it (no. 8).
11. **Ranges.** Always say what a band means: seen prices, expected prices, or a measure of confidence. Draw the band under the line in the same colour at about 18%. Two estimates whose ranges overlap must not be presented as a clear winner. (From two smaller skills: [viz-uncertainty](https://github.com/j-jayes/slides/blob/270474b1ddf5ee6bcec6d340d5ebd6b3c8845a5d/skills/viz-uncertainty/SKILL.md) and [choosing-a-chart](https://github.com/JohnnyTheTank/datawrapper-mcp-v2/blob/eca6340240427748637b9347f97d49629402895a/skills/choosing-a-chart/SKILL.md).)
12. **Price range pattern [mine].** One horizontal track on a shared scale for all markets. A thick segment for the usual range, a clear dot for today's price, a short vertical line for the farmer's break-even cost. Put the numbers at the ends, and one plain sentence: "Usually 2,150 to 2,400. Today 2,310." This adapts the bullet graph, which uses a bar one third of the track's height and a short line for the target.

### 3.5 Maps

Source: no. 3 unless stated.

1. Over satellite imagery use white labels with a dark see-through halo: `#ffffff`, `rgba(0,0,0,0.75)`, width 1.2. A light halo is the usual mistake.
2. Tint labels lightly for meaning (pale green for parks, pale blue for water). Saturated dark colours vanish at small sizes.
3. Photographs are weak in colour strength, so markers separate by saturation, not by another earth tone. Amber works; green on fields does not.
4. Give markers a thin light ring and a soft shadow at the base, lit from the same side as the terrain. A thick ring looks like a sticker.
5. Roads over imagery: greys, fully opaque, with a darker edge. Show importance by width, not colour.
6. Draw your own shapes beneath the first label layer. The user's own field, route and selection go above places of interest (no. 18).
7. Soften relief with one hillshade layer using the multidirectional method at 0.4 strength, cool see-through shadows and warm highlights. Do not stack several.
8. 3D terrain looks flat until the camera tilts. Tilt first; raise exaggeration only after that. Terrain is the most expensive feature, so share one elevation source.
9. MapLibre 6: there is no default import, sky and haze are set with `setSky`, missing icons need `setMissingStyleImageResolver`, and `map.transform` is gone.
10. Shapes on the ground scale with zoom. Markers, labels, badges and outlines keep their screen size (no. 8).
11. For dense points: clusters that open on zoom, a small centre dot inside large circles, and previous and next buttons to step through (no. 8).
12. If the task is comparing markets by price, a sorted list beats a map. Show both, and let the list carry the numbers (no. 4, no. 8).
13. On a scrolling page, use two fingers or buttons to move the map so that one finger still scrolls (no. 8).

### 3.6 Camera screens

Source: no. 6, translated from iOS; the browser parts are mine.

1. The picture fills the screen, on true black. No gradients over the viewfinder; use flat see-through black.
2. Shutter: 76 px ring with a 4 px stroke, 4 px gap, 60 px solid centre. Nothing else in the app uses that shape.
3. On press, shrink the centre to 0.88 within one frame. On release, take the photo. This prevents accidental shots and works with a keyboard. **[mine: the choice for our users]**
4. While the camera starts, hold plain black and fade the controls in over 240 ms. Fade the picture in over 160 ms once real frames arrive. No blurred placeholder.
5. After the photo: a white flash up to 85% over 180 ms, then the photo shrinks to its final place in about 380 ms. That is the confirmation, so no "saved" message. Skip the flash under reduced motion.
6. Progress appears where the result will appear: on the photo being read, not on the shutter.
7. Three permanent controls at most: shutter, choose from gallery, torch or flip. The rest go one level down.
8. Focus mark on tap: 80 px square, scale 1.4 to 1 in 220 ms, gone after 1.4 s. Show it only where the device really supports focus. **[mine: the condition]**
9. Ask for the camera only after a tap, on a screen that says why. If refused, choosing a photo must still work.
10. For a leaf photo: a light frame guide, one short instruction at a time ("Move closer"), and a sharpness check before upload with an easy retake. **[mine]**

### 3.7 Chat and voice screens

Sources: no. 13 for assistant behaviour, no. 6 for sizes, no. 9 for streaming.

1. Something visible within 400 ms of sending: the user's message at once, then the assistant's shell with a stop button.
2. Name the states: ready, writing, thinking, answering, using a tool, finished, failed. After 2 s of thinking, say what is happening.
3. Reveal streamed text in small groups of words, 180 ms each, rising 3 px. Never slow it down for effect. Settled text does not move again.
4. Stop cuts the text in the same frame, keeps what was written and adds a quiet "Stopped".
5. Follow the newest text until the user scrolls up, then stop following and offer a "latest" button.
6. Show real work as a line: "Checking Guntur prices, 1.2 s". Open it to see details.
7. The composer stays at the bottom, grows to five lines, then scrolls inside. Text is 16 px or larger.
8. Bubbles: at most 75% of the width, 18 px corners, 4 px where they meet, 2 px within a group, 14 px between speakers. Bubbles stay solid even when the bars are glass. Long assistant answers read better as plain text of 65-75 characters.
9. Animate only messages that arrive while the chat is open, never the history.
10. Charts, cards and lists inside an answer get a skeleton of their own shape, and fall back to plain text if they fail.
11. Voice: holding the button records, sliding left 80 px cancels, sliding up 60 px locks. Also offer a plain tap to start and stop, because holding is hard with wet or busy hands. **[mine: the tap option]** The level display must follow the real sound; never fake it.

### 3.8 Mobile feel

Source: no. 1 unless stated.

1. Page basics: `viewport-fit=cover`, `interactive-widget=resizes-content`, `100dvh` for app screens, safe-area padding on every bar and sheet, no tap highlight, and `touch-action: manipulation` on controls.
2. Fields at 16 px or larger. Never block zoom.
3. Hover styles only under `(hover: hover) and (pointer: fine)`. Everything pressable answers on touch-down: 0.97 scale in 100 ms.
4. While a finger is down, the element follows it exactly, with no easing. After release, a spring takes over at the finger's speed.
5. Decide where a throw lands from its speed: `landing = position + (v / 1000) * d / (1 - d)`, with v in px/s and d = 0.998. For 500 px/s that is about 249 px. Go to the nearest stop.
6. Springs: no bounce by default, settling in 0.3-0.4 s. Allow about 0.2 bounce only after a throw.
7. Past the edge, resist: `(over * size * 0.55) / (size + 0.55 * over)`.
8. Sheets: rise in about 320 ms, leave in 200 ms, solid throughout. Close when pulled past 64 px or 15% of the height, whichever is less, or on a downward flick above 0.11 px/ms. Ignore the first 4 px, and swallow the click that ends a drag (no. 10).
9. A stacked sheet must be clearly a different height from the one below it, by about 25% (no. 6).
10. Everyday touch targets are 44 px. Keep 12 px between bordered buttons and 24 px between bare icons. Let the next card in a row show by 24 px so people know to scroll (no. 11).
11. Exits are shorter than entrances: menu 150 in and 120 out, dialog 240 and 200, sheet 320 and 200 (no. 10).
12. Curve choice matters more than length. I computed the share of travel finished one 60 Hz frame after the start:

| Curve and length | after 16 ms | after 50 ms |
|---|---|---|
| `cubic-bezier(.22,1,.36,1)`, 320 ms | 21.5% | 57% |
| `cubic-bezier(.32,.72,0,1)`, 500 ms (sheets) | 7.6% | 27% |
| browser default `ease`, 320 ms | 3.3% | 20% |

13. Never animated: focus rings, keyboard highlight in lists, first appearance of loaded content, items while filtering, and error checks on each key press (no. 5).
14. Delay any loading sign by 300 ms; once shown, keep it at least 500 ms (no. 5).
15. Test on a real phone. Sticky hover, field zoom, keyboard and safe areas do not show in the desktop simulator.

### 3.9 Visual review loop

Combined from nos. 4, 8, 9, 11, 13 and 1. Each step has a pass condition.

1. **Truth first.** Use a small fixed set of data with answers worked out by hand. Compare every tile, chart, table and sentence with those answers. Pass: all agree.
2. **Capture.** 390 px phone and 1440 px computer, first view and full page, plus one very wide view for dashboards. Include loading, empty, failed, offline, longest text, keyboard open and sheet open.
3. **Three seconds.** Shrink the first screen to 480 px wide (phone shots to 180 px) and look briefly. Write what the eye lands on first and what kind of product it looks like. Pass: it lands on the answer or the problem, and it could not be another company's template.
4. **Blur.** Blur the screenshot by 8 px. Pass: one thing leads.
5. **Vetoes.** Unreadable text at real size, a main picture that looks like a placeholder, a first screen that would suit any other product, or no clear main action. Any one of these caps the score at 7 out of 10 and blocks release.
6. **Zoom to 200%.** Check seams, double borders, mismatched corners, icon alignment, single words on a last line, and cut letters.
7. **Break it.** Longest names, one item, no items, ten times the items, zero, negative, missing, a 320 px container, 200% text.
8. **Motion at a tenth of the speed.** Set the playback rate to 0.1 through `document.getAnimations()`. For Motion values, multiply durations by ten. Look for content popping, clipping, gaps, 1-2 px jumps and wrong growth origin. Then press quickly five times, and reverse halfway.
9. **Settings.** Reduced motion, reduced transparency, more contrast, colour-blind simulation, keyboard only.
10. **Fresh eyes.** A reviewer who gets only the screenshots, the original request and the constraints. Do not give them your reasons or earlier scores. Ask for at most five problems and five improvements, each with place, what is seen and what "fixed" looks like, and one thing to keep.
11. **Fix order.** Lost data or blocked task, then unreadable, then wrong emphasis, then polish. If the first finding is "rebuild this section", rebuild it; do not patch it. Repeat from step 1 after each round.
12. **Stop** when no critical or major finding remains, or when two rounds argue about taste with no visible gain.

---

## 4. Suggested use

1. For every screen, read sections 3.1, 3.8 and 3.9, plus the one that matches the screen (map, chart, camera or chat).
2. If anything is to be installed, the short list is: `apple-design`, `mobile-native`, `gestures`, `choreograph` and `break-ui` from no. 1; `react-view-transitions` from no. 2; `maplibre-cartography`, `maplibre-terrain-rendering` and `maplibre-v6-migration` from no. 3. All are text only at the pinned commits. This needs the owner's yes.
3. Keep one motion authority. Several of these skills give slightly different numbers; use the figures in this report so that screens do not drift.
4. None of these sources should set the look. They cover behaviour, legibility, timing and checking. The look comes from the owner's brief.
