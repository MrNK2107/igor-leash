# Dead-man heartbeat from the leash-bridge (10 Hz).
# mac = hex HMAC-SHA256(LEASH_GATE_KEY, "igor-heartbeat-v1|" + canonical {seq, session, stampMs})
string session
uint64 seq
int64 stamp_ms             # sim time in ms
string mac
