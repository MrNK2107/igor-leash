# A Leash-approved plan. Only canonical and signature are authoritative; every other
# field is informational and the gate rejects a plan whose fields disagree with canonical.
string plan_id             # fnv1a64 hex of canonical
string map_id
string scenario_id
string world_hash
string session             # 16 hex chars, random per bridge start
uint32 seq                 # strictly increasing per session
float64 issued_at          # sim time (s) read from /clock by the bridge
string[] robots
int32[] start_x
int32[] start_y
PlanStep[] steps
string summary
string canonical           # exact ASCII bytes that were signed
string signature           # hex HMAC-SHA256(LEASH_GATE_KEY, canonical)
