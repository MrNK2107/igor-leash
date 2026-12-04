/* global console, fetch, setTimeout */
// Usage: node scripts/ros.mjs <setup|deps|urdf|assets|build|test|test-py|lint|sim|smoke|demo|clean> [MAP=<id>] [SCENARIO=<id>] [RENDER=software|gpu] [GUI=true|false] [CHECK=1]
// Windows entry for the ROS 2 Makefile targets (there is no make on Windows here): converts the
// repo path with wslpath and runs `wsl -d <distro> -- make -C <path> ros-<target>`. On Linux
// (or inside WSL) it runs make directly. Build output lives in ~/.cache/igor inside WSL.
//
// `demo` (npm run ros:demo, igor-ros2 task 10) is more than a make target: it builds, then runs
// three parts, each on a fresh ROS side (Gazebo GUI or headless) and the MCAP recorder: part a (beats
// 1-5) on the normal stack, part b (beat 6) with teleop:=robot_1, part c (beat 7, the walking
// worker) on a fresh stack. For each part it starts the
// ROS side in WSL, waits for rosbridge on 9090 and the gate's world hash, starts the leash-bridge
// on Windows Node and runs the driver (deploy/leash-bridge/bin/demo.mjs), then stops everything
// it started. LEASH_GATE_KEY is a random per-run key handed to WSL and to the bridge through the
// environment only (WSLENV), never printed or written to disk; the driver never gets it.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TARGETS = [
  'setup',
  'deps',
  'urdf',
  'assets',
  'build',
  'test',
  'test-py',
  'lint',
  'sim',
  'smoke',
  'demo',
  'clean',
];
const VARIABLE = /^((MAP|SCENARIO)=[a-z0-9-]+|RENDER=(software|gpu)|GUI=(true|false)|CHECK=1)$/;
const distro = process.env.WSL_DISTRO ?? 'Ubuntu-24.04';

function fail(message) {
  process.stderr.write(`ros: ${message}\n`);
  process.exit(2);
}

const [target, ...vars] = process.argv.slice(2);
if (target === undefined || !TARGETS.includes(target)) {
  fail(
    `usage: node scripts/ros.mjs <${TARGETS.join('|')}> [MAP=<id>] [SCENARIO=<id>] [RENDER=software|gpu] [GUI=true|false] [CHECK=1]`,
  );
}
for (const v of vars) {
  if (!VARIABLE.test(v))
    fail(
      `unsupported argument "${v}" (allowed: MAP=<id>, SCENARIO=<id>, RENDER=software|gpu, GUI=true|false, CHECK=1)`,
    );
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error !== undefined) fail(`could not run ${command}: ${result.error.message}`);
  return result;
}

const repoRoot = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]+$/, '');
const makeArgs = [`ros-${target}`, ...vars];

if (target === 'demo') process.exit(await demo());

let result;
if (process.platform === 'win32') {
  // wsl.exe hands arguments to a Linux shell that eats backslashes, so pass C:/Users/... form.
  const winRoot = repoRoot.replaceAll('\\', '/');
  const converted = run('wsl', ['-d', distro, '--', 'wslpath', '-a', winRoot], {
    stdio: ['ignore', 'pipe', 'inherit'],
    encoding: 'utf8',
  });
  const wslRoot = converted.status === 0 ? converted.stdout.trim() : '';
  if (wslRoot === '') {
    fail(`wslpath failed in WSL distro "${distro}"; is it installed? (wsl -l -v)`);
  }
  result = run('wsl', ['-d', distro, '--', 'make', '-C', wslRoot, ...makeArgs]);
} else {
  result = run('make', ['-C', repoRoot, ...makeArgs]);
}
process.exit(result.status ?? 1);

// ---- npm run ros:demo --------------------------------------------------------------------

/** One bash script in WSL (-e: no extra shell, so the script and env values arrive intact). */
function wslBash(script, env = {}, options = {}) {
  const names = Object.keys(env);
  const wslenv = [process.env.WSLENV, ...names.map((n) => `${n}/u`)].filter(Boolean).join(':');
  return spawnSync('wsl', ['-d', distro, '-e', 'bash', '-lc', script], {
    encoding: 'utf8',
    env: { ...process.env, ...env, WSLENV: wslenv },
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

async function waitUntil(what, timeoutMs, check) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check()) return true;
    await sleep(1000);
  }
  process.stderr.write(`ros demo: timed out after ${timeoutMs / 1000} s waiting for ${what}\n`);
  return false;
}

async function bridgeJson(path) {
  try {
    const res = await fetch(`http://127.0.0.1:8787${path}`);
    return await res.json();
  } catch {
    return undefined;
  }
}

