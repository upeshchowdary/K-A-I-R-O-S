# KAIROS — Frontend Master Prompt V2.1 (Supplementary Patch)

> Owner-supplied in chat on 2026-12-06. The text is preserved here so later sessions can recover it. It supplements `KAIROS_Claude_Code_Frontend_Master_Prompt_FINAL_v2.md`, which stays fully in force. Section numbers follow the original. Wording is condensed only where noted; every requirement is kept.

## 1. Authority and purpose
- Preserve everything in the original: all features and pages, the horizontal top navigation, the dedicated Maps Explorer, branding, multilingual support, the cinematic storytelling and the frontend-only restrictions.
- The listed skills (Taste, Impeccable, UI/UX Pro Max, Anthropic Frontend Design) are starting points, not an exhaustive list.
- Proactively discover, evaluate and use other high-quality skills, plugins, MCP servers, repos, creative-coding techniques, design systems and tools where they meaningfully help.
- Aim for the craftsmanship of a premium, professionally designed product. That is not permission for unnecessary dependencies, excessive animation or complicated interfaces.

## 2. Mandatory skill and resource discovery
- Before implementation, inspect plugins and marketplaces, installed skills, MCP servers, local dev tools, browser automation, CPU/GPU/VRAM/RAM/storage, local image-generation and 3D capability, relevant GitHub repos, and official docs and releases.
- For each selected resource, verify:
  - capabilities
  - install steps
  - maintenance status
  - license
  - security
  - compatibility
- Prefer official upstream sources.
- Do not invent skill names, commands or APIs. Review third-party executable code before running it.
- Create `docs/frontend/SKILL_RESOURCE_REGISTRY.md` with, for each resource: name and URL, version or commit, purpose and benefit, phase, activation conditions, install and verify status, license and security review, and status (adopted, optional, reference-only or rejected).
- Activate skills per task; do not load them all at once.

