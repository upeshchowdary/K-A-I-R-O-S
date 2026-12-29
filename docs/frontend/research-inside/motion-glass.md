# Interface motion, glass and depth for the inside pages

Research 23-24 Dec 2026. "Measured" = read from the live page with `getAnimations()`, computed styles or per-frame tracking (`probe.mjs`). "Read" = from the page's own text or source. "Tested" = my own prototype, run on this laptop (Intel UHD). Screenshots are in this folder, recipes in `recipes/`.

## The ten decisions

1. **One thing travels.** List to detail moves one real object (field photo, crop picture, map tile) for 420 ms on a spring. The rest leaves in 90 ms and arrives in about 260 ms. Header and bottom bar never move.
2. **Fix Back.** Next/React play nothing on browser Back. On Android that is most Backs. `recipes/back-transition.js` fixes it, tested on Vercel's live Next demo.
3. **Press is the signature effect.** Down in 60 ms, up on a 279 ms spring, depth set in pixels, surface and light change with it.
4. **Hover arrives at once and leaves in 150 ms.** (Linear's rule.)
5. **Springs are plain CSS `linear()` tokens.** (Airbnb's rule.) No library, no JS per frame.
6. **Glass only on floating bars over live pictures** (map, camera). Blur + own tint + one-sided edge light + contact shadow. No SVG refraction.
7. **The sky is the real sky.** Drawn once from the sun's position at the farm, exposed so white text always passes, cut at a hard horizon. No loop.
8. **3D objects are pre-rendered frames,** not live WebGL. One canvas per page at most, drawn on demand.
9. **Phone sheets are native scroll with snap points.** The browser gives finger tracking and momentum.
10. **Waiting shows the real working,** line by line, not a spinner. Numbers roll only when the value really changed.

---

## 1. Page-to-page and list-to-detail

### What I saw
| Example | Behaviour | Exact values |
|---|---|---|
| Vercel's Next demo, react-view-transitions-demo.labs.vercel.dev (measured) | Photo morphs grid to page; page slides | group 400 ms `ease`; old page fades 150 ms ease-in; new fades 210 ms after 150 ms delay; slide 60px, 400 ms ease-in-out; image pair blurs 3px at 30% |
| Same demo, browser Back (measured) | **Nothing plays.** In-page back link does play | 0 view-transition animations after `history.back()` |
| Mercury, demo.mercury.com/transactions (measured) | Row opens a floating side panel; list stays, row stays marked | panel 424px wide, radius 24; `translateX(200px)` + fade, **150 ms** `cubic-bezier(.16,1,.3,1)` |
| Mercury, another row while open (measured) | **No animation**, content swaps at once | 0 ms |
| Stripe nav (measured) | One panel resizes, content slides from the side you came from | height 300 ms `cubic-bezier(.45,.05,.55,.95)`; content 20% shift 500 ms `cubic-bezier(.4,0,.2,1)`; fade 250 ms |
| Airbnb phone search (measured) | Page blurs behind; cards fall in, 50 ms apart; footer rises | backdrop 0 to `blur(12px) saturate(3)` 450 ms `cubic-bezier(.2,0,0,1)`; cards -100px, 500 ms |
| Family (read, benji.org/family-values) | "We fly instead of teleport." Tabs move toward the tapped side; labels keep shared letters | no numbers published |
| Cosmos grid to collection (measured) | No morph: instant change with skeletons | hover scale 1.1, 400 ms |

Lesson: the first opening moves; repeats are instant. Direction carries meaning. Rauno: motion on things done hundreds of times a day makes them feel slow (rauno.me/craft/interaction-design).

### Support, December 2026
- Same-page view transitions: 93.33% of users. Chrome, Safari 18+, Firefox 144+, Samsung Internet 23+ (caniuse.com/view-transitions).
- Installed here: Next 16.5.0, React 19.3.1. `ViewTransition` and `addTransitionType` are exported; checked. **No config flag** from Next 16.3 docs on; 16.2.7 docs still showed the experimental flag.
- `<Link transitionTypes={["nav-forward"]}>` and `router.push(url, { transitionTypes })` are supported (nextjs.org/docs/app/guides/view-transitions, 16 Nov 2026).
- Limits: a loading fallback between the two pages breaks the morph, so prefetch the detail. Wrappers go in `page.tsx`, not `layout.tsx`. `<ViewTransition>` must come before any DOM node. Two mounted with one name is an error (react.dev).
- Element-scoped transitions (several at once): Chrome 147+ only. Skip for now.

### Back
React skips view transitions on `popstate` by design. `recipes/back-transition.js` holds Next's listener until the old screen is captured, then replays the event inside a transition.
Tested on the live demo: plain Back 0 animated frames; with the script the photo morphs back, first frame at 41 ms, last at 473 ms, correct page after five fast back/forward presses, no names left behind, no console errors. Frames: `back-fix.jpg`.
One open point: a first slow-motion capture, with my own 3-second override added, showed a white first frame. It did not return when I stepped the real timing frame by frame. I did not find the cause; watch for it in our app.
It stands down when the phone already animates (`hasUAVisualTransition`), for reduced motion, and where unsupported. **Not tested: a real Android phone, a real iPhone, slow pages, scroll restoring on long lists.**

### Use this
`recipes/transitions.css`, `recipes/transitions.tsx` (type-checks against the installed Next/React), demo `recipes/transition.html`, frames `transition-steps.jpg`.
Tested: median frame 16.6 ms; one 36 ms frame going in (the snapshot), none coming back.
```css
/* same object: opaque all the way, never a ghosted cross-dissolve, never stretched */
::view-transition-group(.object){animation-duration:420ms;animation-timing-function:var(--spring-move);z-index:2}
::view-transition-old(.object){display:none}
::view-transition-new(.object){animation:none;width:100%;height:100%;object-fit:cover}
/* page: 24px, not a full slide */
::view-transition-old(.page){animation:90ms linear both vt-out}
::view-transition-new(.page){animation:180ms linear 50ms both vt-in,320ms var(--spring-move) 30ms both vt-shift}
```

---

## 2. Buttons and controls

### Measured
| Product | Press | Hover / colour | Notes |
|---|---|---|---|
| Linear | `scale(.97)` | 160 ms `cubic-bezier(.25,.46,.45,.94)`; tokens: highlight in **0s**, out **.15s**, quick .1s, regular .25s | 32px high, five-layer soft shadow |
| Raycast | transform 100 ms ease-in-out, mostly `scale(.98)` | 200 ms | key-like: inset white 1px top, inset black .2 bottom, dark 2px ring |
| Vercel | `scale .97` | popover 200 ms, overlay 300 ms from `scale(.96)`, `cubic-bezier(.175,.885,.32,1.1)` | focus: 2px gap ring + 2px colour ring |
| Family | colour only, 100 ms | menu 100 ms from `scale(.96)` | bounce kept for illustrations |
| Airbnb | proportional: `.92` icons, `.99` large cards, `calc(26/28)` = 2px on a 28px control | 150 ms most used | |
| Opal, Craft, Emil | `.97` | | |
| Web Haptics | `scale(.85)` 200 ms | | too much for a work app |

Most used short duration in Linear, Vercel (second), Airbnb, Cosmos, Perplexity, Wise: **150 ms**. Stripe and Raycast: 300 ms.
Rauno's guidelines: interaction motion at most 200 ms; press .96-.9; no weight change on hover; hover styles only under `@media(hover:hover)`.

**Number changes.** NumberFlow (measured): each digit spins 900 ms on a `linear()` spring, fades 450 ms. Baristro's grinder dial (60fps.design, stepped through): a real-looking dial turns 1:1, digits blur vertically as they roll, plain - and + sit below. This is the model for bags, rupees and litres.
**Label changes.** Torph (measured): shared letters slide 600 ms; new letters rise `.35em` out of `blur(.1em)`, 571 ms spring, 86 ms apart.
**Success.** Strava (60fps.design, stepped through): the Save colour floods up from the button, then the user's own route is drawn large. Ours: the farmer's own field outline. First harvest save only; ordinary saves use the button state.
**Haptics.** Web Haptics presets (read in source): selection 8 ms, light 15 ms, success 30-60-40, error 40 x 4. `navigator.vibrate` works on Android Chrome; WebKit does not have it.

### Use this: `recipes/controls.html`, frames `controls-steps.jpg`
```css
.btn{transition:transform 279ms var(--spring-snap),box-shadow 200ms var(--out),background-color 150ms linear}
.btn:active{transform:translateY(1px) scale(calc(1 - 5/var(--w)));   /* --w = width in px, so a wide bar and a small key sink the same 5px */
  box-shadow:inset 0 1px 3px rgb(0 0 0/.35);transition-duration:60ms}
@media(hover:hover) and (pointer:fine){.btn:hover{transition-duration:279ms,200ms,0s}}   /* light on at once */
```
- **Segment**: two copies of the labels; the dark copy is revealed by one `clip-path`, so text recolours exactly at the moving edge.
- **Toggle**: thumb stretches 26 to 32px while held, then springs over.
- **Number**: one 0-9 column per digit, transform only, top and bottom masked.
- **Save**: label swap, a line that reaches 86% and waits, then finishes when the server answers.
- **Hold to confirm** (delete, money): fill 900 ms linear, release 200 ms.
- **Focus**: `outline:2px solid; outline-offset:3px`, never animated.

---

## 3. Glass

### What makes it real
From Apple's Materials page and "Meet Liquid Glass" (WWDC25 session 219), both read:
- Glass is for the **layer that floats**: bars and controls. "Don't use Liquid Glass in the content layer."
- Never glass on glass. Do not tint everything; tint only the main action.
- "Clear" glass only over rich pictures, with a **35% dark dimming layer** if the picture is bright.
- Shadow gets **stronger over text, weaker over plain light ground**. Bigger glass looks thicker.
- Icons flip dark/light with what is behind.

Cheap glass: equal white border all round, white haze fill, glass cards on a flat page, coloured glow, text on thin tint.

### Measured materials
| Product | Material |
|---|---|
| Apple Maps on the web | `blur(15px)`, white **.80**; 36px controls, radius 12, shadow `0 0 12px` at .1 |
| Apple Maps, Look Around buttons | `blur(5px)`, black **.65**, .5px white ring at .05 |
| Zoom Earth (weather map) | `blur(24px) saturate(2.4)`, dark **.70** |
| Airbnb scale | extra-thin 8px/.40; thin 36px sat 1.6/.50; regular 24px sat 1.6/.72; thick 12px sat 3/.86; extra-thick 16px sat 1.6/.925 |
| Linear header | `blur(20px)`, dark .80 to .76 |

Working tools use 65-93% tint. Thin glass is for adverts.

### Refraction: tested and rejected for our bars
I built a true lens (Snell, squircle bezel, displacement map; method explained at kube.io/blog/liquid-glass-css-svg). Images: `glass-compare.jpg`, `glass-tiers.jpg`, `glass-engines.jpg`.
- Over real delta imagery it adds almost nothing beyond edge light, tint and shadow.
- It only works in Chromium. **WebKit 27.2 answers `true` to `CSS.supports("backdrop-filter","url(#a)")` and then draws no glass at all, not even blur** (tested, Windows build). `@supports` is no protection. WebKit bug 245510 is still open; a comment there from September 2026 reports trunk crashing the GPU process on such a page.
- Firefox: reported to accept the value and render nothing (dev.to/dimonb19a). Not tested here; no Firefox installed.
- Building the maps cost 122-179 ms of main thread for three shapes.
- If refraction is ever wanted, do it inside a canvas we own (camera shutter ring), where every browser agrees.

### Cost on this laptop (tested, vsync off, map moving, time per shown frame)
| | phone-size view | laptop view |
|---|---|---|
| no bars | 0.32-0.65 ms | 0.68-0.82 ms |
| 3 solid bars | 0.30-0.69 | 0.66 |
| 3 blurred bars, 14px | 1.10-1.82 | 2.06 |
| full-screen blur | 1.46-1.56 | 1.93 |
| 3 SVG lenses | 1.20-2.07 | 2.31 |

Noisy: one or two runs each; treat as "about 1 to 1.5 ms more". Fine here. **Mid-range Android is not measured.** Firefox bug 1828248 records twitter.com stuttering from backdrop blur on old Adreno chips.
Rules: at most 2 glass bars on screen; never animate blur radius; never blur over a playing camera on a weak phone; use the solid tier when `deviceMemory <= 4` or frames drop.

### Tint floors (calculated for the worst backdrop)
| | icons 3:1 | text 4.5:1 | 7:1 |
|---|---|---|---|
| dark glass, white marks, over pure white | .47 | .60 | .73 |
| light glass, dark marks, over black | .40 | .51 | .64 |

### Use this: `recipes/glass.html`
```css
.bar{background:rgb(24 30 26/.92)}                                   /* tier 0 paints first, always readable */
@supports (backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px)){
 .bar{background:rgb(20 27 22/.62);-webkit-backdrop-filter:blur(14px) saturate(1.5);backdrop-filter:blur(14px) saturate(1.5);
  box-shadow:0 1px 2px rgb(0 0 0/.28),0 10px 24px -8px rgb(0 0 0/.38)}}
.bar::after{ /* one light from upper left, a weak bounce lower right; the rest of the edge nearly vanishes */
 content:"";position:absolute;inset:0;border-radius:inherit;padding:1px;pointer-events:none;
 background:conic-gradient(from 315deg,rgb(255 255 255/.75),rgb(255 255 255/.16) 16%,rgb(255 255 255/.05) 34%,rgb(255 255 255/.32) 50%,rgb(255 255 255/.05) 66%,rgb(255 255 255/.16) 84%,rgb(255 255 255/.75));
 mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0)}
@media(prefers-reduced-transparency:reduce),(prefers-contrast:more){.bar{background:rgb(24 30 26);-webkit-backdrop-filter:none;backdrop-filter:none}}
```
`prefers-reduced-transparency` works in Chrome 118+ and Samsung 25+ only; Safari and Firefox do not report it. Add our own "Plain bars" setting.

---

## 4. Backgrounds and 3D in working screens

### What I saw
- **Lumy** (60fps.design, stepped through): real sky ending in a **hard horizon**; sun rides its true arc; hold and slide to travel in time. Readings sit below, on plain ground.
- **Good Air** (same): one hour slider changes sky, text colour, tab bar and the sentence together. Weak point: dark text on a red dusk sky is hard to read.
- **Polestar 4 configurator** (measured): no canvas, zero WebGL draw calls, 68 images. The car is a picture with arrows, on flat grey. Even a car maker did not run live 3D there.
- **Teenage Engineering** products: large product photograph, no canvas.
- **Not Boring**: 3D on the home page is a video.
- React Three Fiber docs: a constant render loop is what "generally drains batteries the most"; use `frameloop="demand"`.
- Rivian's shop stopped at a postcode form, so I make no claim about it.

### Rules
1. A background must come from data: sun, weather, the field's own picture, terrain.
2. Working text sits on white or haze, not on the scene. The scene is a strip at the top with a hard edge.
3. Draw once, then stop. Redraw when the sun has moved 0.1 degree or the hour is scrubbed.
4. Product objects: Blender frames, 24-36 angles, scrubbed by finger. Still image first.
5. If a live canvas is needed (terrain): on demand, pixel ratio at most 1.5, stop when off screen or hidden, and only one.

### Use this: `recipes/sky.html`, images `sky-times.jpg`
Sun position by formula; Rayleigh, Mie and ozone scattering in a 96x64 shader; exported to an image; WebGL context released. **No cost afterwards.** One draw took 25-52 ms here (up to 355 ms the first time, when the browser starts its GPU): run it when idle or in a worker.
Two lessons from testing:
- Checking contrast at one point lied (4.7 where the worst point was 3.0). The recipe now darkens the exposure until white text has **4.6:1 at its worst point**. Result across six times: 4.6 to 11.8.
- The view keeps the sun right of the words.

The same sun lights the surfaces: shadows fall away from it, longer and warmer when low, neutral at night.

---

## 5. Sheets, bars, gestures

### Measured
| | Values |
|---|---|
| Vaul (Emil) | 500 ms `cubic-bezier(.32,.72,0,1)`; page behind to scale .937 with 8px corners. **Mid-drag** (160px) the page went to .949 and the dim to .80. Source: closes past 25% or faster than .4 px/ms; scroll lock 100 ms; damping `8*(ln(v+1)-2)` |
| Silk (silkhq.com) | **scroll container with `scroll-snap-type:y mandatory`**; entry 576-609 ms spring in `linear()`; page behind .91 (deep) or .97 (short); dim .20-.33 |
| Sonner (Emil) | 400 ms ease, 4 s life, swipe faster than .11 px/ms dismisses, 14px gap, scale step .05, timer pauses when the tab is hidden |
| ChatGPT (60fps.design) | pull up from the end for a new chat: ring fills with distance, turns solid at the point of no return |

CSS variables for drag position slow down with 20+ children; set `transform` on the element itself (emilkowal.ski).
Destructive swipes act on release, light ones may act mid-swipe (Rauno).

### Use this: `recipes/sheet.html`, frames `sheet-stops.jpg`
Native scroll with stops at 14%, 46% and 88% of the screen. Page scale and dim follow through a scroll timeline.
Tested with raw touch events (Pixel 7 emulation, not a phone): tracks the finger; settles on half, then on full about 300 ms after release; mid-drag page .957 and dim .25; fast flick lands on half; map above stays tappable.
Scroll timelines: Chrome 115+, Safari 26+, Firefox 159+, Samsung 23+. Without them the sheet still works and the page simply stays still. iOS needs a real-device check (known WebKit issue with `pointer-events:none` parents, described at dev.to/viliket).

Bottom bar: 64px high, 5 items, icon plus word. The active mark slides 279 ms. The bar never hides on scroll; farmers should not hunt for it.

---

## 6. Loading, optimistic, streaming, calculating

### Measured
- **Mercury skeleton**: background alpha **.10 to .16**, 1 s ease. No moving shine. Top line 2 s linear.
- **Cosmos**: placeholder text shimmer 3 s linear; blocks pulse 2 s.
- **AI SDK `smoothStream`** (docs): word by word, 10 ms apart.
- **Rauno**: optimistic by default, roll back with a message; feedback next to the button that caused it.

### Rules
| Wait | Show |
|---|---|
| under 150 ms | nothing |
| 150 ms-1 s | previous content stays at 60% opacity; line in the button |
| 1-4 s | skeleton in the exact final layout, alpha .10-.16 |
| over 4 s, or any calculation | the real steps with their real numbers |
| offline | saved on this phone, small "waiting to send" mark; no spinner |

- **Calculating**: each line lights when that part is done ("34 bags x 75 kg = 2,550 kg"). Never a fake percentage or invented steps.
- **Streaming**: whole words, no per-word fade, no blinking robot. Keep the scroll still if the farmer has scrolled up. Units and numbers land whole.
- **Skeleton to content**: 120 ms fade, no movement.
- Prices arriving live: roll the changed digits only; no green/red flash of the whole row.

---

## 7. What marks an interface as AI-made

Adrian Krebs scored 1,590 Show HN pages by computed styles (adriankrebs.ch/blog/design-slop): 22% high (4+ tells), 32% medium, 46% low. His list, plus yage.ai's audit (12 Dec 2026):

**Looks**: Inter everywhere; Space Grotesk, Instrument Serif or Geist pairings; one italic serif word in the headline; purple or indigo gradients; big coloured glows; dark mode with grey text; coloured card edge; three equal cards with an icon on top; cards in cards; a pill above the H1; numbered steps; a row of big stats; emoji icons; small capitals labels; glass cards; default shadcn/ui.
**The second wave**: cream ground, large serif, monospace small text, terracotta or sage. Removing the first set leads straight to this one.
**Words**: "elevate", "unleash", instructions meant for the developer left on screen.
**Fake life**: pulsing green dot that never changes, "VERIFIED" badges with nothing behind them.

**Motion tells (my own judgement from this session):**
- the same fade-up 20px on every block
- everything on one 300 ms ease
- hover lift with a growing shadow on things that cannot be clicked
- count-up from zero on every visit
- spring bounce on serious things such as money
- animation that cannot be interrupted, or replays on Back
- blobs, particles or grain with no source

**The opposite**: values that differ by purpose; motion that starts from what was touched; the first time animated and the tenth instant; light from one direction; real pictures and real numbers. Rauno: about 90% familiar, 10% new (rauno.me/craft/novelty).

---

## Motion tokens

Generated by `recipes/springs.mjs`. Same approach as Airbnb, own values.

| Token | Value | Use |
|---|---|---|
| `--t-press` | 60 ms linear | finger down |
| `--spring-snap` | 279 ms | release, segment, toggle, bar mark |
| `--t-hover-in` / `--t-hover-out` | 0 / 150 ms linear | hover |
| `--t-pop` | 150 ms `--out`, from scale .97 at the trigger | menus, tooltips |
| `--t-leave` | 90 ms `--exit` | anything going away |
| `--t-panel` | 200 ms `--out` first time, 0 after | side panel on laptop |
| `--spring-move` | 473 ms (420 for page morph) | shared object, sheet entry, digits |
| `--spring-settle` | 637 ms | map tile to full map only |
| `--spring-lively` | 448 ms, peak 1.086 | dropped pin, first-harvest tick. Nowhere else |
| `--out` | `cubic-bezier(.2,0,0,1)` | arriving |
| `--exit` | `cubic-bezier(.4,0,1,1)` | leaving |
| stagger | 30 ms, at most 5 items, first visit only | opening the day |

Reduced motion: no travel, 120 ms fades, sheets jump, sky unchanged (it is still).

## Effects per page

| Page | Page change | Background / 3D | Controls | Glass | Waiting |
|---|---|---|---|---|---|
| **Today** | first open of the day: up to 5 rows, 30 ms apart; after that instant | sky strip with hard horizon; hour scrub changes sky, spray window and shadow | task tick: line draws, row closes 200 ms | none | yesterday's data stays, marked with its time |
| **Map** | field photo travels into the map, 637 ms | live imagery; terrain on demand; layer change = wipe with a finger-held edge | pin drops once; pressed field outline thickens at once | search and bottom bar, tint .62 / .50 | tiles sharpen in place, no spinner over the map |
| **Camera** | shutter: frame freezes, shrinks to the result photo | the camera itself | shutter ring 60 ms press, haptic 25 ms | one bar; solid tier on weak phones | outline drawn on the found patch, then the finding |
| **Chat** | question moves up from the input, 420 ms | plain white | mic: ring follows the real voice level | none | real steps ("Reading Kankipadu prices"), then whole words |
| **Ledger** | row to panel, 200 ms first, then instant | none | digits roll on change; hold to delete | none | saved at once, "waiting to send" mark |
| **Prices** | market switch = 10px sideways swap | none | finger on the chart: line and figure follow 1:1, haptic at each day | none | last price stays with its date |
| **Forms** | step to step, 24px | small pre-rendered object that matches the choice (bag, sprayer) | dial or big - / + for amounts; error shown at the field | none | button line, then "Saved 34 bags" |

## Not verified
- No real phone was used. Test glass, sheet and Back on a mid-range Android first.
- Safari was a Windows WebKit build; Firefox was not run.
- Not opened: igloo.inc, activetheory, lusion, basement.studio, 14islands (scroll shows, outside this brief); Page Flows, Refero, Godly, screensdesign, and no Awwwards 2025-26 app/dashboard winner could be identified by search.
- Arc, Amie, Craft, Are.na, Opal, tldraw and Raycast were measured from their public pages, not from inside a signed-in app.
- The page morph and Back fix were tested on a demo and a single file, not in our app.
- The per-page table is my recommendation, not a measurement.

## Main sources
nextjs.org/docs/app/guides/view-transitions · react.dev/reference/react/ViewTransition · caniuse.com (view-transitions, css-backdrop-filter, prefers-reduced-transparency, animation-timeline) · developer.chrome.com/blog/element-scoped-view-transitions · developer.apple.com/design/human-interface-guidelines/materials · developer.apple.com/videos/play/wwdc2025/219 · bugs.webkit.org 245510 · bugzilla.mozilla.org 1828248 · kube.io/blog/liquid-glass-css-svg · interfaces.rauno.me · rauno.me/craft (interaction-design, depth, novelty) · emilkowal.ski/ui (drawer, toast, 7 tips) · github.com/emilkowalski/vaul · benji.org/family-values · github.com/lochie/web-haptics · torph.dev · number-flow.barvian.me · silkhq.com · demo.mercury.com · maps.apple.com · zoom.earth · airbnb.com · linear.app · stripe.com · vercel.com · raycast.com · polestar.com · 60fps.design · r3f.docs.pmnd.rs · ai-sdk.dev · adriankrebs.ch/blog/design-slop · yage.ai
