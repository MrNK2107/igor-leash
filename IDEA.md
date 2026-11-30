> **Superseded (2026-11-13).** These are the original brainstorming notes for a Frankenstein-category entry (IGOR with ROS 2). The project became **Leash** in the Skeleton Crew category: one safety skeleton, two apps, ROS cut. Current docs: [README.md](README.md), [ABOUT.md](ABOUT.md), [DESIGN.md](DESIGN.md). Kept for the build history.

# Kiroween 2026 — IGOR

> The assistant that brings your robot fleet to life.
> Category: **Frankenstein** · Entrant: solo, student

## Hackathon facts (from the Devpost overview page, 2026-11-01)

- **Deadline:** Fri Dec 4, 2026, 2:00 PM PT = **Dec 5, 3:30 AM IST**
- **Submission period:** Oct 30 – Dec 4, 2026. Only NEW projects; nothing started before Oct 30.
- **Free credits:** 4,000 Kiro credits — request on Resources tab **by Dec 1, 12:00 PM PT**
- **Team:** up to 3 (going solo)
- **Prize stacking:** one Overall OR one Category prize, plus any number of Bonus prizes
  - Overall: $30K / $20K / $10K
  - Best Frankenstein: $5K
  - Best Student Project: Frankenstein: $1.5K + 1 yr Kiro Pro Max (bonus)
  - Best Demo: $1K (bonus)
  - Bonus Blog: 2,000 credits (100 winners) — post on third-party blog, mention Kiroween 2026
  - Social Blitz: 3 mo Kiro Pro+ (5 winners) — post starting with `#KiroweenHackathon26`
- **Judging:** Potential Impact · Technological Implementation (depth of Kiro use) · Design · Innovation · Presentation

### Submission requirements
- [ ] Public **GitHub** repo with an OSI license detected by GitHub (shown in About)
- [ ] `/.kiro` at repo root, committed (specs, hooks, steering) — NEVER gitignore it
- [ ] Working app URL (creds go in the private Devpost form if needed)
- [ ] Text description of features
- [ ] Public YouTube demo **< 3 min**, no copyrighted music
- [ ] Kiro usage write-up (IDE/CLI/Web/Crew, custom agents, hooks, specs vs vibe, steering, MCP, PBT, powers)
- [ ] Student bonus: LinkedIn, student email, year + degree, school (may need enrollment proof)
- [ ] Blog post URL + social post URL

### Still to verify (Rules tab)
- [ ] India not in excluded countries
- [ ] Whether multiple submissions are allowed

## Why this idea (the reasoning)

- **Show off robotics.** Rare among hackathon entries, especially students; I already shipped a ROS 2 fleet stack (AisleZero) so I know the domain. Visually strong for video.
- Local AI alone can't be judged (judges need a live URL, can't reach my laptop's Ollama). Full-stack alone doesn't stand out.
- **Frankenstein fits naturally:** robots + LLM + MCP + browser 3D sim + voice is a genuine chimera.
- Costume Contest likely most crowded; Skeleton Crew = two apps, too much for solo.

## The problem (Impact)

Warehouse/factory operators can't command robot fleets without engineers (ROS commands, dashboards, scripts).
With IGOR they say: *"Send two robots to clear aisle 4, keep everyone out of the loading dock"* — and the fleet does it, **safely**.

## The stitched parts

1. **Browser 3D warehouse sim** (three.js) — robot fleet judges can command live, zero install. **This is the product.**
2. **Natural-language / voice command layer** — speech → structured fleet task plan (hosted LLM).
3. **Safety layer** — verifies every plan before motion: no-go zones, collisions, speed limits.
4. **ROS 2 bridge mode** (stretch) — same plans drive real ROS 2 / Gazebo via rosbridge; shown in video as proof.
5. **IGOR MCP server** — exposes fleet state/control as MCP tools.

## Kiro usage strategy (biggest scoring lever)

- **MCP:** Kiro itself uses the IGOR MCP server during development to inspect robot state, replay failures, debug navigation. "Kiro debugged my robots live."
- **Property-based testing:** safety rules as properties — "no plan ever enters a no-go zone", "no two robots share a cell at the same tick".
- **Specs:** one per subsystem — sim, planner, safety, bridge, UI.
- **Hooks:** run safety PBT on planner changes; regenerate MCP tool docs; lint + typecheck on save.
- **Steering:** ROS conventions, safety rules, UI theme.
- **Kiro Crew / custom agents:** sim / planner / UI agents.
- **Kiro powers:** use where relevant; document which.
- Write-up must compare spec-driven vs vibe coding with concrete examples.

## Design

"Graveyard shift" warehouse at night — fog, lantern-lit robots, ghostly path trails. Spooky but legible; theme serves function.

## Risks

1. **New code only.** Do NOT copy AisleZero code. Knowledge reuse is fine; git history must start after Oct 30.
2. **Solo scope.** Sim is the product; ROS 2 bridge is stretch (cut first); voice is a 1-day add-on.
3. **LLM cost during judging.** Hosted API, rate-limited, cheap model, scripted-command fallback when quota exhausted.
4. **Eligibility** — confirm India before investing time.

## Credits budget (estimate)

4,000 credits ≈ 4 months of Pro (~$160). A typical project in Auto ≈ 500–1,500 credits. Default to Auto; premium models only for hard problems; keep spec context tight; check usage after day 2.

## Timeline (34 days)

| Dates | Goal |
|---|---|
| Nov 1–4 | Request credits, check Rules, write steering + first specs |
| Nov 5–18 | Core build: sim, planner, safety, MCP, hooks; deploy early |
| Nov 19–26 | Voice, graveyard-shift UI pass, PBT hardening, (bridge if on track) |
| Nov 27–Dec 1 | Feature freeze, bug fixing, judge onboarding |
| Dec 1–3 | Video, Kiro write-up, blog + social, student paperwork |
| Dec 4 | Submit early in the day (hard deadline 3:30 AM IST Dec 5) |

## Next step

Write the design spec: architecture, MVP vs stretch scope, `.kiro/` steering + spec layout.
