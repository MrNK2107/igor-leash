# Run 60: make deploy/leash-bridge/src/demo.ts fs-free (lint fix)

Budget: tiny task. Do not explore the repo beyond the files named here. Do not run ROS, Gazebo, or the demo.
Memory: one heavy process at a time; `NODE_OPTIONS=--max-old-space-size=2048`.

## Problem
`npm run lint` fails: `deploy/leash-bridge/src/demo.ts` imports `node:fs` (line 2) and `workerLoop()`
(around line 1018) reads `ros/igor_gazebo/config/fulfilment.worker.json` with `readFileSync`.
demo.ts must stay I/O-free; all I/O goes through `DemoIo`.

## Do exactly this
1. In `demo.ts`: delete the `node:fs` import. Export the `WorkerLoop` interface. Add an optional member to
   `DemoIo`: `workerLoop?(): WorkerLoop;` with a one-line doc comment ("The walking worker's loop, read by
   the caller from fulfilment.worker.json"). Remove the exported `workerLoop()` function. In `beat7`, use
   `const loop = ctx.io.workerLoop?.()` (check how `ctx` reaches `io` in this file and use that path);
   if it is undefined, fail the beat with a clear assertion (`b.check(false, 'worker loop available', 'io.workerLoop missing')`)
   and return.
2. In `deploy/leash-bridge/bin/demo.mjs`: add `workerLoop: () => JSON.parse(readFileSync(<repo>/ros/igor_gazebo/config/fulfilment.worker.json))`
   to the `io` object (line ~88), resolving the path from `import.meta.url` like other paths in that file.
3. Update any test or caller that used the removed `workerLoop()` export (`grep -rn workerLoop deploy scripts apps`).

## Verify (each once)
- `npm run lint`, `npm run typecheck`, `npm run format:check`
- `npx vitest run deploy/leash-bridge --maxWorkers=1`
Fix only what these report. Then stop. Do not edit LOG.md (the orchestrator logs this run).
