# igor-web-ui: design

## Files
```
apps/igor/src/web/
  main.tsx, App.tsx, theme.css
  store.ts            zustand: state, mode, verdict, playback, history
  pipeline.ts         submit(text): planFromText -> verify -> store (adapter chosen by mode)
  scene/Scene.tsx     canvas, fog, lights, camera limits
  scene/Floor.tsx     instanced tiles; Shelves.tsx instanced; Zones.tsx overlays + Html labels
  scene/Robots.tsx    lantern robots, point light each (cap 4), emissive sprites for trails
  ui/CommandBar.tsx, Chips.tsx, VerdictPanel.tsx, Telemetry.tsx, ModeBadge.tsx, Playback.tsx, Mic.tsx
  adapters.ts         scripted + httpProxy + withFallback wiring (proxy URL from import.meta.env, zod-validated)
```

## Decisions
- Store holds the authoritative `WarehouseState`; `execute` result replaces it only after a full approved playback is queued, but the visible robots follow the playback tick; telemetry reads the playback state.
- Playback uses `replay` trace, driven by a `requestAnimationFrame` clock in the web layer (the web layer may use time; the domain may not).
- Scene fidelity ladder (cut from the bottom if time is short): flat shaded boxes + fog + zones -> lantern lights -> ghost trails -> 2D toggle -> mic.
- Rejected overlay: the first violation's cell gets a pulsing red ring plus a text tag "S1: loading dock"; reduced-motion uses a static ring.
- The command bar and chips live in a fixed bottom dock; verdict panel docked right on wide screens, above the bar on narrow ones.
- Display font only on the logo "IGOR"; everything else system sans/monospace.
- Vite `base: '/igor/'`; build output copied into the site by `scripts/build-site.mjs`.
- Tests: zustand store and pipeline in Vitest (jsdom) with scripted adapter; no WebGL in tests. Visual check by hand against the video script.
