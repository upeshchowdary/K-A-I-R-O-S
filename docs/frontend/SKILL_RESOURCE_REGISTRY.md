# Skill & Resource Registry

Last updated 2026-12-06 (FE-00).

## How we reviewed each resource

Each third-party repo was shallow-cloned into a session quarantine directory. We then inspected its license, every `SKILL.md`, its frontmatter hooks, and any executable files (`.py/.js/.mjs/.cjs/.sh/.ps1/.cmd`). We also grepped for network or exec patterns: `curl`, `wget`, `npx`, `pip install`, `eval(`, `child_process`, `subprocess`, `requests.` and `urllib`.

None of their install scripts were run. Instruction-only copies are installed project-locally in `.claude/skills/`, which is excluded from git through `.git/info/exclude`, so third-party text is never committed.

Status key: **ADOPTED** · **OPTIONAL** · **REFERENCE** · **REJECTED**

## Agent skills

| Resource | Commit / version | Purpose | Phase | Activation | Install / verify | License / security notes | Status |
|---|---|---|---|---|---|---|---|
| Anthropic `frontend-design` plugin (anthropics/claude-plugins-official) | 1.1.1 @ 6690391 (already installed, user scope) | Primary art direction and implementation | B, E | Art-direction candidates and new surfaces | Already installed | Official | ADOPTED |
| `make-interfaces-feel-better` (user skill, pre-installed) | local | Polish details | F | Micro-interaction polish | Pre-installed | — | OPTIONAL |
| UI/UX Pro Max (nextlevelbuilder/ui-ux-pro-max-skill) | 10c9400 (2026-12-06) | Catalogue search: palettes, type, UX and chart guidelines | A | FE-01 research queries | Copied `.claude/skills/ui-ux-pro-max` (tests dir removed) | MIT. `scripts/*.py` import only the stdlib (`argparse, csv, json, re, pathlib…`). No network or subprocess. Run with `python -I` | ADOPTED |
| Taste `design-taste-frontend` (Leonxlnx/taste-skill) | 952435f (2026-11-27), skill v2.5.1 | Anti-template critique and composition | B, G | Art direction and critique passes | SKILL.md + `references/` only | MIT. **Its frontmatter declares a `Stop` hook that auto-runs `node gate.mjs`. Hook removed** (the master prompt forbids auto-enabling hooks). The 39 MB of `assets/`/`scripts/` (fetching and screenshot scripts) were not installed, so its gate checks are done by hand | ADOPTED (modified) |
| Impeccable (pbakaus/impeccable) | 2c8eadf (2026-12-05), v4.13.1 | Independent critique and audit | G, I | After static comps, after features, after motion | SKILL.md + `reference/` only | Apache-2.0. **Its launcher `scripts/impeccable` downloads a self-contained binary on first run, which is unreviewed executable code. Rejected.** Uses the skill's own documented "Launcher unavailable" fallback (read DESIGN.md directly) | ADOPTED (no launcher) |
| Vercel `web-design-guidelines` | agent-skills @ 5a37a63 | UI guidelines review | A, G | Review passes | Copied | MIT (per repo). Rules are bundled (`references/command.md`, pinned SHA), with no fetching | ADOPTED |
| Vercel `react-best-practices` | 5a37a63 | React/Next performance rules | E, H | Implementation and optimization review | Copied | Markdown only | ADOPTED |
| Vercel `composition-patterns`, `react-view-transitions` | 5a37a63 | — | — | — | Not installed | Not needed yet | REFERENCE |
| Vercel `deploy-to-vercel`, `vercel-cli-with-tokens`, `vercel-optimize` | 5a37a63 | Deploy | — | — | Not installed | Deployment is out of scope | REJECTED |
| GSAP skills (greensock/gsap-skills): core, timeline, scrolltrigger, plugins, utils, react, performance, frameworks | aed9cfd (2026-04-21) | Cinematic timeline, ScrollTrigger, React cleanup | D, H | Story implementation | Copied all 8 | MIT. Markdown only (example `package.json`/vite configs not copied) | ADOPTED |
| Emil Kowalski skills: emil-design-eng, animate, review-animations, improve-animations, find-animation-opportunities, animation-performance | f2a50de (2026-12-02) | Interaction craft and motion review | F, G | After features exist | Copied 6 | MIT. Markdown only | ADOPTED |
| Emil: fix-layout-shift (`scripts/shifts.cjs`), ios/expo/swift skills | f2a50de | — | — | — | Not installed | Native-only, or ships a script; CLS is checked with Playwright/Lighthouse instead | REJECTED |
| design-engineer (dannyjpwilliams/design-engineer-skill) | 76a95ed | Optical alignment, shadows, tokens | F, G | Polish pass | Copied SKILL.md | MIT. One markdown file | OPTIONAL |
| dawitlabs/ui-skills `a11y` (installed as `a11y-review`) | 6973cc6 | A11y audit procedure | I | Final a11y pass | Copied | MIT. Markdown only | OPTIONAL |
| dawitlabs other skills (tokens, landing, uicolor…) | 6973cc6 | — | — | — | Not installed | Overlap with adopted skills; avoids competing design authorities | REFERENCE |
| Motion agent skills (motiondivision/motion `.agents/skills/fix`, `improve`) | main @ 00dc9a0 | — | — | — | Not installed | These are contributor skills for developing the Motion library itself, not for users. Motion docs (motion.dev) are used directly | REFERENCE |

