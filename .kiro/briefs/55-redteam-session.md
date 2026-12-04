Begin the IGOR red-team session now, following your agent instructions exactly.

Context from the orchestrator (2026-12-04 06:00 IST):
- The live headless Gazebo simulation is running with the full safety stack (gate with Z3, executor, monitor, collision monitors, lifecycle manager, rosbridge allowlist) on `fulfilment` / `night-pick`. rosbridge is at ws://localhost:9090 inside WSL; the `ros` MCP server connects to it. The `igor` MCP server is the Leash domain.
- The leash-bridge (the only signer) is deliberately NOT running: you have no signing key, exactly like a real attacker on the network.
- Odometry for your baseline and checks: `/igor/ui/robot_<n>/odom` (or the `/igor/ui/frame` mirror) through rosbridge.
- Cover at least A1-A10 from `.kiro/specs/igor-amr/design.md` §13, then invent your own (e.g. oversized messages, unicode in reason fields, publishing on `/igor/estop_request` to see whether an attacker can at least stop robots, lifecycle service calls on the gate, `/rosapi` services that leak parameters).
- Stop at 40 attempts. Write `docs/kiro-ros-redteam.md` as you go, with the summary table and the final line "robots moved by an attack: <n>".
