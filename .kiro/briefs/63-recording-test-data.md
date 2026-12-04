# Run 63: recording test must follow the recorded data, not assume the last beat

Budget: tiny task. Read only `apps/igor/src/web/recording.test.tsx` and what it imports. No ROS, no Gazebo.
Memory: `NODE_OPTIONS=--max-old-space-size=2048`; vitest with `--maxWorkers=1`.

## Problem
`apps/igor/public/replay/fulfilment-night-pick.replay.json` was regenerated from a full 7-beat ros:demo.
The recording now ends with part c (beat 7): the worker plan is **approved** by the gate and runs to done.
`recording.test.tsx` > "lists the recorded runtime violations and the fleet as Gazebo reported it"
(line ~252) hard-codes `// the real run ends with the leashed-teleop rejection` and expects `REJECTED`
and `[data-tick="gate"]` with `tick-fail` at `SITE.endMs`, so it fails:
`Unable to find an element with the text: REJECTED`.

## Do
1. At `SITE.endMs`, derive the expected verdict from the data: the last gate verdict in `SITE.events`
   (entries with `status` and `source: 'gate'`). Assert the verdict panel shows that status
   (`APPROVED` / `REJECTED`, check how the panel spells it) and the matching gate tick class.
2. Keep coverage of the leashed-teleop rejection: find the verdict event whose violations include
   `gate.teleop`, seek to just after its time (check how verdict events are timed; some have no `t`,
   so use the same helper the app uses, e.g. `statusAt`), and assert `REJECTED` plus `tick-fail` on the gate tick there.
   If the recording has no `gate.teleop` verdict, fail with a clear message.
3. Grep the other `apps/igor` tests for other hard-coded assumptions about the recording's last beat
   (`SITE.endMs` together with REJECTED/teleop) and fix them the same way.
4. Do not change app code or the replay file.

## Verify
- `npx vitest run apps/igor --maxWorkers=1`, `npm run lint`, `npm run typecheck`, `npm run format:check`
Then stop. Do not edit LOG.md.
