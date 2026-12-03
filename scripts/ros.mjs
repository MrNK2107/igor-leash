// Usage: node scripts/ros.mjs <setup|deps|urdf|build|test|test-py|lint|sim|smoke|demo|clean> [MAP=<id>] [SCENARIO=<id>] [CHECK=1]
// Windows entry for the ROS 2 Makefile targets (there is no make on Windows here): converts the
// repo path with wslpath and runs `wsl -d <distro> -- make -C <path> ros-<target>`. On Linux
// (or inside WSL) it runs make directly. Build output lives in ~/.cache/igor inside WSL.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TARGETS = [
  'setup',
  'deps',
  'urdf',
  'build',
  'test',
  'test-py',
  'lint',
  'sim',
  'smoke',
  'demo',
  'clean',
];
const VARIABLE = /^((MAP|SCENARIO)=[a-z0-9-]+|CHECK=1)$/;
const distro = process.env.WSL_DISTRO ?? 'Ubuntu-24.04';

function fail(message) {
  process.stderr.write(`ros: ${message}\n`);
  process.exit(2);
}

const [target, ...vars] = process.argv.slice(2);
if (target === undefined || !TARGETS.includes(target)) {
  fail(`usage: node scripts/ros.mjs <${TARGETS.join('|')}> [MAP=<id>] [SCENARIO=<id>] [CHECK=1]`);
}
for (const v of vars) {
  if (!VARIABLE.test(v))
    fail(`unsupported argument "${v}" (allowed: MAP=<id>, SCENARIO=<id>, CHECK=1)`);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error !== undefined) fail(`could not run ${command}: ${result.error.message}`);
  return result;
}

const repoRoot = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]+$/, '');
const makeArgs = [`ros-${target}`, ...vars];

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
