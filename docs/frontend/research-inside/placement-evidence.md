# Where things go: placement evidence for the inside pages of a farm decision app

Date: 23 December 2026. Users: farmers in Andhra Pradesh, mid-range Android, bright sun, sometimes wet or dusty hands, mixed literacy, English now and Telugu later. Also laptop.

## The answer in five lines

1. **Read at the top, act at the bottom.** On phones about 70% of looking time goes to the top half and only 14% to the bottom third [E1], while the thumb comfortably covers only about 36 cm² (roughly 35-40% of a modern screen) [E2]. So the answer sits in the top half and the main button in a fixed bar at the bottom.
2. **One answer and one main button per page.** The button is 358 x 56 px on the phone and left-aligned under the content on desktop.
3. **Five labelled tabs, no hamburger, at most two levels deep.** Hidden menus lose use and findability [E8], and people with less schooling get lost in hierarchies [E30, E31].
4. **Say ranges in words and numbers first, draw them second.** 36% of people misread a drawn range as something else; text nearly removed the error [E23].
5. **Every money, stock or message action shows the exact values and waits for one clear tap.** Voice never confirms by itself [E33, E40].

## How to read this

- **Seen**: `Full` = I read the relevant results text of the paper. `Page` = I read the publisher's own web article or guideline. `Abstract` = abstract only. `Second-hand` = reported by another source.
- **Strength**: `Strong`, `Medium`, `Weak`, judged for our decision, not for the paper's quality alone.
- **[Derived]** marks numbers I calculated or chose from the evidence. They are design decisions, not published findings.
- Almost none of the thumb, form, chart or animation studies used Indian farmers. The rows based on Indian farmers or low-income Indian users are E24 and E30-E36. Treat the rest as good defaults to test.

---

# 1. Evidence table

## Touch, grip and attention

