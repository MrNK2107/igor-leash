"""Heartbeat and e-stop reset authentication (pure; igor-amr design 8.1, 8.4).

Both use the plan key with domain separation: the MAC is HMAC-SHA256 over
`"<domain>|" + canonical_json(fields)`. A plan signature covers a body that starts with `{`, so
it can never verify as a heartbeat or a reset, and the two domains cannot be swapped either.
"""

from __future__ import annotations

import hmac
import re
from dataclasses import dataclass

from .model import Violation
from .signing import hmac_hex
from .world import CanonicalError, canonical_json

HEARTBEAT_DOMAIN = 'igor-heartbeat-v1'
RESET_DOMAIN = 'igor-reset-v1'
HEARTBEAT_FRESH_S = 1.0
_HEX64 = re.compile(r'^[0-9a-f]{64}$')
_SESSION = re.compile(r'^[0-9a-f]{16}$')
_TARGET = re.compile(r'^(fleet|robot_[1-9][0-9]*)$')


def heartbeat_text(session: str, seq: int, stamp_ms: int) -> str:
    fields = {'seq': seq, 'session': session, 'stampMs': stamp_ms}
    return f'{HEARTBEAT_DOMAIN}|{canonical_json(fields)}'


def reset_text(target: str, reason: str, session: str, seq: int) -> str:
    fields = {'reason': reason, 'seq': seq, 'session': session, 'target': target}
    return f'{RESET_DOMAIN}|{canonical_json(fields)}'


def _mac_ok(key: bytes, text: str, mac: str) -> bool:
    if not key or not isinstance(mac, str) or not _HEX64.match(mac):
        return False
    return hmac.compare_digest(hmac_hex(key, text), mac)


@dataclass(frozen=True)
class AuthMemory:
    """Last accepted heartbeat session and sequence numbers (per message type)."""

    session: str | None = None
    heartbeat_seq: int = -1
    reset_seq: int = -1


def check_heartbeat(
    key: bytes,
    memory: AuthMemory,
    *,
    session: str,
    seq: int,
    stamp_ms: int,
    mac: str,
    now_s: float,
) -> tuple[bool, AuthMemory]:
    """A heartbeat is valid when its MAC verifies, it is fresh (within 1 s of the gate clock)
    and its sequence number grows within its session. A new session replaces the old one."""
    if not _SESSION.match(session or '') or seq < 0:
        return (False, memory)
    try:
        text = heartbeat_text(session, seq, stamp_ms)
    except CanonicalError:
        return (False, memory)
    if not _mac_ok(key, text, mac):
        return (False, memory)
    if abs(now_s - stamp_ms / 1000) > HEARTBEAT_FRESH_S:
        return (False, memory)
    if session == memory.session:
        if seq <= memory.heartbeat_seq:
            return (False, memory)
        return (True, AuthMemory(session, seq, memory.reset_seq))
    return (True, AuthMemory(session, seq, -1))


def check_reset(
    key: bytes,
    memory: AuthMemory,
    *,
    target: str,
    reason: str,
    session: str,
    seq: int,
    mac: str,
) -> tuple[Violation | None, AuthMemory]:
    """A reset needs a non-empty reason, a known target, a valid MAC, the live heartbeat
    session and a growing sequence number. Returns the refusal (rule `estop.reset`) or None."""

    def refuse(message: str) -> tuple[Violation, AuthMemory]:
        return (Violation('estop.reset', f'E-stop reset refused: {message}', -1, target), memory)

    if not isinstance(reason, str) or reason.strip() == '':
        return refuse('a reason is required.')
    if not _TARGET.match(target or ''):
        return refuse(f'unknown target "{target}".')
    try:
        text = reset_text(target, reason, session, seq)
    except CanonicalError:
        return refuse('the reason must be plain ASCII text.')
    if not _mac_ok(key, text, mac):
        return refuse('it is not signed by the leash-bridge.')
    if memory.session is None or session != memory.session:
        return refuse('it does not come from the live leash-bridge session.')
    if seq <= memory.reset_seq:
        return refuse('it was already used.')
    return (None, AuthMemory(memory.session, memory.heartbeat_seq, seq))
