# Run 61: executor final settle must not end while a robot is still drifting

Budget: small, focused task (Sonnet). Read only the files named here. Run each check once.
Memory: one heavy process at a time; `NODE_OPTIONS=--max-old-space-size=2048`. No Gazebo, no GUI, no GPU, no demo (the orchestrator runs the demo afterwards).

## Evidence
Headless software-render `ros:demo` (RTF ~0.32), beat 2:
`FAIL every robot that moved ends within 0.15 m of its last cell centre (worst robot-2 0.157 m)`.
Do NOT loosen that 0.15 m check in `deploy/leash-bridge/src/demo.ts` (checkGoals).

## Cause (orchestrator read)
`ros/igor_executor/igor_executor/node.py` `settled()`: on the last tick, the plan finishes when every
robot is within `final_tolerance` (0.05 m) **or** `final_settle_s` (3.0 s sim) has passed. When the
timeout fires, a robot can still be moving. `finish()` then publishes zero and the robot coasts past
0.15 m.

## Do
1. Track each robot's speed from odometry (`on_odom`: store `msg.twist.twist.linear.x` and
   `angular.z`, or derive the speed from pose deltas if twist is not populated in the Gazebo
   odom bridge; check which one is populated).
2. Change the settle rule, keeping it a pure function in `controller.py` so it can be unit-tested
   (e.g. `final_settle_done(dists, speeds, elapsed, gains) -> bool`):
   - done when every robot that moved is within `final_tolerance`; or
   - after `final_settle_s`: done only when every robot that moved is within `barrier_tolerance`
     **and** nearly stopped (|v| < 0.02 m/s, |w| < 0.05 rad/s; add these to `Gains`); or
   - hard cap `final_settle_max_s` (new, 15.0 s sim): done anyway, with a WARN log naming each robot
     and its distance.
   Keep driving the robots toward their final centres while waiting, as now.
3. Unit tests in `ros/igor_executor/test/test_controller.py` for every branch, including a robot
   within 0.15 m but still moving at the 3 s mark, which must NOT be done.
4. If a document lists executor settle behaviour (grep `final_settle` in docs/ and `.kiro/specs/`),
   update that line.

## Verify
- `node scripts/ros.mjs test-py` and `node scripts/ros.mjs lint`
- `node scripts/ros.mjs test` once (colcon, ~10 min)
Then stop. Do not edit LOG.md (the orchestrator logs this run).
