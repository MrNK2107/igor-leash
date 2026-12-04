# IGOR ROS 2 entry points (design: .kiro/specs/igor-ros2/design.md section 10).
# Inside WSL / Ubuntu 24.04 the targets run colcon out of tree in ~/.cache/igor, so the
# checkout (often on /mnt/c) never gets build/, install/ or log/ directories.
# On Windows (OS=Windows_NT) every target re-runs itself inside WSL. Windows has no make on
# the dev machine, so `npm run ros:<target>` (scripts/ros.mjs) is the usual way in.

WSL_DISTRO ?= Ubuntu-24.04
MAP        ?= fulfilment
SCENARIO   ?= night-pick
ROBOT      ?= 1
# software: Mesa llvmpipe on the CPU (default, never touches the GPU); gpu: the platform GPU path.
RENDER     ?= software
# ros-demo only: false runs Gazebo headless.
GUI        ?= true

ROS_TARGETS := ros-setup ros-deps ros-urdf ros-assets ros-build ros-test ros-test-py ros-lint ros-sim ros-smoke ros-demo ros-teleop ros-leash-off-demo ros-clean
.PHONY: $(ROS_TARGETS)
.DEFAULT_GOAL := ros-build

ifeq ($(OS),Windows_NT)

$(ROS_TARGETS):
	wsl -d $(WSL_DISTRO) -- bash -lc 'make -C "$$(wslpath -a "$(CURDIR)")" $@ MAP=$(MAP) SCENARIO=$(SCENARIO) CHECK=$(CHECK) ROBOT=$(ROBOT)'

else

SHELL       := /bin/bash
BUILD_ROOT  ?= $(HOME)/.cache/igor
VENV        := $(BUILD_ROOT)/venv
RUFF_PIN    := ruff==0.17.6
ROS_SETUP   := source /opt/ros/jazzy/setup.bash
WS_SETUP    := $(ROS_SETUP) && source $(BUILD_ROOT)/install/setup.bash
COLCON      := colcon --log-base $(BUILD_ROOT)/log
PATHS       := --base-paths ros --build-base $(BUILD_ROOT)/build --install-base $(BUILD_ROOT)/install
TEST_PY_DIRS = $(wildcard ros/igor_gate/test ros/igor_executor/test ros/igor_monitor/test ros/igor_bringup/test ros/igor_perception/test)
# The pure tests import their package from the source tree, not from the colcon install.
TEST_PY_PATH = ros/igor_gate:ros/igor_executor:ros/igor_monitor:ros/igor_bringup:ros/igor_perception

# Keep Python and ruff caches out of the checkout.
export PYTHONDONTWRITEBYTECODE := 1
export RUFF_CACHE_DIR := $(BUILD_ROOT)/ruff-cache

# Tooling not shipped with ROS: a venv with pinned ruff. ROS Python stays the system one.
ros-setup:
	mkdir -p $(BUILD_ROOT)
	test -x $(VENV)/bin/python || python3 -m venv $(VENV)
	$(VENV)/bin/python -m pip install --quiet --disable-pip-version-check $(RUFF_PIN)
	$(VENV)/bin/ruff --version

# Python packages the rclpy nodes import that ROS does not ship (igor-amr design §12). They go to
# the user site of the system python3 that rclpy uses; pip leaves them alone when already there.
ros-deps:
	python3 -m pip install --user --break-system-packages --quiet --disable-pip-version-check z3-solver==4.15.4.0
	python3 -m pip install --user --break-system-packages --quiet --disable-pip-version-check websocket-client==1.8.0
	python3 -c 'import z3, websocket; print("z3", z3.get_version_string(), "websocket-client", websocket.__version__)'

# Expand the AMR xacro into the committed URDFs that the browser and Gazebo read (never edit them
# by hand). CHECK=1 expands into a temp directory and fails if a committed file differs.
DESC      := ros/igor_description
XACRO_SRC := $(DESC)/urdf/igor_amr.urdf.xacro
URDF_OUT  := $(DESC)/urdf/generated