| ID | Finding | Source | Seen / strength | What it means for us |
|---|---|---|---|---|
| E1 | Phone eye tracking, 30 recruited, 24 analysed: almost 70% of attention on the top half of the screen, 14% on the bottom third. 20 of 24 people showed the pattern. | [Lagun et al., SIGIR 2014](https://research.google/pubs/towards-better-measurement-of-attention-and-satisfaction-in-mobile-search/) | Full / Medium (search pages, small phone) | The answer goes in the top half. Never put a warning only at the bottom. |
| E2 | Thumb area reachable without shifting grip: 33.6-41.9 cm², mean 36.4 cm², on four phones from 4.0 to 6.0 inch. It did not grow with phone size (r = -.30, not significant). 16 right-handed people. An earlier model with 20 people predicts reach from hand size, phone size and grip. | [Le et al., CHI 2018](https://www.medien.ifi.lmu.de/pubdb/publications/pub/le2018fingersrange/le2018fingersrange.pdf); [Bergstrom-Lehtovirta & Oulasvirta, CHI 2014](https://dl.acm.org/doi/10.1145/2556288.2557354) | Full; Abstract / Medium | Bigger phones do not give more reach. On 390x844 the comfortable area is about 40% of the screen, on a 6.6 inch Android about 35% [Derived]. |
| E3 | 1,333 street observations, 780 touching: 49% one hand, 36% cradled, 15% two hands. One-handed: 67% right thumb, 33% left. Grip changes every few seconds. Hoober later told readers to ignore his own thumb-zone drawings, because people touch the centre most. | [Hoober 2013](https://www.uxmatters.com/mt/archives/2013/02/how-do-users-really-hold-mobile-devices.php) | Page / Medium | Design for both hands. Use full-width buttons, not a right-corner button. Do not build on the popular red/green thumb map. |
| E4 | People tap most accurately in the centre: targets can be 7 mm there but need about 12 mm in corners. 75% touch with one thumb. | [Hoober 2017](https://www.uxmatters.com/mt/archives/2017/03/design-for-fingers-touch-and-people-part-1.php) | Page / Medium (method lightly reported) | No critical control in a corner unless its tap area is large and another route exists. |
| E5 | One-handed thumb, 20 people: errors stop improving at 9.6 mm. Authors recommend 9.2 mm for single taps and 9.6 mm for repeated taps. Comfort highest in the centre (5.7 of 7), lowest top-left and bottom-left (3.7). | [Parhi, Karlson & Bederson, MobileHCI 2006](https://www.microsoft.com/en-us/research/?p=155150) | Full / Strong for size (old device, young right-handed sample) | 9.2-9.6 mm is 55-58 px on a 390 px iPhone and 53-55 dp on a typical Android [Derived]. Use 56. |
| E6 | Walking, 16 people: target selection 31% slower with 23% more errors. A 40% larger target cancels the loss. Larger text did not help reading because it added scrolling. | [Schildbach & Rukzio, MobileHCI 2010](https://www.uni-ulm.de/fileadmin/website_uni_ulm/iui.inst.100/institut/Papers/Prof_Rukzio/2010/SchildbachMobileHCI2010.pdf) | Full / Medium | Make buttons bigger for the field, but do not inflate body text without limit. |
| E7 | Water on the glass: selecting a target took 2.54 s, against 0.55 s once the software filtered the water. Swipes and pinches were also misread. | [Tung et al., RainCheck, ICMI 2018](https://faculty.washington.edu/wobbrock/pubs/icmi-18.02.pdf) | Full (sample size not found) / Medium | Every swipe or pinch must also have a plain button. |
| E7b | Platform and legal floors: Android 48 dp (about 9 mm) with 8 dp gaps; Apple 44 pt; WCAG 2.2 AA 24 px, AAA 44 px. Taps are also systematically skewed: a correction learned from 120 million taps cut errors 7.8%. | [Android](https://support.google.com/accessibility/android/answer/7101858?hl=en); [Apple](https://developer.apple.com/design/human-interface-guidelines/buttons); [WCAG 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html); [Henze et al. 2011](https://eprints.lancs.ac.uk/id/eprint/57576) | Page; Abstract for Henze / Strong | 48 px is the floor, not the goal. Passing WCAG's 24 px is not enough outdoors. |

## Navigation and scanning

| ID | Finding | Source | Seen / strength | What it means for us |
|---|---|---|---|---|
| E8 | 179 people, 6 sites. Phone: navigation used in 57% of cases when hidden, 86% when partly visible, and tasks 15% slower when hidden. Desktop: 27% hidden against 48% visible, and at least 39% slower. Content was over 20% harder to find. | [NN/g hamburger study 2016](https://www.nngroup.com/articles/hamburger-menus/) | Page / Strong | Visible bottom tabs on phone, visible left rail on desktop. |
| E9 | Bottom bar holds 3-5 destinations. Apple: keep tabs visible, always label them, avoid a "More" tab because it hides things. Android: use a rail, not a bottom bar, on large screens. | [Android](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns); [Apple tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars); [NN/g 2015](https://www.nngroup.com/articles/mobile-navigation-patterns/) | Page / Medium (guidelines, not trials) | Five tabs. No sixth, no More. |
| E10 | Novices learned best with text labels or icon plus label. Icon-only was worst at first and for later recall. Icon plus label was rated easiest. | [Wiedenbeck 1999](https://scilit.com/publications/69a8ee4f1d6cf726a650945daf8a929a); [NN/g icons](https://www.nngroup.com/articles/icon-usability/) | Abstract; Page / Medium (60 students, second-hand) | Every icon has a visible word, always. |
| E11 | Desktop eye tracking: people look at the left half about 80% of the time and tend to ignore right columns. Vertical menus scan faster and cope with more than 7-9 items. | [NN/g left navigation](https://www.nngroup.com/articles/vertical-nav/) | Page (sample size not given) / Medium | Left rail. The right column is only for supporting detail. |
| E12 | F-shaped reading appears when text has no structure (45+ and 47 people). Clear headings shift people to "layer-cake" scanning, which works better. | [F-pattern](https://www.nngroup.com/articles/f-shaped-pattern-reading-web-content/); [layer-cake](https://www.nngroup.com/articles/layer-cake-pattern-scanning/) | Page / Medium | The F-pattern is a symptom, not a layout to copy. Use headings that state the finding. |
| E13 | 120 people, 1920x1080: 57% of viewing time above the fold, 74% in the first two screens. | [NN/g scrolling 2018](https://www.nngroup.com/articles/scrolling-and-attention/) | Page / Strong for desktop | What matters is on screen one. Aim for two screens per page. |
| E14 | Looks are judged in 17-50 ms. Low visual complexity helps most, familiarity somewhat. But with 80 people in a real task, beauty did not raise perceived usability, while poor usability lowered beauty ratings. | [Tuch 2012 first impressions](https://research.google/pubs/pub38315/); [Lindgaard 2006](https://tandfonline.com/doi/abs/10.1080/01449290500330448); [Tuch 2012 "Is beautiful really usable?"](https://research.google/pubs/is-beautiful-really-usable-toward-understanding-the-relation-between-usability-aesthetics-and-affect-in-hci/) | Abstract / Medium, **contested** | Simple and familiar looks good. Beauty will not hide a slow page. |
| E15 | Mobile maps: people liked seeing a map, but it made choosing slower. List first, map as an option. A map inside a scrolling page traps the thumb, because swipes start in the lower half. Google's "cooperative" mode needs two fingers to pan. | [NN/g maps](https://www.nngroup.com/articles/mobile-maps-locations/); [Google Maps](https://mapsplatform.google.com/resources/blog/smart-scrolling-comes-to-mobile-web-maps/) | Page; search extract / Medium | Embedded maps are still pictures with an "Open map" button. |
| E16 | Bottom sheets fail when there is no clear way out, when they stack, or when they cover needed content. | [NN/g 2023](https://www.nngroup.com/articles/bottom-sheet/) | Page / Medium | One sheet at a time, with a visible Close button and working Back. |

## Buttons, forms and steps

| ID | Finding | Source | Seen / strength | What it means for us |
|---|---|---|---|---|
| E17 | Six button layouts, 23 people, eye tracking. Buttons left-aligned with the fields were fastest. The one layout with an unexpected position made 6 people press Cancel by mistake and cost about 6 s. | [Etre / Wroblewski](https://www.lukew.com/ff/entry.asp?571) | Page / Medium (desktop, small) | Desktop: main button under the last field, on the left edge. One order everywhere. |
| E18 | No trial shows OK-first or OK-last is better. Consistency is what matters. Apple: one or two prominent buttons per view, same size for options, never make a destructive action the primary one. | [NN/g](https://www.nngroup.com/articles/ok-cancel-or-cancel-ok/); [Apple](https://developer.apple.com/design/human-interface-guidelines/buttons) | Page / Weak on order | Pick one order and never change it. |
| E19 | 65 people: forms rebuilt with 20 guidelines were 18-33% faster, significant on two of three forms, with fewer failed submissions. | [Seckler et al., CHI 2014](https://research.google/pubs/designing-usable-web-forms-empirical-evaluation-of-web-form-improvement-guidelines/) | Full / Strong (combined effect, not each rule) | One column, label above, format stated, few fields. |
| E20 | Labels above fields: eye moves label to field in about 50 ms, against 500 ms for left-aligned side labels. On phones side labels cut off what people type (18 sites tested). | [Penzo 2006](https://www.uxmatters.com/mt/archives/2006/07/label-placement-in-forms.php); [Baymard](https://baymard.com/blog/mobile-form-usability-label-position) | Page / Medium | Label above, always visible, never only inside the field. |
| E21 | Checking a field after the person leaves it: 22% more success, 22% fewer errors, 42% faster than checking on submit (22 people). Warning before typing was worst. | [Wroblewski, A List Apart 2009](https://alistapart.com/article/inline-validation-in-web-forms/) | Page / Medium (small) | Check on leaving the field. Message directly under it. |
| E22 | One step per page suits rare or unfamiliar tasks and tasks that branch. But in a 2,100-person phone survey with no branches, scrolling was faster with fewer technical problems than paging. | [NN/g wizards](https://www.nngroup.com/articles/wizards/); [GOV.UK](https://design-system.service.gov.uk/patterns/question-pages/); [Mavletova & Couper 2014](https://publications.hse.ru/en/view/100571784) | Page; Abstract / Medium, **contested** | Wizard for purchase check, eligibility and setup. Single short page for a money entry. |
| E22b | Half of all errors in a rural health data study came from number fields, though they were 3 of 12 questions. Up/down steppers produce fewer errors than keypads. In 2015, 54% of mobile shops tested broke the keypad guideline. | [Medhi et al., TOCHI 2011](https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/ToCHI2711_Medhi.pdf); [Oladimeji et al. 2011](https://link.springer.com/doi/10.1007/978-3-642-23768-3_15); [Baymard](https://baymard.com/blog/mobile-touch-keyboards) | Full; Abstract; search extract / Strong | Number keypad for money, stepper for small counts, always read the number back in words. |

## Numbers, ranges, charts and choice

| ID | Finding | Source | Seen / strength | What it means for us |
|---|---|---|---|---|
| E23 | 36% read a drawn temperature range as the day's high and night's low. With plain text 94% got it right, with equal trust and decision quality. Redrawing the graphic did not fix it. | [Savelli & Joslyn 2013, in Joslyn & Savelli 2021](https://www.frontiersin.org/journals/computer-science/articles/10.3389/fcomp.2020.590232/full) | Second-hand via the authors' own review / Strong | Words and numbers carry the range. A drawing only supports it. |
| E24 | **Indian farmers.** Coffee farmers in Karnataka given "60% chance of 1 inch or more" reported higher trust and formed closer expectations than those told one number. In the wider trial, farmers were 15% less likely to answer after a false alarm, and early errors hurt most. | [PxD summary](https://precisiondev.org/?p=5119); [PxD paper](https://precisiondev.org/wp-content/uploads/2025/03/Weather_CHS.pdf) (1,212 in field lab, about 27,000 in service) | Page (no effect sizes); Full / Strong fit | Show chance plus amount, explained as "8 times out of 10". Never show a bare single forecast. |
| E25 | 408 US online workers: 50-dot plots gave decisions worth 97% of the best possible, 5 points above no uncertainty. Some text versions came close and one (85%) did poorly. An earlier study: dot plots cut variance about 1.15 times. Users still want one main number, but if it is too prominent they ignore the range. | [Fernandes et al., CHI 2018](https://mucollective.northwestern.edu/files/2018-UncertainBusDecisions-CHI.pdf); [Kay et al., CHI 2016](https://idl.uw.edu/papers/when-ish-is-my-bus) | Full / Strong for method, Medium fit | Dot plots are for a second layer, not page one. They needed practice and trained online workers. |
| E26 | 5 experiments, 5,780 people: stating uncertainty lowered trust only slightly, mostly when said in vague words. Numeric ranges cost very little. | [van der Bles et al., PNAS 2020](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7149229/) | Abstract / Strong | "₹5,800 to ₹6,400" is safe. "May vary" is not. |
| E27 | A "low quality evidence" label lowered trust and intended use (2,140 people). "High quality" gave no significant lift. A follow-up (6,489) found unclear quality is treated like low. | [Schneider et al. 2021](https://doaj.org/article/10dc6f83311943838557e06ff4be64a9); [2022](https://www.cambridge.org/core/journals/judgment-and-decision-making/article/effects-of-communicating-scientific-uncertainty-on-trust-and-decision-making-in-a-public-health-context/721727C5DA7F0438804568657808D951) | Abstract / Strong | Weak-evidence labels work and must sit beside the advice, not in a footnote. |
| E28 | Length and position are read fastest; colour, area and angle poorly for amounts. On phones (96 people) small multiples beat animation for speed; for ranges over time (87) straight layouts beat round ones. An earlier study found animation enjoyable but error-prone. | [NN/g dashboards](https://www.nngroup.com/articles/dashboards-preattentive/); [Brehmer 2020](https://arxiv.org/abs/1907.03919); [Brehmer 2018](https://www.microsoft.com/en-us/research/publication/visualizing-ranges-over-time-on-mobile-phones-a-task-based-crowdsourced-evaluation/); [Robertson 2008](https://www.microsoft.com/en-us/research/?p=145396) | Page; Abstract / Strong | Straight bars and lines. No gauges, rings, donuts or animated charts for decisions. |
| E29 | Middle options are chosen more often (142 observations), and so are items in the visual centre (two eye-tracking studies). Choice overload depends on conditions: strong when options are complex and people unsure (99 observations, 7,202 people), near zero on average in an earlier review. The decoy effect often fails to replicate. | [Neumann 2016](https://opus.cloud1.lib.uts.edu.au/handle/10453/43933); [Atalay 2012](https://econpapers.repec.org/RePEc:oup:jconrs:doi:10.1086/665984); [Chernev 2015](https://www.kellogg.northwestern.edu/academics-research/research/detail/2015/when-product-assortment-leads-to-choice-overload-a-conceptual/); [Frederick 2014](https://business.columbia.edu/faculty/research/limits-attraction) | Abstract / Medium, **contested** | Three side-by-side plans push people to the middle one. Stack them and state the order rule. |
| E29b | Comparison tables work for 5 or fewer items; about 2 fit on a phone. Keep headers in view. Tabs hide the comparison. | [NN/g](https://nngroup.com/articles/comparison-tables/) | Page / Medium | Phone: compare row by row, never plan by plan in tabs. |
| E29c | Unit prices on separate shelf tags cut spending 1%. The same prices in one organised list cut it 3%. | [Russo 1977](https://scilit.com/publications/39150deb20f7ff6e252ba174384ad783) | Abstract / Medium (US shop, old) | Quotes go in one list with one shared unit. |

## Literacy, voice and trust in India

| ID | Finding | Source | Seen / strength | What it means for us |
|---|---|---|---|---|
| E30 | 90 low-literacy people in four countries: 56 could not navigate hierarchical menus and 48 did not know content continued below the screen. In banking tasks: text 0% completed, voice 72%, graphics with audio 100% but twice as slow. | [Medhi et al., TOCHI 2011](https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/ToCHI2711_Medhi.pdf) | Full / Strong fit, but old phones | Shallow structure. Show a cut-off card so people see there is more below. Smartphone use since then has made scrolling familiar to many. |
| E31 | 60 low-income people in India: less schooling predicted worse navigation of hierarchies, even with no text on screen. | [Medhi et al., CHI 2013](https://www.microsoft.com/en-us/research/?p=164235) | Abstract / Strong fit | Icons do not fix a deep menu. Flatten it. |
| E32 | Review of 53 studies: numbers are understood better than text; keep little per screen; flat or linear navigation; help reachable from every screen; no jargon; audio or video help. | [Srivastava et al., SARAL, CSCW 2021](https://www.shivanikapania.com/assets/cscw2021paper.pdf) | Full / Strong fit | Ask must be reachable from every page: as a tab, and in the top bar when tabs are hidden. |
| E33 | 45 Gujarat farmers: pressing keys beat speaking, 74% to 61% task completion. After a recognition error, speech completion fell from 67% to 42%. | [Patel et al., CHI 2009](https://hci.stanford.edu/publications/2009/chi2009_patel.pdf) | Full / Strong fit, old speech technology | Voice for asking, buttons for choosing. |
| E34 | 34 potato farmers in rural Jharkhand: all illiterate participants preferred audio only; 16 of the literate and semi-literate preferred audio plus text, to re-read medicine names and amounts. Farmers distrusted shopkeepers and company apps, and checked advice against what they knew. | [Jain et al., FarmChat 2018](https://ubicomplab.cs.washington.edu/pdfs/farmchat.pdf) | Full / Strong fit | Every spoken answer leaves a written slip with names and amounts. Name the source and say who earns from it. |
| E35 | 30 smartphone users from low-income India: 20 sent voice notes, and 23 relied on another person to get started. | [Microsoft Research India, COMPASS 2022](https://www.microsoft.com/en-us/research/?p=839809) | Full / Strong fit, interviews | Setup must survive a helper, a pause and a shared phone. |
| E36 | 200 illiterate people: richer media was not always better understood. Voice sped things up. Simple drawings beat photos for ideas. | [Medhi et al., WWW 2007](https://archives.iw3c2.org/www2007/paper764.php.html) | Abstract, plus second-hand for drawings / Medium | Drawings for actions, real photos only where the thing itself matters (leaf, packet). |
| E37 | Colour meaning: 388 people in the US and India shared 5 of 7 tested colour-emotion links. This did not test interface status colours. About 8% of men have a colour vision deficiency (varies by group). | [Barchard et al., UNLV poster](https://img.faculty.unlv.edu/lab/conference-presentations/conference%20posters/WPA%202014/Kim%20Kelly%20Is%20Sadness%20Blue%20WPA%20Poster%203%20Kim%20Kelly%20CONTENT%20AND%20FORMATTING%20DONE.pdf); [NN/g](https://www.nngroup.com/articles/dashboards-preattentive/) | Search extract; Page / **Weak** | I found no good study of status colours for Indian farmers. Always pair colour with a word and a shape. |

## Sunlight, text, motion, camera and consent

| ID | Finding | Source | Seen / strength | What it means for us |
|---|---|---|---|---|
| E38 | Dark text on light is read better by young and old. White on black in the dark was worst for glance reading. Reason: a brighter screen narrows the pupil. | [Piepenbrock 2013](https://informahealthcare.com/doi/abs/10.1080/00140139.2013.790485); [Dobres 2017](https://pubmed.ncbi.nlm.nih.gov/28166901/) | Abstract / Strong indoors. No good direct-sun polarity trial found | Light theme by default. |
| E38b | Outdoors at 10,000+ lux, 18 people chose 19.3 sp standing and 21.1 sp walking. Light raised the chosen weight more than the size. Reading speed needs an x-height of about 0.2 degrees. Older handheld work: 8-12 pt preferred, no speed gain above 6 pt. | [SituFont 2024](https://arxiv.org/html/2410.09562v2); [Legge & Bigelow 2011](https://pmc.ncbi.nlm.nih.gov/articles/PMC3428264); [Darroch 2005](https://eprints.gla.ac.uk/3220) | Page; Abstract / Medium (Chinese text, students) | 16 px sits right at the 0.2 degree limit at arm's length, so body is 18 px [Derived]. Go heavier, not just bigger. |
| E38c | WCAG 4.5:1 is built for 20/40 vision and about 7:1 for 20/80, with only a small allowance for glare. | [WCAG 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) | Page / Strong indoors | 4.5:1 is not an outdoor standard. See the sunlight table below. |
| E38d | Telugu is a tall script needing extra line height. English labels up to 10 letters can grow 200-300% in European languages. No Telugu figure found. | [Material](https://m2.material.io/design/typography/language-support.html); [W3C](https://www.w3.org/International/articles/article-text-size/index.en) | Search extract; Page / Medium | No fixed-height text boxes. Buttons may wrap to two lines. Measure real Telugu strings later. |
| E39 | Motion helps people follow a change: 24 people tracked and estimated better with 1.25-2 s animated chart transitions than with a jump; zooming with animation helped rebuild a map from memory. But animation is not generally better for teaching. | [Heer & Robertson 2007](https://homes.cs.washington.edu/~jheer/files/2007-AnimatedTrans-InfoVis.pdf); [Bederson & Boltman 1998](https://drum.lib.umd.edu/handle/1903/984); [Tversky 2002](https://hci.stanford.edu/courses/cs448b/papers/Tversky_AnimationFacilitate_IJHCS02.pdf) | Full; Abstract; Abstract / Strong | Animate only when the same object changes place or value. |
| E39b | Limits: 0.1 s feels instant, 1 s keeps the train of thought, 10 s loses attention. Interface motion 100-400 ms; 500 ms drags. The best progress bar design felt 11% shorter. | [NN/g response](https://www.nngroup.com/articles/response-times-3-important-limits/); [NN/g duration](https://www.nngroup.com/articles/animation-duration/); [Harrison 2010](https://www.chrisharrison.net/index.php/Research/ProgressBars2) | Page; Second-hand / Medium | See the motion rules in section 2. |
| E39c | Changes far from the finger go unseen. 35% of US adults over 40 showed balance dysfunction on a test (not the same as disliking motion). Translucent controls lose legibility over busy content. | [NN/g change blindness](https://www.nngroup.com/articles/change-blindness-definition/); [Agrawal 2009](https://pubmed.ncbi.nlm.nih.gov/19468085); [NN/g Liquid Glass 2025](https://www.nngroup.com/articles/liquid-glass/) | Page; search extract; Page (expert review) / Medium | Feedback beside the tap. Respect reduced motion. Solid bars, no glass. |
| E40 | Brain response to a warning drops sharply by the second viewing. Generic "Are you sure?" gets clicked through. With AI agents (248 people), users trusted plausible but wrong plans; involvement while carrying out the action was what helped. | [Anderson, CHI 2015](https://scholarsarchive.byu.edu/facpub/9306); [NN/g confirm](https://www.nngroup.com/articles/confirmation-dialog/); [He et al., CHI 2025](https://arxiv.org/abs/2502.01390) | Abstract; Page; Abstract / Strong | Confirm rarely, with real values, at the moment of action. Give undo for the rest. |
| E40b | Dangerous options beside harmless ones cause slips. Separate them by space and looks. | [NN/g](https://www.nngroup.com/articles/proximity-consequential-options/) | Page / Medium (examples) | Delete never sits beside Save. |
| E41 | Live photo-quality feedback cut patients with a poor photo by 68% (98 people, no control group). Cassava app: one leaf gave 0-73% accuracy depending on disease and leaf, six leaves 74-88%. In a photo test, trained extension officers scored 49% and trained farmers 23%. | [TrueImage 2022](https://arxiv.org/abs/2209.09105); [Mrisho et al. 2020](https://www.frontiersin.org/articles/10.3389/fpls.2020.590889/full) | Abstract; Page / Strong fit, different crop | Check the photo on the spot. Ask for several leaves. Never diagnose from one. |
| E42 | Giving a reason raised permission approval by 12% (772 people). Asking in context surprises people less. | [Tan et al., CHI 2014](https://blues.cs.berkeley.edu/?p=105); [NN/g](https://www.nngroup.com/articles/permission-requests/) | Abstract; Page / Medium | Ask for camera at the camera, with one line of why. |
| E42b | 14,135 visitors: notices at bottom-left got 37.1% interaction, bottom bars 9.6%, top bars 2.9%. Highlighting "accept" lifted phone acceptance from 39.2% to 50.8%. | [Utz et al., CCS 2019](https://arxiv.org/abs/1909.02638) | Full / Strong (Germany, mostly phones) | Prompts that need an answer go at the bottom. For consent, both buttons look equal. |
| E43 | 70 people: reading a swipe-through tutorial did not improve success (91% against 94%) and made tasks feel harder (4.92 against 5.49 of 7). | [NN/g](https://www.nngroup.com/articles/mobile-tutorials/) | Page / Medium | No intro slides. Teach inside the first real task. |
| E44 | Voice agents (54 people, VR): waiting beyond 4 s clearly hurt. A spoken filler helped; a loading icon did not. | [Maslych et al., CUI 2025](https://cs.ucf.edu/icerc/isuelab/publications/pubs/maslychmCUI25.pdf) | Full / Medium | Say something within about 1.5 s and never leave 4 s of silence. |

### Sunlight table [Derived]

My calculation, not a published finding. Assumes a screen reflecting 4.5% of light and a brightness of 600 nits (mid-range phone) with even surroundings. Real phones vary, and shade from the hand helps.

| Text on background | WCAG ratio indoors | Open shade, 10,000 lux | Sun, 30,000 lux |
|---|---|---|---|
| Near-black #111 on white | 18.9 | 5.1 | 2.4 |
| Dark grey #333 on white | 12.6 | 4.6 | 2.3 |
| Grey #595959 on white | 7.0 | 3.7 | 2.1 |
| Grey #767676 on white (passes AA) | 4.5 | 3.0 | 1.9 |
| Near-black on cream #F5F1E8 | 16.8 | 4.6 | 2.2 |
| Light grey #B0B0B0 on #121212 | 8.6 | 2.7 | 1.6 |

What it says: grey-on-white that passes AA indoors falls to about 3:1 in shade. Dark-mode grey text is the worst case. In direct sun nothing reaches 4.5:1, so size, weight and position must carry the load.

---

# 2. Placement rulebook

Numbers are CSS px. On these phones 1 px is about 0.17 mm.

## Phone, 390 x 844

| Zone | Position | What goes there | Why |
|---|---|---|---|
| Top bar | 56 px, below the status area | Back on the left (56 x 56 tap area), page name. In task mode **Ask** (icon and word) sits on the right, because the Ask tab is hidden then | E32, E4 |
| Answer zone | y 103 to about 422 | One heading that states the finding, one big number, its range, its source | E1, E12 |
| Detail zone | about y 422 to 666 | Up to 3 supporting facts, then lists | E1, E32 |
| Action bar | 80 px, y 666-746, solid background | The one main button, only if the page has a main action | E2, E3 |
| Tab bar | 64 px, y 746-810, plus the 34 px safe area | Today, Farm, Market, Money, Ask | E8, E9 |

- **Task mode** (forms, wizards, camera, approval slip): hide the tab bar and keep only the action bar. This returns 64 px and stops accidental exits. Apple allows this for self-contained tasks [E9].
- **Fixed areas together must stay under 40% of the height** [Derived]. A normal page with both bars uses 33%; an approval slip with two stacked buttons uses 36%. When the keyboard is open, only the action bar stays, just above it.
- Android phones with the three-button system bar need about 48 px at the bottom. Use the device's safe area values, not a fixed 34.

### Buttons

| Item | Rule |
|---|---|
| Main button | 358 x 56 (full width less 16 px margins). 64 high for Approve and Pay. Text 18 px semibold, verb plus object: "Save entry". One per page. |
| Secondary | Same width, 56 high, outline style. It scrolls at the end of the content. Only approval slips and dialogs keep two buttons fixed, main on top. At most 2 per page. |
| Order | Phone: main on top, secondary below. Desktop: main on the left, secondary to its right. Same everywhere [E17, E18]. |
| Destructive | Never in the action bar, never the filled style. At the end of the page, 24 px or more from anything else, with undo for 10 seconds [Derived; E40b]. |
| Minimum tap area | 48 x 48 with 8 px gaps. 56 is standard. 72 within 24 px of a corner [E4]. |
| Rows in a list | 64-72 high. The whole row is the tap target. |
| Gestures | Swipe, pinch and long-press are shortcuts only. A visible button does the same job [E7]. |

### Where the other controls go

| Item | Position | Why |
|---|---|---|
| Back | Top-left on every inner page. System Back does the same and keeps entered data. | GOV.UK in E22 |
| Search | Top of the list it searches, full width, 56 high. Only for lists over about 10 items. Mic inside the field on the right. | E32 |
| Filters | One row directly under the search: up to 3 word chips, then "Filter". Opens one bottom sheet with "Show 12 results" at its bottom. Active filters stay visible. | [NN/g filters](https://www.nngroup.com/articles/mobile-faceted-search/) (word label, visible count; it suggests a side tray, the bottom sheet is my choice for reach), E16 |
| In-page tabs | Directly above the content, one row, 2-4 words. Not for things people must compare. | [NN/g tabs](https://www.nngroup.com/articles/tabs-used-right/) |
| Status | A word plus a shape, on the same line as the item name. Colour is extra. | E37 |
| Source and time | Directly under the number, 4-8 px away: "Agmarknet, today 9:10". Tap for detail. | E34, E39c |
| Demo or old data | In the same line as the source, in words. Never a corner badge alone. | E27 |
| Errors | Directly under the field, plus one line above the button if the field is out of view. | E21, E39c |
| Success message | Where the finger was: the button changes to "Saved", with "Undo" beside it. | E39c, E40 |
| Prompts needing an answer | Bottom sheet, not a top banner. | E42b |

### Amount per view

- One answer, 3 or fewer supporting facts, one main button, 2 or fewer secondary buttons.
- Lists show 5-7 rows, then "Show all 23". Leave the last row cut off so people see there is more [E30].
- Compare 3 or fewer plans, 5 or fewer quotes at first view.
- Depth: every page within 2 taps of a tab.
- Length: about 2 screens. Longer material goes behind a labelled row.

### Text, contrast and spacing

| Use | Phone size / line | Weight | Telugu line height |
|---|---|---|---|
| The big answer | 36-40 / 44 | 700 | 1.4 |
| Page name | 22 / 28 | 600 | 1.5 |
| Section heading | 20 / 28 | 600 | 1.5 |
| Body, list rows, inputs | 18 / 28 | 450-500 | 1.6-1.7 |
| Source, date, helper text | 16 / 24 | 500 | 1.6 |
| Tab labels, chart ticks | 14 / 18, the floor | 600 | 1.5 |

- Contrast: **7:1 or more for every word**, including grey helper text. Aim for 12:1 on the big number. 4.5:1 for icons, chart marks and field borders, above WCAG's 3:1 [Derived; E38c].
- Light theme by default, solid backgrounds, no text over photos or glass [E38, E39c].
- Spacing: 16 px page margins, 8 px inside a group, 24 px between groups, 32 px between sections.
- Let text scale to 200% without cutting anything.
- Indian number grouping (₹1,25,000) with tabular digits. Right-align money in lists.

### Motion

| Case | Duration |
|---|---|
| Button press, toggle | 100 ms or less |
| Sheet opens / closes | 250-300 / 200 ms |
| A bar or line moves to a new value | 400-600 ms, once, and only if the same thing changed [Derived] |
| Loading under 1 s | Nothing |
| 1-10 s | Name the step: "Checking prices at Guntur" |
| Over 10 s | Progress with a Cancel button |

No looping, parallax or scroll-driven effects on working pages. With reduced motion on, use a plain change.

## Desktop, 1440 x 900

- **Left rail 240 px**, icons with words, all pages visible in groups. Rows 44-48 high. No collapsed icon-only rail by default [E8, E10, E11].
- **Main column 760 px**, starting at x = 272. **Support column 320 px** on the right, holding only sources, history and help, because right columns get ignored [E11].
- Main button: 48 high, 200-320 wide, on the main column's left edge, right under the content it acts on [E17]. No floating button in the corner.
- If the form is longer than the screen, a 72 px bar sticks to the bottom of the main column, button still on the left.
- Body text 17/26, big answer 44/48, lines of 75 characters or fewer.
- Tap or click targets 32 px or more with 8 px gaps. 24 px is the legal floor.
- Breadcrumb only from the third level down. Browser Back must always work.
- Lists and their detail can sit side by side: list 360, detail 720.
- The answer and main button must both be visible at 900 px high without scrolling.

## Suggested homes for the pages

Five tabs: **Today, Farm, Market, Money, Ask**. This grouping is my proposal; test it with 8-10 farmers before building.

| Tab | Holds |
|---|---|
| Today | Summary, Actions waiting, Schemes, Settings, and a plain list of all pages at the bottom |
| Farm | Fields, field detail, weather, jobs, Maps, Eye, Compare plans |
| Market | Prices, one market, sale options, supply |
| Money | Money home, entry, ledger, savings, Inputs |
| Ask | Chat, voice call, Knowledge |

---

# 3. Placement plan for each page

You wrote 13 pages; the list has 14, so all 14 are here.

## 1. Today

- **First:** the one thing to do today, as a sentence with a reason: "Spray before 11. Rain is likely this evening, 7 times out of 10." Source and time directly below. [E1, E24]
- **Second:** items waiting for approval, as a count with the most urgent one shown. [E40]
- **Third:** three plain rows: weather, best market price, money in hand. Each is one number with its label. [E32]
- **Main button:** action bar, named after the task ("Mark spray done"). If nothing is due, no button at all.
- **One tap away:** hourly weather, other jobs, price history, all pages list.
- **Avoid:** a grid of equal cards, greeting banners, charts.

## 2. My farm

- **First:** the list of fields. Each row: name, crop and day number, one status in words, next job. Worst status on top, with the rule written: "Needs attention first." [E12, E32]
- **Second:** weather for the next 5 days as a straight row, chance and amount together. [E24, E28]
- **Third:** jobs this week, then planting suggestions.
- **Field detail:** status sentence, then what to do, then season line, then history. Photo of a leaf goes straight to Eye.
- **Main button:** list page "Add a field" at the end of the list, not fixed, because it is rare. Field detail: action bar with the next job.
- **One tap away:** soil values, past seasons, satellite picture, edit and delete.
- **Planting suggestions:** 3 at most, each with likely money range, water need and one risk. "See all" for the rest. [E29]

## 3. Maps

- **First:** the map itself, full height above a sheet about 40% tall. This page does not scroll, so there is no trap. [E15]
- **Second:** the sheet lists the same fields by name, so nobody has to read the map to choose. Tapping a row moves the map. [E15, E16]
- **Third:** one layer legend in words, on the map at the top-left, on a solid background.
- **Controls:** zoom in, zoom out, my location, layers. Right edge, between y 300 and 500, 56 px each, 8 px apart. Buttons are needed because pinching fails on wet glass. [E7]
- **Main button:** in the sheet: "Open this field".
- **One tap away:** layers, dates, drawing a boundary (its own task with Undo point, Clear and Save as buttons).
- **Everywhere else in the app:** a still map picture with "Open map".
- **Motion:** animate the move between two fields, 300-400 ms, because it helps people keep their place. [E39]

## 4. Markets

- **First:** "Best for you today": market name, price per quintal, and **what you keep after transport**. Range and time below. [E1, E26]
- **Second:** one sorted list of markets by money kept, 5 rows, same unit on every row, sort rule written on top. [E29c]
- **Third:** price for the last 30 days as one line with a normal-range band, described first in words: "Higher than usual for December." [E23, E28]
- **One market:** price, range, trend, distance, open days, then buyers.
- **Sale options:** "Sell now", "Wait 2 weeks", "Store" as stacked rows with low, likely and high money on one shared scale. [E28, E29b]
- **Main button:** list page none (rows are the action). One market: "Plan a sale here" in the action bar.
- **One tap away:** other crops, supply table, all history, map of markets.
- **Search and crop choice:** at the top. Remember the last crop.

## 5. Money

- **Home, first:** money in hand now. **Second:** in and out this month as two bars on one scale. **Third:** next payment due. [E28]
- **Main button:** "Add entry" in the action bar, because it is the most repeated task.
- **Add entry form**, one page, one column, no steps [E19, E22]:
  1. Spent or Received, two big buttons.
  2. Amount, number keypad, 32 px digits, with the words below: "One lakh twenty-five thousand rupees". [E22b]
  3. What for, 6 picture-and-word buttons plus Other.
  4. Date, already set to today.
  5. "More" holds field, note and bill photo.
  6. "Save entry" fixed above the keypad.
- If an amount is 10 times the usual, ask once with the figure in words.
- **Ledger:** newest first, grouped by month with month totals. Words on the left, money on the right. Out is marked with a minus sign and the word, not only colour. [E37]
- **Cash flow:** one bar per month with a zero line. First month below zero is named in the heading.
- **Savings:** each saving with the rupee amount and how it was worked out.
- **One tap away:** edit, delete with undo, export, category setup.

## 6. Inputs

- **Stock, first:** what will run out, in days: "Urea: enough for 6 days." Then the rest of the stock. Use up and down steppers for bags. [E22b]
- **Check a purchase, a wizard** because it is rare and branches [E22]: product, amount, price, place, result. One question per screen. Back top-left. Bottom button says what comes next: "Check price".
- **Result screen:** the verdict in one sentence, then three reasons, then the source of each. "Record this purchase" is the main button, "Do not buy" is equal in size. [E18]
- **Receipt confirm:** photo on top, read values below it, one row each, doubtful values marked "Please check" in words. Main button "These are right". [E22b, E40]
- **Quotes:** one list, sorted by full cost per same unit including delivery. The per-unit price is the biggest figure. Five at first. Say if a seller pays to appear. [E29c, E34]
- **Group buying:** price now, price if the group fills, how many have joined, last date. The commitment terms sit above the join button, not under it.
- **One tap away:** batch numbers, seller details, old purchases.

## 7. Eye (camera)

- **Before the camera:** one drawing of a good photo and one line. The camera permission is asked here, with its reason. [E36, E42]
- **Camera, first:** full-screen view with one leaf outline in the centre. **Second:** one live instruction at the top on a solid strip: "Move closer", "Too dark". [E41]
- **Main button:** 72 px round shutter, bottom centre, usable by either hand. Gallery and torch 56 px at each side, 24 px away.
- **Ask for several leaves:** "2 of 4 photos". Accept fewer, but say the answer is less sure. [E41]
- **Result, first:** the likely problem and how sure: "Probably leaf spot. Right about 7 times in 10." Only show a figure we have measured. **Second:** what to do today. **Third:** two other possibilities with photos to compare.
- **Main button on the result:** the safest next step. When unsure, it is "Ask an officer", not a product.
- **Product and dose:** after the diagnosis, never above it, with the label source and waiting days before harvest.
- **One tap away:** earlier photos, how it was checked, wrong answer report.

## 8. Ask (chat and voice call)

- **First:** the last answer, in short text with a large Play and Repeat. [E34]
- **Second:** 3 suggested questions based on today's farm state.
- **Third:** names, doses and prices pulled out as a slip that can be saved. [E34]
- **Main control:** 72 px microphone, bottom centre, with the word "Speak". The text field sits beside it, not hidden.
- **Choices:** when Ask needs a choice, show 2-4 buttons as well as listening. [E33]
- **Voice call:** state in large words (Listening, Thinking, Speaking), live text in the top half, End call at the bottom in red with a word, Mute at least 24 px away. Spoken filler by 1.5 s. [E44]
- **Doing something:** Ask only prepares a slip. The person taps to approve it on screen. Saying "yes" is not enough for money, stock or messages. [E33, E40]
- **One tap away:** old conversations, sources, language.

## 9. Compare plans

- **First:** one sentence on the real trade-off: "Chilli can earn the most, and can also lose the most."
- **Second:** compare by question, not by plan. Each question is a block: Money left, Money needed first, Water, Work days, Worst year. In each block, three rows, one per plan, with a bar on one shared scale and the text "₹18,000 to ₹52,000, most likely ₹34,000". [E23, E28, E29b]
- **Third:** what would change the answer.
- **Order of plans:** the same in every block, by cost from low to high, and say so. No "Popular" badge, no enlarged middle card. [E29]
- The word sizes for the range and the likely figure should be close, so the single number does not hide the range. [E25]
- **Main button:** "Choose a plan" at the bottom, opening three equal buttons. No plan preselected.
- **Desktop:** a real table, plans across, questions down, header row fixed.
- **One tap away:** assumptions, dot picture of 20 possible seasons, full costs.

## 10. Schemes

- **First:** result groups in words: "You can likely apply (2)", "One thing missing (3)", "Not for you (6)". The last is closed. [E12]
- **Second:** each row: scheme name, money or benefit, last date.
- **Third, on the scheme page:** the rules as a checklist. Each rule shows Met, Not met or Not known, with your value beside it. Missing papers come first.
- **Checking eligibility:** one question per screen, only for unknown facts. [E22]
- **Main button:** "Get papers ready" or "Open official site", in the action bar. Never "Apply" unless we really submit it.
- **Always visible:** official source and the date the rule was checked, under the scheme name. [E34]
- **One tap away:** full rule text, past years, office address and phone.

## 11. Knowledge

- **First:** the advice in one sentence.
- **Second:** strength of evidence **directly under it**, in words with a 3-step shape: "Strong: 14 field trials", "Weak: 1 small trial". Low strength changes behaviour, so it cannot sit at the end. [E27]
- **Third:** where it holds: soil, season, district. Then how to do it, in steps with drawings. [E36]
- **Main button:** "Try on one field" or none.
- **One tap away:** the studies, who paid for them, arguments against.
- **Search:** at the top with a microphone. Group by crop, not by science topic.
- Do not expect "Strong" to persuade by itself. Local proof does more: a pilot in 16 villages where local farmers appeared in videos reported seven times more adoption ([Digital Green](https://www.microsoft.com/en-us/research/?p=156320), early and non-final; a later trial found mixed results).

## 12. Actions (approval inbox and slip)

- **Inbox, first:** waiting items, soonest deadline on top. Each row: what, how much, by when. No approve button in the list, so nothing is approved by a slip. [E40, E40b]
- **Slip, first:** the action as a sentence with real values: "Send a message to Ravi Traders to book 12 quintals at ₹6,200." **Second:** money and stock before and after. **Third:** why it is suggested and who prepared it.
- **Main button:** "Approve and send", 64 high, bottom. "Do not send" has the same size in outline, 16 px below. "Change" sits next to the values, not beside Approve. [E18]
- Say whether it can be undone, just above the button.
- **After:** the slip stays, marked "Sent 10:42", with Undo if possible. [E39c]
- **One tap away:** done and refused items.
- Do not send small harmless actions here. If everything needs approval, people stop reading. [E40]

## 13. Settings and permissions

- **First:** language and text size, because they decide if the rest is usable.
- **Second:** permissions in plain words: "Camera: allowed. Used only for leaf photos." Each with its switch on the right of the row.
- **Third:** notifications, data use, people who can see this farm.
- **Main button:** none. Changes save at once, with "Saved" beside the switch. [E39c]
- **Asking permission:** at the moment of use, in a bottom sheet, one reason, and "Allow" and "Not now" equal in style. If refused, the feature still works some other way (type the village, pick a photo). [E42, E42b]
- **Last, set apart by 32 px:** sign out, then delete account, which asks for the farm name to be typed.

## 14. Sign in and first farm setup

- **First:** language, as two large buttons in their own script.
- **Second:** phone number with number keypad, then the code, read automatically. No password. Shared phones are common, so show whose account it is. ([NN/g India](https://www.nngroup.com/articles/mobile-behavior-india/), 10 people)
- **Third:** one question per screen: village, crop, field size with the local unit, sowing date. Four questions, then a real answer. [E22]
- **Main button:** bottom, same place on every step, named after the next step. Back top-left keeps the data.
- **Field boundary:** optional and later. "Use my location" and "Type village" are equal choices.
- **No swipe tutorial.** [E43]
- **Helper:** "Someone is helping me" keeps progress and resumes tomorrow. [E35]
- **First result must be right:** early mistakes damage trust most, so start with something certain, such as today's market price. [E24]

---

# 4. What popular design does that the evidence says is wrong for these users

1. **Hamburger or "More" menus.** Use falls from 86% to 57% on phones. [E8]
2. **Icon-only bars and floating "+" buttons.** Worst for learning, and a corner is the least accurate place to tap. [E4, E10]
3. **The red/green thumb-zone picture.** Its author withdrew it. [E3]
4. **Grey helper text.** Passes AA indoors and falls to about 3:1 in shade. [Sunlight table]
5. **Dark mode as the default look.** Reads worse, and its grey text is the weakest of all outside. [E38]
6. **Glass and translucent bars.** Legibility loss with no benefit. [E39c]
7. **Three pricing-style cards with the middle one raised.** It steers people to the middle and to the centre. [E29]
8. **Gauges, rings and donuts.** Harder to read than a straight bar. [E28]
9. **Showing a range only as a drawing.** About a third misread it. [E23]
10. **One confident number.** Farmers trusted chance-plus-amount more and stop listening after a false alarm. [E24]
11. **Swipe-to-delete, pinch-only maps, long-press menus.** Fail on wet glass and are invisible. [E7]
12. **Intro slides.** No gain and tasks feel harder. [E43]
13. **Asking for camera, location and notifications at first launch.** [E42]
14. **"Are you sure? Yes / No".** Ignored by the second time. [E40]
15. **Voice-only operation.** Buttons beat speech for choices. [E33]
16. **Top banners and disappearing messages for important things.** Cookie notices at the top got 2.9% interaction, and far-away changes are missed. [E39c, E42b]
17. **Animated charts and scroll effects on working pages.** Enjoyable, but slower and more error-prone. [E28]
18. **A dashboard of equal cards.** Nothing tells the eye where to start. [E12, E32]

---

# 5. Conflicts, gaps and what to test

**Where the evidence disagrees**

| Question | One side | Other side | My choice |
|---|---|---|---|
| Ranges: words or picture? | Text removed misreading [E23] | Dot plots gave better decisions after practice [E25] | Words first, picture one tap away |
| Steps or one page? | Wizards suit novices [E22] | Scrolling was faster with no branches [E22] | Branching or rare: steps. Frequent: one page |
| Bigger text? | Outdoors people choose 19-21 [E38b] | Bigger did not help walkers [E6] | 18, heavier weight, user can enlarge |
| Avoid scrolling? | 48 of 90 did not understand it, about 2009 [E30] | Smartphone users scroll daily now | Allow it, but show a cut-off row |
| Animation? | Helps tracking a change [E39] | Hurts analysis and teaching [E28, E39] | Only for the same object changing |
| Desktop buttons left, phone full width? | Left-aligned was faster on desktop [E17] | No phone version of that study | Full width on phone, serves both hands |

**Weak or missing evidence**

- **Fixed bottom button:** I found only results from companies selling the feature. My rule is inferred from reach [E2] and attention [E1], not from a direct trial.
- **Sunlight:** no good trial of dark against light themes in direct sun on phones. The sunlight table is my own arithmetic.
- **Status colours** for Indian farmers: nothing solid found.
- **Telugu:** no measured expansion or line-height study found. The Telugu line heights are my estimates.
- **Dusty or wet hands:** one study on water, none on dust.
- **Low-literacy studies** mostly predate cheap smartphones (2007-2013).

**Not checked fully**

- PubMed Central and ACM blocked some pages, so Piepenbrock, Dobres, Legge and Anderson rest on abstracts or search extracts.
- For Henze I saw the abstract only, so I do not quote error rates by size.
- Harrison's 11% and Savelli & Joslyn's 36% come through other sources.
- One-column forms: a 702-person test found them 15 s faster, but a company test found two columns converted 22% better. I saw both second-hand ([Baymard](https://baymard.com/blog/avoid-multi-column-forms), [HubSpot](https://blog.hubspot.com/marketing/one-vs-two-column-form-conversion-test)).

**Five quick field tests worth doing**

1. Outdoors at noon, on a real mid-range phone: can 8 farmers read the big answer and the source line?
2. Wet thumb, one hand: hit the main button 20 times each at 48, 56 and 64 px.
3. Tab names: "Where would you look for the urea price?" for 10 tasks.
4. Range wording: say it back in your own words. Pass mark 8 of 10.
5. Compare plans: shuffle plan order between people. If the choice follows position, the layout is steering them.
