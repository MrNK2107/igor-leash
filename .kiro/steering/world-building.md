---
inclusion: fileMatch
fileMatchPattern: "apps/igor/src/{world,web}/**"
---

# World building (IGOR)

Quality bar: PACT's sim3d (`C:\Users\nanda\Desktop\projects\PACT\sim3d\src\world` and `src\render`, screenshot `PACT\docs\img\sim3d.png`). Read it for ideas; never copy its code.

## World model (`apps/igor/src/world`, pure TypeScript)
- A seeded generator `buildWorld(mapId, seed) -> World` returns plain data: no React, no three.js, no DOM. The browser scene, the Leash domain and the ROS 2 / Gazebo exporter all consume this one object.
- Coordinates: metres, right-handed, +X east, +Z south, +Y up. One planning cell = 1 m. Grid cell (x, y) maps to metric (x + 0.5, y + 0.5). Every element has a stable string id and a human name ("Aisle C", "Dock door 3", "Charger 2").
- Content, at minimum: building shell (walls, columns, roof trusses, windows/skylights), pallet racking in aisles with levels and pallets/boxes of varying fill, dock doors with trailers/trucks backed in, staging lanes, a packing area with conveyors and workstations, chargers, an office/break area, floor markings (lane lines, hatched no-go areas, pedestrian walkways with crossings), signage, people and a forklift in the human zones.
- Maps: at least three distinct layouts (for example `cross-dock`, `cold-store`, `fulfilment`), each 40–70 m by 30–50 m, plus scenarios per map (named starting states, events like a blocked aisle or a low battery). URL options `?map=<id>&scenario=<id>&seed=<n>`.
- Safety zones (no-go, human, slow) are derived from the layout (dock edge = no-go, pedestrian walkways = human, cold room door = slow), not painted at random.
- A world hash (stable over JSON) so tests, the browser and Gazebo can prove they use the same world.

## Rendering (`apps/igor/src/web/scene`)
- Instanced meshes for repeated parts (rack uprights, beams, pallets, boxes, floor marks); procedural canvas textures, no external assets.
- Lighting reads like a real night-shift warehouse: high-bay lights, soft shadows, a bit of fog; not a black void.
- Robots are recognisable AMRs (body, lidar puck, status light, carried pallet), moving smoothly between ticks with heading interpolation.
- Labels in the PACT style: small mono tags, toggled by layer.

## Console (PACT layout)
- Left: LAYERS panel (racking, floor markings, safety zones, routes, labels, people, navigation grid) and SCOPE panel.
- Right: VERDICT, TELEMETRY (stat tiles + status pill), FLEET list (robot, task, battery bar), TASK board, HISTORY.
- Click anything in the scene to inspect it (INSPECTOR panel).
- Top bar: map and scenario selectors, Play/Pause/Step, speed, mode badge, ROS status pill.
- Legend overlay bottom-left of the stage, like PACT.

## Done means
A screenshot at 1600×900 placed next to `PACT\docs\img\sim3d.png` must look like the same league of product. The orchestrator looks at it before accepting a run.