## Creative and code references

| Resource | Commit | Use | License | Status |
|---|---|---|---|---|
| boona13/threejs-grass-water-shaders | 97fb7ea | Study grass instancing and wind and water shader technique | MIT | REFERENCE (patterns re-implemented, no code copied) |
| craftedbygc/stylized-webgl-components | b182d81 | Study water floor and stylized components | MIT | REFERENCE |
| Codrops, three.js examples | web | Technique study | Various | REFERENCE |
| Poly Haven | web | HDRI and PBR textures | CC0 (verified at polyhaven.com/license, 2026-12-06). Its ToS forbids scraping, so assets are downloaded individually by hand | OPTIONAL |

## Local tools and runtimes

| Tool | Version | Source / verification | Use | Status |
|---|---|---|---|---|
| Node.js / pnpm | 24.21.0 / 10.30.2 | Pre-installed | Build | ADOPTED |
| Blender | 5.3.0 portable | download.blender.org ZIP; SHA-256 checked against the official `blender-5.3.0.sha256` | Native 4K landscape plates (Cycles, RTX 4070 Laptop 8 GB) | ADOPTED |
| ComfyUI | 237920d (2026-12-06) | git clone; isolated `.venv` (Python 3.13, torch cu128); deps reviewed (standard PyPI packages). Runs on 127.0.0.1 only, with no custom nodes | Local SDXL plates and textures | ADOPTED (owner-approved) |
| SDXL base 1.0 weights | sd_xl_base_1.0.safetensors | Hugging Face stabilityai | Image generation | CreativeML Open RAIL++-M: commercial use allowed, with use-based restrictions. Outputs are illustrative only and never presented as photos or native 4K unless rendered natively | ADOPTED (owner-approved) |
| ffmpeg | 9.0.2 | Pre-installed | Image and video encoding (WebP/AVIF via libwebp/libaom if present) | ADOPTED |
| Playwright Chromium | via @playwright/test | Cached browsers present | E2E, screenshots, axe | ADOPTED |
| Claude in Chrome MCP | session tool | Available | Live inspection | OPTIONAL |
| Chrome DevTools MCP | — | Not installed | — | Not installed: a new MCP server would need separate approval. Playwright traces and CDP plus the Lighthouse CLI cover it |
| glTF Transform CLI | 4.5.1 (npm) | Install when GLB assets exist | Mesh optimization | OPTIONAL |
| KTX-Software (toktx) | — | Not installed | KTX2 textures | To evaluate in FE-05 / Stage H |

## Component foundation

| Candidate | Decision | Reason |
|---|---|---|
| Radix UI primitives | **ADOPTED** | Unstyled accessible dialog, popover and tabs; fully custom styling, so there is no "shadcn look" |
| shadcn/ui | REFERENCE | Patterns only; its default visual language reads as generic |
| React Aria | REJECTED | Choosing one foundation avoids mixed systems |
| Aceternity / Magic UI / Motion Primitives | REJECTED | Pre-styled showy sections conflict with the anti-generic requirements |
| Storybook | REJECTED for now | Playwright state screenshots cover the state matrix at lower cost. May be revisited |
| deck.gl | REJECTED | The demo data is tiny (dozens of polygons and points); MapLibre alone is enough |
