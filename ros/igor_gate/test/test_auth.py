"""Heartbeat and reset MACs: shared goldens, domain separation, replay (pure; igor-amr task 8)."""

from __future__ import annotations

import json
from pathlib import Path

from igor_gate.auth import (
    AuthMemory,
    check_heartbeat,
    check_reset,
    heartbeat_text,
    reset_text,
)
from igor_gate.signing import hmac_hex

GOLDEN = json.loads((Path(__file__).resolve().parent / 'golden.json').read_text(encoding='utf-8'))
KEY = GOLDEN['key'].encode()
HB = GOLDEN['heartbeat']
RS = GOLDEN['reset']
NOW = HB['fields']['stampMs'] / 1000


def heartbeat(memory: AuthMemory, **kw: object) -> tuple[bool, AuthMemory]:
    args = {
        'session': HB['fields']['session'],
        'seq': HB['fields']['seq'],
        'stamp_ms': HB['fields']['stampMs'],
        'mac': HB['mac'],
        'now_s': NOW,
    }
    args.update(kw)
    return check_heartbeat(KEY, memory, **args)  # type: ignore[arg-type]


def test_golden_texts_and_macs() -> None:
    f = HB['fields']
    assert heartbeat_text(f['session'], f['seq'], f['stampMs']) == HB['text']
    assert hmac_hex(KEY, HB['text']) == HB['mac']
    f = RS['fields']
    assert reset_text(f['target'], f['reason'], f['session'], f['seq']) == RS['text']
    assert hmac_hex(KEY, RS['text']) == RS['mac']


def test_valid_heartbeat_then_replay() -> None:
    ok, memory = heartbeat(AuthMemory())
    assert ok and memory.session == HB['fields']['session'] and memory.heartbeat_seq == 7
    again, same = heartbeat(memory)
    assert not again and same == memory


def test_stale_heartbeat_is_refused() -> None:
    ok, _ = heartbeat(AuthMemory(), now_s=NOW + 1.5)
    assert not ok


def test_plan_signature_is_rejected_as_a_heartbeat() -> None:
    ok, _ = heartbeat(AuthMemory(), mac=GOLDEN['plan']['signature'])
    assert not ok


def test_reset_mac_is_rejected_as_a_heartbeat() -> None:
    ok, _ = heartbeat(AuthMemory(), mac=RS['mac'])
    assert not ok


def live() -> AuthMemory:
    ok, memory = heartbeat(AuthMemory())
    assert ok
    return memory


def reset(memory: AuthMemory, **kw: object):
    f = RS['fields']
    args = {
        'target': f['target'],
        'reason': f['reason'],
        'session': f['session'],
        'seq': f['seq'],
        'mac': RS['mac'],
    }
    args.update(kw)
    return check_reset(KEY, memory, **args)  # type: ignore[arg-type]


def test_valid_reset_then_replay() -> None:
    refusal, memory = reset(live())
    assert refusal is None and memory.reset_seq == 3
    refusal, _ = reset(memory)
    assert (
        refusal is not None and refusal.rule == 'estop.reset' and 'already used' in refusal.message
    )


def test_reset_without_reason_is_refused() -> None:
    f = RS['fields']
    mac = hmac_hex(KEY, reset_text(f['target'], '', f['session'], f['seq']))
    refusal, _ = reset(live(), reason='', mac=mac)
    assert refusal is not None
    assert refusal.message == 'E-stop reset refused: a reason is required.'
    refusal, _ = reset(live(), reason='   ')
    assert refusal is not None and 'reason is required' in refusal.message


def test_reset_with_a_plan_signature_is_refused() -> None:
    refusal, _ = reset(live(), mac=GOLDEN['plan']['signature'])
    assert refusal is not None and 'not signed' in refusal.message


def test_reset_needs_the_live_session() -> None:
    refusal, _ = reset(AuthMemory())
    assert refusal is not None and 'session' in refusal.message


def test_reset_target_must_be_known() -> None:
    refusal, _ = reset(live(), target='everyone')
    assert refusal is not None and 'unknown target' in refusal.message
