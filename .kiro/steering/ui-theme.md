---
inclusion: fileMatch
fileMatchPattern: "apps/igor/src/web/**"
---

# UI theme: graveyard-shift operations console (IGOR)

The apps must read as **professional operator consoles** that happen to work the night shift, not as Halloween toys. Reference quality bar: a fleet/ops dashboard (dense, calm, information first). The Halloween flavour comes from the dark palette, warm lantern accent and a few nouns ("crypt", "ghost trail"), never from novelty fonts, drips, emoji or cartoon shapes. If a decoration hurts readability or seriousness, remove it.

Tokens (in `apps/igor/src/web/theme.css`):

## Tokens
```
--bg:       #0b0d14   page
--bg-2:     #10131c   stage / canvas surround
--panel:    #141826   panels, cards
--panel-2:  #1a1f2e   raised rows, inputs, hover
--line:     #232a3d   1px borders and dividers
--text:     #e6e6ef   body text
--muted:    #9aa3b8   labels, secondary text (>= 4.5:1 on --panel)
--accent:   #ffb454   lantern amber: primary action, focus ring, active toggle
--ok:       #7bd88f   approved
--bad:      #ff6b6b   rejected
--warn:     #ffcc33   slow / caution
--info:     #4d9fff   human zones, links
--ghost:    #8be9fd   ghost trails, deleted outlines (60% opacity in scene)
--radius:   6px (panels), 4px (chips, badges, inputs)
```
Zones: no-go `#ff4d4d`, human `#4d9fff`, slow `#ffcc33` (translucent overlays).

## Typography
- Sans: `Inter, 'Segoe UI', system-ui, -apple-system, Roboto, sans-serif`, base 14px, line-height 1.45.
- Mono: `ui-monospace, 'Cascadia Mono', 'SF Mono', Consolas, monospace` for every number, id, rule id, cost, tick, cell and resource name.
- No display/novelty fonts anywhere (no Creepster). The wordmark is the product name in the sans at 600 weight with 0.08em letter spacing, optionally preceded by a small inline SVG mark.
- Panel headings: 11px, 600, uppercase, 0.08em letter spacing, `--muted`.
- Numbers use `font-variant-numeric: tabular-nums`.

## Layout
- Fixed app shell on desktop: top bar 52px, main stage, right inspector column ~360px, command dock at the bottom of the stage. Narrow screens (< 900px) stack: top bar, stage, verdict, dock; nothing overflows horizontally.
- Top bar, left to right: wordmark + one-line purpose, spacer, mode badge (one place only), Live AI toggle, Reset, "All demos" link back to `../`. A degraded reason is shown **once**: as the badge's text or tooltip-free sub-label, never duplicated next to the toggle.
- Right column is a stack of panels: Verdict, then domain panel (Telemetry / Plan steps), then History.
- Stat tiles (PACT style): big mono number, small label under it, optional sub-label in `--muted`. Use for budget, counts, ticks.
- Spacing scale 4/8/12/16/24. Panels: `--panel` background, 1px `--line` border, 12-16px padding. No drop shadows larger than `0 1px 0`, no glows except the focus ring and the rejected-ring in the scene.

## Components
- Command dock: one input with a `>` prompt glyph, primary button "Check plan" (amber), example chips above it as quiet outline buttons in a single wrapping row (max two rows on desktop; horizontally scrollable on mobile).
- Verdict panel: first line is the verdict as a pill (`APPROVED` green / `REJECTED` red, text plus icon), then the command quoted in `--muted`, then one sentence of consequence ("Nothing changed." / "3 operations applied."), then one row per violation: rule-id badge in mono + plain-English reason. Rule checklist as small mono badges (`C1 ✓`, `C2 ✗`).
- Mode badge: `DEMO · scripted` or `LIVE AI`, outline pill; degraded reason as sub-label text.
- Buttons: 32px high, 4px radius; primary amber on dark text (`#1a1206`), secondary `--panel-2` with `--line` border. Disabled = 50% opacity plus `cursor: not-allowed` plus a text reason somewhere visible.
- Empty states: one calm sentence telling the user what to do next ("Pick an example or type a command.").

## IGOR scene and console layout
See `world-building.md` (it overrides anything here about the scene or panel layout). Fixed three-quarter overhead camera with orbit/pan/zoom, 2D top-down toggle, fog and shadows tuned for readability.

## Accessibility and motion
- Every color-coded state also has a text or icon label.
- Keyboard accessible controls, visible 2px amber focus ring (`outline-offset: 2px`), contrast >= 4.5:1 for text.
- Transitions 150-250ms ease-out on opacity/transform only; all disabled under `prefers-reduced-motion`.
- `aria-live="polite"` on the verdict panel.
