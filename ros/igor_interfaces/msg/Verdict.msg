# Outcome of checking one plan, from Leash (bridge) or from the gate.
string plan_id
string status              # "approved" | "rejected"
string source              # "leash" | "gate"
Violation[] violations
builtin_interfaces/Time stamp
ProofSummary proofs        # Z3 summary (status "skipped" when an earlier check rejected)
string[] leash_rules       # rule ids the bridge's Leash checked (from the signed body; empty when unknown)
