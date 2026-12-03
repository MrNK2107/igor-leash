# Signed e-stop / latch reset from the leash-bridge.
# mac = hex HMAC-SHA256(LEASH_GATE_KEY, "igor-reset-v1|" + canonical {reason, seq, session, target})
string target              # "fleet" | "robot_<n>"
string reason              # non-empty
string session
uint64 seq
string mac
