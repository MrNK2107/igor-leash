## Inspiration

Robot fleets already run warehouses, but talking to them still needs an engineer. Moving two robots out of a blocked aisle means ROS commands, dashboards and scripts. The people on the floor, the night shift operators, can't just *say* what they need.

So I asked: what if the fleet simply **listened**? Like Igor in Frankenstein's lab, an assistant that hears "send two robots to clear aisle 4, keep everyone out of the loading dock" and makes it happen, **safely**.

## What it does

**IGOR** lets anyone command a warehouse robot fleet in plain English, typed or spoken.

1. **You speak:** "Clear aisle 4 with two robots, avoid the loading dock."
2. **IGOR plans:** an LLM turns your words into a structured fleet plan: which robot, which route, which zones.
3. **IGOR checks:** a safety layer verifies the plan *before anything moves*: forbidden zones, collisions, speed limits.
4. **The fleet moves:** in a live 3D night shift warehouse in your browser, or on real ROS 2 robots through a bridge.

## How I built it

* **Frontend:** TypeScript, React, Vite
* **3D warehouse sim:** three.js (React Three Fiber)
* **Voice input:** Web Speech API
* **Language to plan:** LLM API with structured JSON output
* **Path planning:** A* on a grid map
* **Safety checks:** TypeScript rules engine
* **Testing:** Vitest and fast check (property based testing)
* **Fleet tools for AI:** MCP server (TypeScript MCP SDK)
* **Real robot bridge:** ROS 2, rosbridge and roslibjs
* **Realtime updates:** WebSockets
* **Backend:** Node.js
* **Hosting:** TBD

**Built with Kiro:**

* **Specs:** one spec per part (sim, planner, safety, bridge, UI), implemented task by task.
* **Steering:** docs for robot conventions, safety rules and the spooky UI theme, so Kiro's code stayed consistent.
* **Hooks:** safety tests run whenever planner code changes, and MCP tool docs regenerate automatically.
* **MCP:** Kiro used IGOR's own MCP server *while building it* to inspect robot state and debug routes.
* **Property based testing:** safety rules written as properties and tested against thousands of random plans.

For example, the core safety property: for every generated plan $P$, every robot $r$ and every time step $t$,

$$\text{pos}_r(t) \notin Z_{\text{forbidden}} \quad\text{and}\quad \forall\, r \neq r' : \text{pos}_r(t) \neq \text{pos}_{r'}(t)$$

## Challenges I ran into

TODO: fill in from real build notes (keep a running log in kiroween/LOG.md).

## Accomplishments that I'm proud of

TODO: after the build.

## What I learned

TODO: after the build. Include the spec driven vs vibe coding comparison.

## What's next for IGOR

TODO: for example a real warehouse pilot, multi floor maps, more robot types.