ros-urdf:
	@set -e; $(ROS_SETUP); \
	if [ "$(CHECK)" = "1" ]; then out=$$(mktemp -d); else out=$(URDF_OUT); mkdir -p $$out; fi; \
	for variant in full basic; do \
	  if [ $$variant = full ]; then flag=true; else flag=false; fi; \
	  xacro $(XACRO_SRC) name:=igor_amr full:=$$flag > $$out/igor_amr_$$variant.urdf; \
	done; \
	if [ "$(CHECK)" = "1" ]; then \
	  status=0; \
	  for variant in full basic; do \
	    cmp -s $$out/igor_amr_$$variant.urdf $(URDF_OUT)/igor_amr_$$variant.urdf \
	      || { echo "ros-urdf: $(URDF_OUT)/igor_amr_$$variant.urdf is stale; run make ros-urdf"; status=1; }; \
	  done; \
	  rm -rf $$out; \
	  if [ $$status = 0 ]; then echo "ros-urdf: generated URDFs are up to date"; fi; \
	  exit $$status; \
	else \
	  echo "ros-urdf: wrote $(URDF_OUT)/igor_amr_full.urdf and igor_amr_basic.urdf"; \
	fi

# The walking worker's hi-vis mesh (igor-amr design 14 [S-a]): Gazebo Fuel's walk.dae (from
# Gazebo's own Fuel cache, else downloaded once) recoloured by igor_perception/hivis.py into
# $(ASSETS)/igor_worker, which the launch files put on GZ_SIM_RESOURCE_PATH. Never committed.
# Offline and without a cached walk.dae it warns and goes on: the actor is then invisible to the
# GUI and the cameras, and nothing else changes.
ASSETS     := $(BUILD_ROOT)/assets
WORKER_DAE := $(ASSETS)/igor_worker/meshes/walk_hivis.dae
FUEL_WALK  := https://fuel.gazebosim.org/1.0/Mingfei/models/actor/tip/files/meshes/walk.dae

