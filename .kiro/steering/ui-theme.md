---
inclusion: fileMatch
fileMatchPattern: "apps/*/src/web/**"
---

# UI theme: graveyard-shift (IGOR warehouse, Cloud Crypt data crypt)

Spooky but legible. If a decoration hurts readability, remove the decoration. Both apps share these tokens (each keeps its own small `theme.css`; duplication is accepted so apps stay independent).

## Palette
- Background / fog: `#0b0d14` to `#141826`
- Floor: `#1a1f2e`, grid lines `#232a3d`
- Shelves: `#2b2f3f`
- Lantern light (robots): warm `#ffb454`
- Ghost trails: `#8be9fd` at 60% opacity, fading over ~4 s
- Zones: no-go `#ff4d4d`, human `#4d9fff`, slow `#ffcc33` (translucent floor overlays)
- Text: `#e6e6ef`; verdict approved `#7bd88f`, rejected `#ff6b6b`

## IGOR scene
- Exponential fog, low ambient light, point light per robot (cap lights; fake the rest with emissive sprites).
- Instanced meshes for shelves and floor tiles.
- Camera: fixed three-quarter overhead with orbit limited so the whole floor stays visible. Offer a flat 2D top-down toggle.

## Cloud Crypt
- Resources are "tombstones" in a grid: name, type, env badge (`PROD` / `STAGING` / `DEV` as text), cost per day. Deleted ones fade to a ghost outline with a text label.

## UI (both apps)
- Command bar always visible at the bottom, with example chips above it. Mic button only in IGOR and only if Web Speech is supported.
- Mode badge in the header: `LIVE AI` or `DEMO (scripted)`, with the reason as text when degraded.
- Verdict panel states approved or rejected first, then rule ids and plain-English reasons. Nothing moves on rejected.
- Every color-coded state also has a text or icon label (do not rely on color alone).
- Keyboard accessible controls, visible focus rings, contrast ratio >= 4.5:1 for text, `prefers-reduced-motion` respected.
- Fonts: monospace for telemetry, one display font for the logo only.
