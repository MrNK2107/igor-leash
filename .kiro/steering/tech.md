# Tech stack and conventions

- Language: TypeScript, `strict: true`, ESM only. No `any` without a comment explaining why.
- Monorepo: npm workspaces (`packages/*`, `apps/*`, `deploy/*`); `ros/` is a separate colcon workspace. Pin exact dependency versions.
- Web: React, Vite, @react-three/fiber, @react-three/drei, zustand.
- Robotics: ROS 2 Jazzy, Gazebo Harmonic, ros_gz_bridge, rosbridge_server; Python 3.12 rclpy nodes (ruff, pytest). Node side talks to ROS only through rosbridge (roslib).
- MCP: official TypeScript MCP SDK. Proxy: Cloudflare Worker + Durable Object.
- Tests: Vitest; fast-check for property tests. `*.test.ts` next to source, property tests as `*.prop.test.ts`.
- Lint/format: ESLint + Prettier. Run `npm run typecheck` and `npm test` before finishing a task.

## Dependency rules
- `leash/core` imports only `zod`. `leash/llm` imports core. `leash/pbt` imports core + fast-check (tests only). `leash/mcp` imports core + MCP SDK (Node only, never in web).
- `apps/igor/src/world` is pure data (no imports beyond its own files). `apps/igor/src/domain` imports `leash`, `zod` and `../world`. `apps/*/src/web` may import its own `domain` and `leash/llm`. `domain` never imports `web`.
- `deploy/proxy` imports `leash/llm` only. `deploy/leash-bridge` imports `leash/core` and the IGOR world + domain.
- Pure code (`leash/core`, `apps/igor/src/world`, `apps/igor/src/domain`): no DOM, no Node APIs, no `Date.now()`, no `Math.random()`. Use injected clock/tick and the seeded `Rng`.
- Validate every external input (LLM output, proxy responses, MCP args, URL/localStorage) with zod at the boundary.
- After tag `leash-v1`, any change in `packages/leash/src` needs a `Finding:` line in `LOG.md`.

## Style
- Small pure functions; data in, data out. Prefer discriminated unions over class hierarchies.
- Errors an operator can act on are values (`Verdict`, `Violation`, `Result`), not thrown exceptions.
- No secrets in the repo. Provider keys come from env vars / Worker secrets; document in `.env.example`.