ros-assets:
	@set -e; if [ -s $(WORKER_DAE) ]; then echo "ros-assets: $(WORKER_DAE) present"; exit 0; fi; \
	src=$$(ls $(HOME)/.gz/fuel/fuel.gazebosim.org/mingfei/models/actor/*/meshes/walk.dae 2>/dev/null | head -1); \
	if [ -z "$$src" ]; then \
	  mkdir -p $(ASSETS); src=$(ASSETS)/walk.dae; \
	  curl -fsSL --max-time 120 -o $$src $(FUEL_WALK) || { rm -f $$src; echo "ros-assets: WARNING could not fetch walk.dae; the walking worker will be invisible"; exit 0; }; \
	fi; \
	PYTHONPATH=ros/igor_perception python3 -m igor_perception.hivis "$$src" $(WORKER_DAE)

ros-build: ros-assets
	$(ROS_SETUP) && $(COLCON) build $(PATHS) --parallel-workers 1 --symlink-install

# Pure Python tests, no ROS needed (gate, executor and monitor logic).
ros-test-py:
	@if [ -z "$(TEST_PY_DIRS)" ]; then echo "ros-test-py: no test directories yet"; exit 0; fi; \
	PYTHONPATH=$(TEST_PY_PATH) python3 -m pytest -q -p no:cacheprovider $(TEST_PY_DIRS) -m "not ros"

ros-lint:
	@test -x $(VENV)/bin/ruff || { echo "ros-lint: run 'make ros-setup' first"; exit 1; }
	$(VENV)/bin/ruff check ros && $(VENV)/bin/ruff format --check ros

ros-test: ros-build
	$(WS_SETUP) && $(COLCON) test $(PATHS) --parallel-workers 1 --pytest-args -m "not gazebo" \
	  && $(COLCON) test-result --test-result-base $(BUILD_ROOT)/build --verbose

# Gazebo with the robots and the bridge, headless (no GUI). Run it alone; Ctrl+C stops it.
ros-sim: ros-build
	$(WS_SETUP) && ros2 launch igor_bringup sim.launch.py gui:=false render:=$(RENDER) map:=$(MAP) scenario:=$(SCENARIO)

# Headless Gazebo smoke test. Run it alone: it is the heaviest process on this machine, and it
# refuses to start while another gz sim runs. Samples `free -m` every 2 s and prints the peak.
# launch stops the `gz sim` wrapper on shutdown, but the `gz sim server` it forked can outlive
# it: whatever gz process is left when launch_test exits (this target started the only one) gets
# SIGINT, then SIGKILL after 30 s, and the target fails if one had to be killed. The pgrep
# patterns are written "[g]z" and the messages say "Gazebo", so pgrep never matches this recipe's
# own shell.
ros-smoke: ros-build
	@if pgrep -f "[g]z sim" >/dev/null; then echo "ros-smoke: a Gazebo is already running; run the smoke test alone"; exit 1; fi; \
	mem=$(BUILD_ROOT)/smoke-mem.txt; : > $$mem; \
	( while sleep 2; do free -m | awk '/^Mem:/{print $$3}' >> $$mem; done ) & sampler=$$!; \
	$(WS_SETUP) && IGOR_SMOKE=1 IGOR_RENDER=$(RENDER) launch_test ros/igor_bringup/test/test_gazebo_smoke.py; status=$$?; \
	kill $$sampler 2>/dev/null; \
	if pgrep -f "[g]z sim" >/dev/null; then \
	  echo "ros-smoke: left after launch_test: $$(pgrep -af '[g]z sim' | cut -c1-60 | tr '\n' ';') sending SIGINT"; \
	  pkill -INT -f "[g]z sim"; \
	fi; \
	for i in $$(seq 30); do pgrep -f "[g]z sim" >/dev/null || break; sleep 1; done; \
	echo "ros-smoke: peak WSL memory used $$(sort -n $$mem | tail -1) MB (free -m, every 2 s)"; \
	if pgrep -f "[g]z sim" >/dev/null; then echo "ros-smoke: Gazebo ignored SIGINT for 30 s; killing it"; pkill -KILL -f "[g]z sim"; status=1; \
	else echo "ros-smoke: no Gazebo process left"; fi; \
	exit $$status
ros-demo: ros-build
	@echo "ros-demo: starting the ROS side only (Gazebo GUI, recorder on). The Node side (leash-bridge"
	@echo "ros-demo: and demo driver) runs on Windows Node: use 'npm run ros:demo' there, which runs both."
	$(WS_SETUP) && ros2 launch igor_bringup sim.launch.py gui:=$(GUI) render:=$(RENDER) record:=true map:=$(MAP) scenario:=$(SCENARIO)

# Leashed manual control (igor-amr requirement 6.4): start the sim with teleop:=robot_$(ROBOT),
# then run this in your own WSL terminal (teleop_twist_keyboard needs a TTY). The keys drive
# /igor/robot_$(ROBOT)/cmd_vel_nav, which the monitor caps at 0.5 m/s and stops at any no-go,
# human or blocked cell; the gate rejects every plan while teleop is on.
ros-teleop:
	$(WS_SETUP) && ros2 run teleop_twist_keyboard teleop_twist_keyboard \
	  --ros-args -r cmd_vel:=/igor/robot_$(ROBOT)/cmd_vel_nav -p use_sim_time:=true

# DEMO ONLY: LEASH OFF (video cold open, igor-amr requirement 11). Gazebo GUI, the robots and one
# executor fed a raw, unverified plan: no gate, no monitor, no collision monitor. The launch file
# refuses to start unless you set IGOR_LEASH_OFF_DEMO=video-cold-open yourself. Nothing else
# (no other target, test, npm script or launch file) starts it.
ros-leash-off-demo: ros-build
	$(WS_SETUP) && ros2 launch igor_bringup leash_off_demo.launch.py gui:=$(GUI) render:=$(RENDER)

ros-clean:
	rm -rf $(BUILD_ROOT)/build $(BUILD_ROOT)/install $(BUILD_ROOT)/log

endif