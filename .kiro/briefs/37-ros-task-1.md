# Brief 37: igor-ros2 task 1 (workspace skeleton)

You are Kiro in a git worktree of the `kiroween` repo (branch `ros-skeleton`, at C:\Users\nanda\Desktop\projects\kiroween-ros). Read `.kiro/steering/*.md` (especially `ros2.md`) and `.kiro/specs/igor-ros2/{requirements,design,tasks}.md`. Implement **task 1 only**, exactly as written, and tick it in `tasks.md` when its "Done when" check passes.

Notes:
- ROS 2 Jazzy, Gazebo Harmonic, ros_gz, rosbridge_server, launch_testing and pytest are installed in WSL distro `Ubuntu-24.04`. Call it as `wsl -d Ubuntu-24.04 -- bash -lc "..."`. Build output goes to `~/.cache/igor` inside WSL, never into the repo.
- Another Kiro run is editing the main checkout at the same time (retiring Cloud Crypt). Stay inside `ros/`, `Makefile`, `scripts/ros.mjs`, the `ros:*` entries in the root `package.json`, `.gitignore` and `LOG.md`. Do not run `npm install`.
- Do not commit. Finish with a short report: files changed, checks run and their output, anything you could not do.
- Add a dated `LOG.md` line: "Kiro run 37 (Opus 5.5): ROS 2 workspace skeleton (igor-ros2 task 1)".
