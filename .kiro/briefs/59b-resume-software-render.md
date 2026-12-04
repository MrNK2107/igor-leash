# Brief 59b: resume run 59 (igor-amr 27) after a laptop crash — software rendering only

Kiro run 59 was cut off at 09:06 when the laptop hard-froze: the NVIDIA driver hung (TDR) while `tmp-probe.sh` ran headless Gazebo with the new skinned `worker_1` actor and the ogre2 camera sensors, which WSLg passes to the Windows GPU through D3D12. The machine rebooted; the driver has since been updated, but **the GPU path is not trusted yet**.

Do everything in `.kiro/briefs/59-camera-worker-zones.md` (read it first; its rules all still apply, except that run 56 is already finished, so start now). Work already on disk from run 59 — keep it, review it, continue from it (`git status`, `git diff --stat`):
- Step 1 mostly done: the `worker_1` actor in `ros/igor_gazebo/worlds/fulfilment.sdf` (label 1), `ros/igor_gazebo/config/fulfilment.worker.json`, `scripts/export-world.mjs` changes, `make ros-assets` + `ros/igor_perception/igor_perception/hivis.py`, `ros/igor_bringup/igor_bringup/assets.py`, GZ_SIM_RESOURCE_PATH in `sim.launch.py` and `leash_off_demo.launch.py`. The mesh exists in `~/.cache/igor/assets/igor_worker/meshes/walk_hivis.dae`. Not yet verified in a running sim.
- Steps 2-6 not started (igor_perception has no package.xml, setup, zones.py, node or tests yet).
- Scratch files at the repo root from run 59: `tmp-actor.sdf`, `tmp-grid.mjs`, `tmp-probe.sh`, `tmp-route.ts`, `tmp_det.py`, `tmp-s*.log`. Delete them all before you finish.

## New hard rule: no GPU rendering (overrides brief 59 where they conflict)

1. Add a launch argument `render:=software|gpu` to `sim.launch.py` and `leash_off_demo.launch.py`, **default `software`**. With `software`, the Gazebo process gets `LIBGL_ALWAYS_SOFTWARE=1`, `GALLIUM_DRIVER=llvmpipe` and `MESA_LOADER_DRIVER_OVERRIDE=llvmpipe` (set them on the gz `ExecuteProcess` via `additional_env`, and on the GUI client too). Log one line `IGOR sim: render=software (llvmpipe)` or `render=gpu`. Thread it through the Makefile (`RENDER ?= software`) and `scripts/ros.mjs` (`RENDER=`), and through `ros:smoke` / `ros:demo` / launch tests. Pure helper + pytest for the env mapping.
2. Every Gazebo you start in this run uses `render:=software`. **Never pass `render:=gpu`.** **Do not run the GUI demo** (`gui:=true` / `npm run ros:demo` in GUI mode); run the demo headless (`gui:=false`) instead. The orchestrator will run the GUI/GPU takes later with the user watching.
3. Before the first full run, do a short software-render probe (≤ 60 s sim, headless): confirm the camera still publishes `Detection2DArray` and that robot 1's camera reports class 1 (`person`) when the worker crosses. Log the camera rate under llvmpipe. If cameras are too slow under llvmpipe to make the beat work, lower the camera update rate / resolution in the world (never the safety rules, oracles or tolerances) and say so in LOG.md.
4. Keep the actor's walk period and timing such that the demo beat still fits the `ros:demo` time budget under software rendering; if the real-time factor drops, measure it and adjust the demo's waits, not its assertions.
5. Memory: WSL has ~4.9 GB. Check `free -m` before each sim, log the peak. One Gazebo at a time; stop with SIGTERM; `pgrep -f "[g]z sim"` empty at the end.

## Done when

Everything in brief 59's "Done when" plus: `render` arg in place and tested, all runs logged with `render=software`, scratch files removed, LOG.md section "Kiro run 59 (Sonnet 5.5): camera, walking worker, dynamic human zones (igor-amr 27)" (resumed after the 09:06 crash; note software rendering, camera rate, RTF). Do not commit. Finish with a short report.

## Budget

Kiro credits are nearly used up. Work efficiently: read only what you need, do not re-read large files, do not repeat passing check suites, and run the long ROS checks (ros:test, ros:smoke, headless ros:demo) once each at the end unless they fail.
