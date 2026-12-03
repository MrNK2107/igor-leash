# One broken rule, in plain English.
string rule                # "S1".."S8", "gate.signature", "gate.world", "gate.replay",
                           # "gate.stale", "gate.schema", "gate.busy", "gate.proof", "gate.teleop",
                           # "estop.reset", "monitor.corridor", "monitor.watchdog",
                           # "monitor.heartbeat", "monitor.bumper", "monitor.estop"
string message             # plain English
int32 step                 # -1 when not tied to a tick
string subject             # robot id or ""
