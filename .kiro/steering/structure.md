# Repository structure

```
.kiro/            steering, specs, hooks, agents  (COMMITTED, never gitignore)
packages/
  leash/          the skeleton: core, llm, pbt, mcp (subpath exports)
apps/
  igor/           3D warehouse fleet: src/world (seeded world model), src/domain (rules S1-S8,
                  planner), src/web (console + scene), src/scripted
ros/              ROS 2 Jazzy colcon workspace: igor_interfaces, igor_gazebo, igor_gate,
                  igor_executor, igor_monitor, igor_bringup
deploy/
  proxy/          rate-limited, spend-capped LLM proxy (Cloudflare Worker)
  leash-bridge/   Node process: Leash verify + sign, publishes approved plans to ROS via rosbridge
scripts/          build-site, export-world (world JSON -> Gazebo SDF), checks
docs/             evidence, screenshots, generated MCP tool docs
DESIGN.md         architecture, API, risks
LOG.md            running build log (challenges, lessons, `Finding:` lines)
ABOUT.md          Devpost write-up
```

- The second demo app (a cloud operator, rules C1-C6) was retired on 2026-12-02; it lives only in git history and in `.kiro/specs/archive/`.
- One spec per subsystem in `.kiro/specs/<name>/` with `requirements.md`, `design.md`, `tasks.md`.
- Keep `LOG.md` current; it feeds the Devpost "Challenges" and "What I learned" sections.
- When Kiro does something notable (spec vs vibe, hook caught a bug, MCP debugged a plan), add a dated line to `LOG.md`.
- Archived, not active: `.kiro/steering/archive/`.