// demo() is called from the top of the module, before later `const`s exist: it keeps its own.
async function demo() {
  const LAUNCH = 'ros2 launch igor_bringup sim.launch.py';
  const LAUNCH_RE = '[r]os2 launch igor_bringup sim.launch.py'; // [x]: never matches this script
  const CACHE = '$HOME/.cache/igor';
  const render = vars.find((v) => v.startsWith('RENDER='))?.slice(7) ?? 'software'; // software: llvmpipe, never the GPU
  const gui = vars.find((v) => v.startsWith('GUI='))?.slice(4) ?? 'true'; // GUI=false: headless demo
  if (vars.some((v) => !/^(MAP=fulfilment|SCENARIO=night-pick|RENDER=.*|GUI=.*)$/.test(v))) {
    fail('the demo runs on MAP=fulfilment SCENARIO=night-pick only');
  }
  if (process.platform !== 'win32') {
    fail('ros:demo runs the bridge on Windows Node; inside WSL use make ros-demo (ROS side only)');
  }
  const pre = wslBash(
    `free -m | awk '/^Mem:/{print $7}'; pgrep -f "[g]z sim" >/dev/null && echo busy || true`,
  );
  const [available, busy] = pre.stdout.trim().split('\n');
  if (busy === 'busy') fail('a Gazebo is already running in WSL; stop it first (one at a time)');
  const need = gui === 'true' ? 3072 : 2048;
  if (Number(available) < need)
    fail(`only ${available} MB free in WSL; this demo needs ${need} MB`);
  console.log(`ros demo: ${available} MB available in WSL`);

  const winRoot = repoRoot.replaceAll('\\', '/');
  const wslRoot = wslBash('wslpath -a "$IGOR_REPO"', { IGOR_REPO: winRoot }).stdout.trim();
  if (run('wsl', ['-d', distro, '--', 'make', '-C', wslRoot, 'ros-build']).status !== 0) {
    fail('ros-build failed');
  }

  const key = randomBytes(32).toString('hex'); // per run, environment only
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
  const state = join(tmpdir(), `igor-demo-${stamp}.json`);
  const extraFile = join(tmpdir(), `igor-demo-${stamp}.extra.json`);
  const extra = [`started ${new Date().toISOString()}, ${available} MB available in WSL before`];
  const logs = [];
  wslBash(`mkdir -p ${CACHE}/bags && : > ${CACHE}/demo-mem.txt`);
  let failed = false;

  // IGOR_DEMO_PARTS=b reruns one part while debugging; the filmed run uses both.
  const parts = (process.env.IGOR_DEMO_PARTS ?? 'a,b,c')
    .split(',')
    .filter((p) => p === 'a' || p === 'b' || p === 'c');
  for (const part of parts) {
    const bag = `${CACHE}/bags/${stamp}-${part}`;
    const teleop = part === 'b' ? 'teleop:=robot_1' : '';
    const launchLog = `${CACHE}/demo-${stamp}-${part}.log`;
    console.log(
      `\nros demo: part ${part}: starting Gazebo (${gui === 'true' ? 'GUI' : 'headless'}, render=${render}) and the ROS stack${teleop ? ` (${teleop})` : ''}`,
    );
    const ros = spawn(
      'wsl',
      [
        '-d', distro, '-e', 'bash', '-lc',
        `{ source /opt/ros/jazzy/setup.bash && source ${CACHE}/install/setup.bash && cd "$IGOR_WSL_ROOT"; } || exit 1; ` +
          `( while sleep 2; do free -m | awk '/^Mem:/{print $3}'; done >> ${CACHE}/demo-mem.txt ) & ` +
          `echo $! > ${CACHE}/demo-sampler.pid; ` +
          `exec setsid -w ${LAUNCH} gui:=${gui} render:=${render} record:=true bag:=${bag} ${teleop} > ${launchLog} 2>&1`,
      ],
      {
        env: {
          ...process.env,
          LEASH_GATE_KEY: key,
          IGOR_WSL_ROOT: wslRoot,
          WSLENV: [process.env.WSLENV, 'LEASH_GATE_KEY/u', 'IGOR_WSL_ROOT/u'].filter(Boolean).join(':'),
        },
        stdio: 'ignore',
      },
    ); // prettier-ignore
    let bridge;
    try {
      if (!(await waitUntil('rosbridge on port 9090', 300_000, () => portOpen(9090)))) {
        failed = true;
        break;
      }
      const bridgeLog = join(tmpdir(), `igor-bridge-${stamp}-${part}.log`);
      logs.push(bridgeLog);
      const fd = openSync(bridgeLog, 'w');
      bridge = spawn(process.execPath, ['deploy/leash-bridge/bin/start.mjs'], {
        cwd: repoRoot,
        env: { ...process.env, LEASH_GATE_KEY: key },
        stdio: ['ignore', fd, fd],
      });
      closeSync(fd);
      const ready = await waitUntil('the bridge, the gate world hash, batteries and lifecycle', 300_000, async () => {
        const h = await bridgeJson('/health');
        if (!h?.connected || h.gateWorldHash !== h.worldHash) return false;
        const s = await bridgeJson('/state');
        const nodes = Object.values(s?.lifecycle ?? {});
        return (
          s?.simMs > 0 &&
          s.robots.every((r) => r.battery !== null) &&
          nodes.length === 3 &&
          nodes.every((n) => n === 'active')
        );
      }); // prettier-ignore
      if (!ready) {
        failed = true;
        break;
      }
      await sleep(3000); // collision monitors active, light driver probed
      const env = { ...process.env };
      delete env.LEASH_GATE_KEY;
      const d = run(process.execPath, ['deploy/leash-bridge/bin/demo.mjs', part, '--state', state, ...(gui === 'true' ? ['--gui'] : [])], {
        cwd: repoRoot,
        env,
      }); // prettier-ignore
      if (d.status !== 0) failed = true; // part b still runs: its stack starts fresh
    } finally {
      if (bridge !== undefined) bridge.kill();
      console.log(`ros demo: part ${part}: stopping the ROS side`);
      const stop = wslBash(
        `pg=$(pgrep -n -f "python3 [^ ]*${LAUNCH_RE}"); [ -n "$pg" ] && kill -INT -- -"$pg"; ` +
          `for i in $(seq 40); do pgrep -f "[g]z sim|${LAUNCH_RE}|[r]os2 bag record" >/dev/null || break; sleep 1; done; ` +
          `if pgrep -f "[g]z sim|${LAUNCH_RE}" >/dev/null; then echo forced; pkill -KILL -f "[g]z sim"; pkill -KILL -f "${LAUNCH_RE}"; fi; ` +
          `kill "$(cat ${CACHE}/demo-sampler.pid)" 2>/dev/null; true`,
      );
      if (stop.stdout.includes('forced'))
        extra.push(`part ${part}: the ROS side had to be killed after 40 s`);
      ros.kill();
      const info = wslBash(
        `source /opt/ros/jazzy/setup.bash && du -sm ${bag} | cut -f1 && ros2 bag info ${bag} | grep -E "Storage id|Duration|Messages|/igor/ui/(frame|events) "`,
      );
      if (info.status === 0) {
        const [mb, ...rest] = info.stdout.trim().split('\n');
        const lines = rest.map((l) =>
          l
            .trim()
            .replace(/\s+/g, ' ')
            .replace(/^Topic information: /, ''),
        );
        extra.push(`part ${part} bag \`${bag}\`: ${mb} MB (du -m); ${lines.join('; ')}`);
      } else {
        extra.push(`part ${part}: no bag at ${bag}`);
      }
    }
  }

  const peak = wslBash(`sort -n ${CACHE}/demo-mem.txt | tail -1`).stdout.trim();
  extra.push(`peak WSL memory used during the run: ${peak} MB (free -m every 2 s)`);
  const leaks = [...logs].filter(
    (f) => existsSync(f) && readFileSync(f, 'utf8').includes(key),
  ).length;
  const wslLeaks = wslBash(`grep -l -F -- "$LEASH_GATE_KEY" ${CACHE}/demo-${stamp}-*.log | wc -l`, {
    LEASH_GATE_KEY: key,
  }).stdout.trim();
  extra.push(`run key found in ${leaks} bridge log(s) and ${wslLeaks} launch log(s)`);
  const left = wslBash('pgrep -af "[g]z sim" || true').stdout.trim();
  extra.push(left === '' ? 'after the run no gz process is left' : `gz still running: ${left}`);
  writeFileSync(extraFile, JSON.stringify(extra));
  const r = run(process.execPath, [
    'deploy/leash-bridge/bin/demo.mjs', 'render', '--state', state, '--doc', 'docs/ros-demo-run.md', '--extra', extraFile,
  ], { cwd: repoRoot }); // prettier-ignore
  for (const line of extra) console.log(`ros demo: ${line}`);
  console.log('ros demo: wrote docs/ros-demo-run.md');
  return failed || r.status !== 0 || left !== '' ? 1 : 0;
}
