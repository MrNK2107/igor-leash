"""The DEMO ONLY leash-off launch stays isolated (igor-amr requirement 11.3, design 11).

Pure (no ROS): greps the whole checkout (tracked and untracked, not ignored) for the demo's
name and fails on any code, launch or config file outside the allowlist, so no launch file,
node, test, bridge, Makefile target or npm script other than `make ros-leash-off-demo` can
start or reach it. Documentation may name the demo: Markdown files anywhere and everything
under `docs/` are not scanned (they cannot launch anything).
"""

from __future__ import annotations

import fnmatch
import shutil
import subprocess
from pathlib import Path

import pytest

NEEDLE = 'leash' + '_off'  # split so this file's own source is not what makes the test pass

ALLOWED = (
    'ros/igor_bringup/launch/leash_off_demo.launch.py',
    'ros/igor_bringup/config/leash_off.bridge.yaml',
    'ros/igor_bringup/demo/leash_off_plan.json',
    'ros/igor_bringup/igor_bringup/leash_off_publisher.py',
    'ros/igor_bringup/setup.py',  # the publisher's entry point
    'ros/igor_bringup/test/test_leash_off_isolation.py',
    'Makefile',  # target ros-leash-off-demo only (checked below)
    'scripts/ros-fixtures.mjs',  # generates the plan and the bridge config
    'scripts/ros-fixtures.test.ts',  # Leash rejects the plan with S1
    'scripts/export-world.mjs',
    '.kiro/*',  # specs, briefs, agent and hook configs (never executed by a launch)
)

# Documentation, not code: may name the demo (README's DEMO ONLY section, LOG.md, DESIGN.md).
DOCS = ('*.md', 'docs/*')


def repo_root() -> Path:
    for parent in Path(__file__).resolve().parents:
        if (parent / '.git').exists():
            return parent
    raise AssertionError('test_leash_off_isolation needs the git checkout (no .git found)')


def mentions() -> list[str]:
    git = shutil.which('git')
    assert git is not None, 'git is needed for the leash-off isolation check'
    out = subprocess.run(
        [git, '-c', 'safe.directory=*', 'grep', '-l', '-I', '--untracked', '-F', NEEDLE],
        cwd=repo_root(),
        capture_output=True,
        text=True,
        check=False,
    )
    assert out.returncode in (0, 1), out.stderr  # 1 = no match
    return [line.strip() for line in out.stdout.splitlines() if line.strip()]


def allowed(path: str) -> bool:
    return any(fnmatch.fnmatch(path, pattern) for pattern in ALLOWED)


def is_doc(path: str) -> bool:
    return any(fnmatch.fnmatch(path, pattern) for pattern in DOCS)


def test_docs_are_exempt_but_code_is_not() -> None:
    assert is_doc('DESIGN.md') and is_doc('ros/README.md') and is_doc('docs/ros-demo-run.md')
    assert not is_doc('ros/igor_bringup/launch/sim.launch.py')
    assert not is_doc('ros/igor_bringup/config/rosbridge.yaml')
    assert not is_doc('deploy/leash-bridge/src/demo.ts')
    assert not allowed('ros/igor_bringup/launch/sim.launch.py')


def test_only_the_allowlist_mentions_the_leash_off_demo() -> None:
    found = mentions()
    assert 'ros/igor_bringup/launch/leash_off_demo.launch.py' in found  # the grep works
    stray = [p for p in found if not is_doc(p) and not allowed(p)]
    assert stray == [], f'files outside the DEMO ONLY allowlist mention {NEEDLE}: {stray}'


def test_the_makefile_mentions_it_in_its_own_target_only() -> None:
    text = (repo_root() / 'Makefile').read_text(encoding='utf-8').splitlines()
    target = next(i for i, line in enumerate(text) if line.startswith('ros-leash-off-demo:'))
    block = {target}
    i = target - 1
    while i >= 0 and text[i].startswith('#'):  # the comment right above the target
        block.add(i)
        i -= 1
    i = target + 1
    while i < len(text) and text[i].startswith('\t'):  # its recipe
        block.add(i)
        i += 1
    stray = [i + 1 for i, line in enumerate(text) if NEEDLE in line and i not in block]
    assert stray == [], f'Makefile lines outside ros-leash-off-demo mention it: {stray}'


@pytest.mark.parametrize(
    'path',
    ['ros/igor_bringup/launch/sim.launch.py', 'scripts/ros.mjs', 'deploy/leash-bridge/src/demo.ts'],
)
def test_product_entry_points_do_not_mention_it(path: str) -> None:
    assert NEEDLE not in (repo_root() / path).read_text(encoding='utf-8')
