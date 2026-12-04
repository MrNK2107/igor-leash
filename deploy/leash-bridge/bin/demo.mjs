/* global process, console, fetch, setTimeout, clearTimeout, URL */
// The ROS demo driver's wiring (igor-ros2 task 10, igor-amr task 19). `scripts/ros.mjs demo`
// starts the ROS side and the leash-bridge, then runs:
//   node deploy/leash-bridge/bin/demo.mjs a      --state <file.json> [--gui]
//   node deploy/leash-bridge/bin/demo.mjs b      --state <file.json> [--gui]
//   node deploy/leash-bridge/bin/demo.mjs render --state <file.json> --doc <md> [--extra <file.json>]
// Parts a and b run the beats of src/demo.ts and store their results in the state file; render
// writes docs/ros-demo-run.md. This process never sees LEASH_GATE_KEY: it talks to the bridge's
// HTTP API and reads /igor/ui/** through rosbridge, and its only publish is the forged plan.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createTsLoader, repoRoot } from '../../../scripts/lib/load-ts.mjs';

const DISTRO = process.env.WSL_DISTRO ?? 'Ubuntu-24.04';
const BRIDGE = `http://127.0.0.1:${process.env.BRIDGE_PORT ?? '8787'}`;
const ROSBRIDGE = process.env.ROSBRIDGE_URL ?? 'ws://127.0.0.1:9090';
const WS = 'source /opt/ros/jazzy/setup.bash && source ~/.cache/igor/install/setup.bash';

const [mode, ...rest] = process.argv.slice(2);
const flag = (name) => {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : undefined;
};
const gui = rest.includes('--gui');
const statePath = flag('--state');
if (!['a', 'b', 'c', 'render'].includes(mode ?? '') || statePath === undefined) {
  console.error(
    'usage: demo.mjs <a|b|c|render> --state <file.json> [--doc <md>] [--extra <json>] [--gui]',
  );
  process.exit(2);
}

/** Run a bash command in WSL; values travel in env vars so quotes survive wsl.exe. */
function wsl(script, env = {}, timeoutMs = 60_000) {
  return new Promise((resolve) => {
    const names = Object.keys(env);
    const wslenv = [process.env.WSLENV, ...names.map((n) => `${n}/u`)].filter(Boolean).join(':');
    // -e: no extra Linux shell between wsl.exe and bash, so the script and env values arrive intact.
    const child = spawn('wsl', ['-d', DISTRO, '-e', 'bash', '-lc', script], {
      env: { ...process.env, ...env, WSLENV: wslenv },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d.toString()));
    child.stderr.on('data', (d) => (err += d.toString()));
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, out, err });
    });
  });
}

const SERVICES = {
  create: ['gz.msgs.EntityFactory', 'gz.msgs.Boolean'],
  remove: ['gz.msgs.Entity', 'gz.msgs.Boolean'],
  set_pose: ['gz.msgs.Pose', 'gz.msgs.Boolean'],
};

async function gzCall(service, reqtype, reptype, request) {
  const r = await wsl(
    `source /opt/ros/jazzy/setup.bash && gz service -s "$IGOR_GZ_SERVICE" --reqtype ${reqtype} --reptype ${reptype} --timeout 5000 --req "$IGOR_GZ_REQ"`,
    { IGOR_GZ_SERVICE: service, IGOR_GZ_REQ: request },
    30_000,
  );
  return r.out.includes('data: true');
}

async function run() {
  const loader = await createTsLoader();
  try {
    const demo = await loader.load('/deploy/leash-bridge/src/demo.ts');
    if (mode === 'render') {
      const parts = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : [];
      const extraPath = flag('--extra');
      const extra =
        extraPath && existsSync(extraPath) ? JSON.parse(readFileSync(extraPath, 'utf8')) : [];
      writeFileSync(flag('--doc') ?? 'docs/ros-demo-run.md', demo.renderReport(parts, extra));
      return parts.length === 3 && parts.every((p) => p.passed) ? 0 : 1;
    }
    const { connectRosbridge } = await loader.load('/deploy/leash-bridge/src/ros.ts');
    const log = (line) => console.log(line);
    const ros = connectRosbridge(ROSBRIDGE, (l) => log(`rosbridge: ${l}`));
    const wslRepo = (
      await wsl(`wslpath -a "$IGOR_REPO"`, { IGOR_REPO: repoRoot.replaceAll('\\', '/') })
    ).out.trim();
    const io = {
      async bridge(method, path, body) {
        const res = await fetch(`${BRIDGE}${path}`, {
          method,
          headers: body === undefined ? {} : { 'content-type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        return { status: res.status, body: await res.json() };
      },
      ros,
      gz: (service, request) =>
        gzCall(`/world/igor_${demo.MAP}/${service}`, ...SERVICES[service], request),
      async camera(request) {
        if (!gui) return;
        await gzCall('/gui/move_to/pose', 'gz.msgs.GUICamera', 'gz.msgs.Boolean', request);
      },
      async teleop(robot, zone) {
        const r = await wsl(
          `${WS} && ros2 run igor_bringup teleop_standin --ros-args -p use_sim_time:=true -p robot:="$IGOR_ROBOT" -p zone:="$IGOR_ZONE"`,
          { IGOR_ROBOT: robot, IGOR_ZONE: zone },
          20 * 60_000,
        );
        const line = r.out.split('\n').find((l) => l.startsWith('TELEOP_RESULT '));
        if (line === undefined) {
          log(`teleop stand-in gave no result (exit ${r.code}): ${r.err.slice(-500)}`);
          return undefined;
        }
        return JSON.parse(line.slice('TELEOP_RESULT '.length));
      },
      async recordTiny() {
        const r = await wsl(
          `${WS} && rm -rf /tmp/igor-tiny && timeout -s INT 12 ros2 bag record -s mcap -o /tmp/igor-tiny /igor/ui/frame /igor/ui/events >/tmp/igor-tiny.log 2>&1; ` +
            `f=$(ls /tmp/igor-tiny/*.mcap) && mkdir -p "$IGOR_DEST/scripts/fixtures" && cp "$f" "$IGOR_DEST/scripts/fixtures/tiny.mcap" && stat -c %s "$f" && ros2 bag info /tmp/igor-tiny | grep -E "Duration|Messages|Storage|Topic"`,
          { IGOR_DEST: wslRepo },
          90_000,
        );
        if (r.code !== 0) throw new Error(`recording failed: ${r.err.slice(-300)}`);
        return r.out.trim().replace(/\s+/g, ' ');
      },
      workerLoop: () =>
        JSON.parse(
          readFileSync(
            new URL('../../../ros/igor_gazebo/config/fulfilment.worker.json', import.meta.url),
            'utf8',
          ),
        ),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      wallMs: () => Date.now(),
      log,
    };
    const result = await demo.runDemo(io, mode);
    ros.close();
    const parts =
      mode === 'a' || !existsSync(statePath) ? [] : JSON.parse(readFileSync(statePath, 'utf8'));
    writeFileSync(
      statePath,
      JSON.stringify([...parts.filter((p) => p.part !== mode), result], null, 2),
    );
    log(`\ndemo part ${mode}: ${result.passed ? 'every assertion passed' : 'FAILED'}`);
    return result.passed ? 0 : 1;
  } finally {
    await loader.close();
  }
}

process.exit(await run());