## 3. Additional design and animation skills
- **3.1 GSAP official skills** (https://github.com/greensock/gsap-skills): gsap-core, timeline, scrolltrigger, plugins, utils, react, performance and others.
  - Use them for the cinematic overview, scroll sync, camera, environmental transitions, text reveals, SVG and motion optimization.
  - Build ONE coherent master storytelling timeline.
  - Keep it in sync through fast or reverse scroll, resize, route changes and orientation changes.
  - Use proper React lifecycle cleanup and responsive configs, with no competing timelines on the same properties.
- **3.2 Emil Kowalski** (https://github.com/emilkowalski/skills): emil-design-eng, animate, review-animations, improve-animations, find-animation-opportunities.
  - Apply them to:
    - button press and release
    - nav transitions
    - dropdowns, dialogs and confirmations
    - tooltips and popovers
    - forms and loading states
    - notifications
    - charts and map controls
    - gestures
    - easing and springs
    - perceived responsiveness
  - Run the review skills AFTER implementation.
  - Remove animation that adds delay or distraction.
- **3.3 Motion** (https://github.com/motiondivision/motion): use Motion for React for:
  - layout transitions
  - enter and exit animations
  - shared elements
  - springs
  - expandable panels
  - drag
  - component motion
  - reduced motion

  GSAP owns cinematic storytelling and Motion owns component-level interaction. Never animate the same element or property with both without a justified coordination mechanism.
- **3.4 Vercel agent skills** (https://github.com/vercel-labs/agent-skills): React Best Practices and Web Design Guidelines.
  - Apply them to:
    - architecture
    - render efficiency
    - dependencies
    - dynamic imports and code splitting
    - loading
    - bundle analysis
    - waterfalls
    - a11y and responsiveness
    - performance
    - browser compatibility
  - Hold a dedicated optimization review after the main implementation.
- **3.5 Optional** (https://github.com/dannyjpwilliams/design-engineer-skill, https://github.com/dawitlabs/ui-skills): use them where they help with:
  - optical alignment
  - colour harmony and typography
  - hierarchy
  - shadows and borders
  - spacing and proportions
  - tokens and a11y
  - interaction quality
  - removing generic AI patterns

  Resolve conflicts using the KAIROS design system, farmer usability and measured evidence.

## 4. Creative coding and cinematic references
- **4.1 Codrops** (https://github.com/Codrops, https://tympanus.net/codrops/): study
  - scroll storytelling
  - cinematic transitions
  - WebGL image transitions and shaders
  - organic type animation
  - camera movement
  - displacement
  - layered parallax
  - 3D environments
  - atmosphere

  Make original KAIROS compositions; never copy whole sites or third-party art.
- **4.2 Three.js** (https://github.com/mrdoob/three.js, https://threejs.org/examples/): prototype
  - PBR and outdoor lighting
  - reflections
  - terrain
  - fog
  - procedural vegetation
  - GPU instancing
  - water and dynamic skies
  - particles and shadows
  - camera paths
  - shader animation
  - texture compression
  - adaptive rendering

  Use current documented APIs for the chosen three/R3F versions.
- **4.3 Grass and water** (https://github.com/boona13/threejs-grass-water-shaders, https://github.com/craftedbygc/stylized-webgl-components):
  - Study instancing, wind deformation, grass shaders, interactive plants, water and procedural effects.
  - Adapt them to an Andhra Pradesh paddy scene. RICE must look like rice, not lawn grass.
  - Wind must be coherent, with varied blade movement, direction and amplitude.
  - Water reflections should respond to light and environment.
  - Review licenses before reusing code.
- **4.4 Post-processing** (https://github.com/pmndrs/react-postprocessing): consider selective DOF, AO, subtle bloom, tone mapping, softness, vignette, AA and grading. Effects must not hide weak assets. Avoid excessive bloom, blur, chromatic aberration, grain or distortion.
- **4.5 Poly Haven** (https://polyhaven.com/): use licensed HDRIs, PBR materials and terrain textures, combined with original Blender and local assets. Keep an asset provenance register covering source, author, license, modifications and usage. Copyrighted reference imagery must never become a production asset.

## 5. Cinematic overview: additional production requirements
- The overview must feel like ONE continuous premium film controlled by scroll, not nine unrelated sections with fade-ins. Keep the original nine-chapter structure.
- **5.1 Prototype these effects individually** (a minimum set; explore beyond it, e.g. procedural or noise motion, depth parallax, shader transitions, GPU techniques, chosen by story value, realism and measured performance):
  1. rice movement and wind
  2. floating and falling botanicals
  3. irrigation ripples and reflections
  4. sunrise and sunset lighting
  5. clouds and cloud shadows
  6. haze and ground mist
  7. camera from ground-level crops to aerial view
  8. satellite-inspired boundary reveals
  9. floating leaves and grains (antigravity)
  10. organic scene transitions
  11. sunlight shafts and particles
  12. continuous terrain transitions
- **5.2 Continuity:** keep these consistent across chapters:
  - geography
  - horizon and scale
  - species
  - light direction
  - sun progression
  - camera orientation
  - wind direction
  - materials
  - grade
  - atmosphere

  Use motivated transitions, for example:
  - leaf → wide landscape
  - camera rises to an aerial view
  - physical boundaries → digital map layers
  - channels → decision guides
  - grains → procurement
  - ripples → financial charts
  - golden harvest → next season
- **5.3 Original assets:** use local CPU/GPU for:
  - Blender renders
  - procedural terrain
  - textures and stills
  - local AI art
  - depth maps
  - plates
  - vegetation
  - image processing and video
  - optimization

  Consider ComfyUI. Inspect hardware first, use safe budgets, and do not interfere with other apps. Make native masters of 3840×2160 or larger where feasible. NEVER present upscaled assets as native 4K. Build responsive variants and record generation settings, models, licenses and render configs.
- **5.4 Rendering architecture:** evaluate:
  - Three, R3F and Drei
  - GSAP with ScrollTrigger
  - Lenis
  - GLSL and instancing
  - PBR
  - adaptive DPR and LOD
  - frustum culling
  - compressed textures
  - WebGL

  WebGPU/TSL is OPTIONAL. Keep a WebGL or non-3D fallback.
  - Prefer one reusable scene over several heavy canvases.
  - Suspend rendering when the page is offscreen, backgrounded or doesn't need it.
  - Provide LOW, MEDIUM and HIGH profiles that differ in density, shadows, effects, resolution and textures.
  - Respect reduced motion with an equally understandable static story.

## 6. Premium component resources
- Evaluate shadcn/ui, Radix, React Aria, Motion Primitives, Aceternity UI, Magic UI and Storybook selectively.
- Use ONE coherent accessible foundation, customized to the KAIROS brand, so no generic shadcn look.
- Use Storybook if it helps.
- Every reusable component covers its normal, hover, active, focus, disabled, loading, error and success states.

## 7. Maps Explorer
- MapLibre is the primary choice.
- Use deck.gl only if needed for large data, heatmaps, acreage, arrival density, multiple overlays, GPU spatial work or advanced field layers. Never use it for architectural complexity.
- Controls, layers, legends, dates and inspection must be understandable to farmers.
- Provide an accessible list fallback.
- Local demo data only: no backend, satellite or commercial map APIs.

## 8. Asset optimization
- Use glTF Transform (https://github.com/donmccurdy/glTF-Transform) to simplify, dedupe, compress, resize textures and prune.
- Evaluate KTX Software and KTX2/Basis (https://github.com/KhronosGroup/KTX-Software) and verify compatibility.
- Inspect quality before and after compression; never accept visible degradation just to hit a file-size target.
- Measure load, decode, GPU memory, render performance and visual quality.

## 9. Browser inspection and QA
- Use Chrome DevTools MCP (https://github.com/ChromeDevTools/chrome-devtools-mcp) for:
  - rendered inspection
  - performance traces
  - network
  - JS debugging
  - long tasks
  - layout shift
  - animation frames
  - memory
  - unnecessary loads
- Use Playwright MCP and Playwright for:
  - navigation
  - screenshots
  - responsive checks
  - workflows
  - discoverability
  - forms
  - keyboard
  - scrolling
  - routes
  - visual regression
  - all templates
- Run axe-core on all page types and states.
- Run Lighthouse with real measurements and report the environment. Never invent scores or fps.
- Automation supplements manual review.
- Use only reviewed MCP servers, and never expose secrets, private data or browser sessions.

## 10. Skill activation order
- **A. Research and IA:** UI/UX Pro Max, Web Design Guidelines and usability research; validate the 11 features and Maps.
- **B. Art direction:** Frontend Design and Taste; produce original concepts, moodboards, type, colour and editorial direction, preserve the logo, and review static comps before animation.
- **C. Cinematic research and assets:** Codrops, three examples, shader repos, Blender, Poly Haven and local AI; prototype effects, then build the landscape, lighting and camera system.
- **D. Cinematic motion:** GSAP skills; continuous scroll story with GSAP, ScrollTrigger, Three, R3F and Lenis; verify timelines, cleanup, reduced motion and adaptive rendering.
- **E. App interface:** a11y component foundation and Vercel React BP; all screens, nav, Maps, forms, charts and demo workflows; a calm workspace.
- **F. Interaction craft:** Emil and Motion skills.
- **G. Independent critique:** Impeccable, Taste and design-eng review of the RENDERED site; document and fix.
- **H. Performance:** Vercel BP, GSAP performance, glTF Transform, KTX2 and DevTools; profile the real build.
- **I. Final verification:** Playwright, DevTools, Lighthouse, axe and design review; repeat fixes until acceptance or documented limitation.

## 11. Rubric (target ≥95/100; internal and aspirational)

| Category | Weight |
|---|---:|
| Original art direction and brand identity | 15 |
| Cinematic storytelling and scene continuity | 15 |
| Environmental realism and visual assets | 10 |
| Animation and interaction craftsmanship | 10 |
| Typography, spacing and composition | 10 |
| Navigation and feature discoverability | 10 |
| Functional completeness of frontend workflows | 10 |
| Responsive design and accessibility | 10 |
| Rendering and frontend performance | 10 |

- Support the score with screenshots, measurements and reasoning.
- A high design score cannot override failed a11y, broken function, wrong data or unacceptable performance.
- Do at least THREE refinement passes.
- Do not score generously; use an independent review agent where possible.

## 12. Anti-generic requirements
- It must not look like:
  - a generic AI SaaS dashboard
  - an agri landing template
  - identical cards
  - excessive glassmorphism
  - unrelated animated demos
  - a 3D showcase without product content
  - a pretty landing page attached to unfinished app screens
- Plain → fix composition, type, spacing, hierarchy, imagery and material before adding effects.
- Messy → simplify grouping, remove redundant controls, align.
- Confusing nav → fix the IA and labels, not more nav.
- Excessive motion → remove it.

## 13. Required docs (in addition to the original list)
- SKILL_RESOURCE_REGISTRY
- DESIGN_DECISIONS
- CINEMATIC_STORYBOARD
- EFFECT_PROTOTYPES
- ASSET_PROVENANCE
- MOTION_SYSTEM
- ACCESSIBILITY_REPORT
- PERFORMANCE_REPORT
- VISUAL_REVIEW
- FINAL_VERIFICATION

Store screenshots, reports and test output in artifact directories. Record which resources were used and which were rejected, with reasons. Never claim that an unavailable tool or test ran.

## 14. Non-negotiable restrictions
- Frontend only.
- No backend changes or connections.
- No production APIs.
- No paid services.
- No secrets.
- No real transactions.
- Keep every original feature.
- No permanent sidebar.
- Keep the Maps Explorer.
- Do not trade usability for effects.
- Do not stop after the overview.

Use deterministic, labeled demo data throughout.

## Final instruction
Treat these resources as an expanded toolkit, not a mandatory install list. Implement, inspect, critique, refine, measure and verify the complete frontend before declaring completion.
